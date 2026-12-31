package store

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

// A person who answers one thing after the other can take the last answer back. An answer does many things: it decides,
// accepts, ticks a task, says something under an entry. So what a write changed is kept as it was and as it became, and
// taking it back puts it as it was, as long as nothing has changed it since.

type keeping struct{}

// Keep makes what a person writes in this context something they can take back, until they write the next.
func Keep(ctx context.Context) context.Context { return context.WithValue(ctx, keeping{}, true) }

// answerable are the tables that answers change, with what tells the rows of a project.
var answerable = map[string]string{
	"changes": "project_id = ?", "inputs": "project_id = ?", "decisions": "project_id = ?", "findings": "project_id = ?",
	"messages": "project_id = ?",
	"runs":     "change_id IN (SELECT id FROM changes WHERE project_id = ?)",
}

type cells = map[string]any

// turned is a row that a write changed: only the columns that differ.
type turned struct {
	Table string `json:"table"`
	ID    int64  `json:"id"`
	Was   cells  `json:"was"`
	Is    cells  `json:"is"`
}

type answered struct {
	Rows []turned `json:"rows"`
	// Said are messages that were written, and New the inputs.
	Said []int64 `json:"said"`
	New  []int64 `json:"new"`
}

// look reads the rows that an answer may change.
func (t *tx) look() (map[string]map[int64]cells, error) {
	all := map[string]map[int64]cells{}
	for table, where := range answerable {
		rows, err := t.QueryContext(t.ctx, "SELECT * FROM "+table+" WHERE "+where, t.project.ID)
		if err != nil {
			return nil, err
		}
		names, err := rows.Columns()
		if err != nil {
			return nil, err
		}
		all[table] = map[int64]cells{}
		for rows.Next() {
			values, into := make([]any, len(names)), make([]any, len(names))
			for i := range values {
				into[i] = &values[i]
			}
			if err := rows.Scan(into...); err != nil {
				_ = rows.Close()
				return nil, err
			}
			one := cells{}
			for i, name := range names {
				one[name] = values[i]
			}
			all[table][one["id"].(int64)] = one
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	return all, nil
}

func (t *tx) lastMessage() (id int64, err error) {
	err = t.QueryRowContext(t.ctx, "SELECT coalesce(max(id), 0) FROM messages").Scan(&id)
	return id, err
}

// remember writes down what became different. What went out is in the features by now, and cannot be taken back here.
func (t *tx) remember(before map[string]map[int64]cells, message int64) error {
	now, err := t.look()
	if err != nil {
		return err
	}
	var a answered
	refs := []string{}
	for _, table := range slices.Sorted(maps.Keys(now)) {
		for _, id := range slices.Sorted(maps.Keys(now[table])) {
			is, was := now[table][id], before[table][id]
			num, _ := is["num"].(int64)
			if was == nil {
				if table == "inputs" {
					a.New = append(a.New, id)
				}
				continue
			}
			d := turned{Table: table, ID: id, Was: cells{}, Is: cells{}}
			for name, v := range is {
				if name != "updated_at" && v != was[name] {
					d.Was[name], d.Is[name] = was[name], v
				}
			}
			if len(d.Is) == 0 {
				continue
			}
			if table == "changes" && d.Is["stage"] == Shipped {
				return t.exec("DELETE FROM answers WHERE project_id = ? AND user_id = ?", t.project.ID, t.who.UserID)
			}
			a.Rows = append(a.Rows, d)
			if num > 0 {
				refs = append(refs, t.project.ref(num))
			}
		}
	}
	said, err := list(t.ctx, t, func(r scanner) (m struct{ id, num int64 }, err error) {
		err = r.Scan(&m.id, &m.num)
		return m, err
	}, "SELECT id, num FROM messages WHERE project_id = ? AND id > ?", t.project.ID, message)
	if err != nil {
		return err
	}
	for _, m := range said {
		a.Said = append(a.Said, m.id)
		refs = append(refs, t.project.ref(m.num))
	}
	if len(refs) == 0 {
		return nil
	}
	slices.Sort(refs)
	what, err := json.Marshal(a)
	if err != nil {
		return err
	}
	return t.exec("INSERT INTO answers VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at, refs = excluded.refs, what = excluded.what",
		t.project.ID, t.who.UserID, t.now, strings.Join(slices.Compact(refs), ","), string(what))
}

// LastAnswer names what a person's last kept answer was about, or nothing when there is none to take back.
func (s *Store) LastAnswer(ctx context.Context, who Actor, p *Project) ([]string, error) {
	var refs string
	err := s.rd.QueryRowContext(ctx, "SELECT refs FROM answers WHERE project_id = ? AND user_id = ?", p.ID, who.UserID).Scan(&refs)
	if noRows(err) {
		return []string{}, nil
	}
	return split(refs), err
}

// TakeBack undoes the last kept answer of a person, which was about ref, unless somebody went on from it.
func (s *Store) TakeBack(ctx context.Context, who Actor, p *Project, ref string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		var refs, what string
		err := t.QueryRowContext(ctx, "DELETE FROM answers WHERE project_id = ? AND user_id = ? RETURNING refs, what", p.ID, who.UserID).Scan(&refs, &what)
		if err != nil && !noRows(err) {
			return err
		}
		if !slices.Contains(split(refs), strings.ToUpper(ref)) {
			return problem("There is no answer to take back here any more.")
		}
		var a answered
		tried := int64(0) // the change whose try was answered
		from := json.NewDecoder(bytes.NewReader([]byte(what)))
		from.UseNumber()
		if err := from.Decode(&a); err != nil {
			return err
		}
		gone := problem("An agent has taken it up already. Write what is different now.")
		count := func(q string, args ...any) (n int, err error) {
			err = t.QueryRowContext(ctx, q, args...).Scan(&n)
			return n, err
		}
		for _, d := range a.Rows {
			if _, ok := answerable[d.Table]; !ok {
				return fmt.Errorf("an answer names the table %q", d.Table)
			}
			names := slices.Sorted(maps.Keys(d.Is))
			if d.Table == "changes" && (slices.Contains(names, "tasks") || slices.Contains(names, "trial")) {
				tried = d.ID
			}
			is, was := []any{d.ID}, []any{}
			for _, name := range names {
				is, was = append(is, number(d.Is[name])), append(was, number(d.Was[name]))
			}
			if n, err := count("SELECT count(*) FROM "+d.Table+" WHERE id = ? AND "+strings.Join(names, " IS ? AND ")+" IS ?", is...); err != nil {
				return err
			} else if n == 0 {
				return gone
			}
			if err := t.exec("UPDATE "+d.Table+" SET "+strings.Join(names, " = ?, ")+" = ? WHERE id = ?", append(was, d.ID)...); err != nil {
				return err
			}
		}
		for _, id := range a.Said {
			if n, err := count("SELECT count(*) FROM messages WHERE id = ? AND (waits = 1 OR wish = 'note')", id); err != nil {
				return err
			} else if n == 0 {
				return gone
			}
			if err := t.exec("DELETE FROM messages WHERE id = ?", id); err != nil {
				return err
			}
		}
		for _, id := range a.New {
			if n, err := count("SELECT count(*) FROM inputs i WHERE id = ? AND state = 'new' AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.project_id = i.project_id AND m.num = i.num) AND NOT EXISTS (SELECT 1 FROM input_changes x WHERE x.input_id = i.id)", id); err != nil {
				return err
			} else if n == 0 {
				return gone
			}
			if err := t.exec("UPDATE inputs SET state = 'dismissed', outcome = 'Taken back.', closed_at = ? WHERE id = ?", t.now, id); err != nil {
				return err
			}
		}
		if tried > 0 {
			num, title := int64(0), ""
			if err := t.QueryRowContext(ctx, "SELECT num, title FROM changes WHERE id = ?", tried).Scan(&num, &title); err != nil {
				return err
			}
			return t.note(untried, p.ref(num), title, "")
		}
		return t.note("took back", strings.ToUpper(ref), "", "")
	})
}

// number brings back what JSON made of a number.
func number(v any) any {
	n, ok := v.(json.Number)
	if !ok {
		return v
	}
	if i, err := n.Int64(); err == nil {
		return i
	}
	f, _ := n.Float64()
	return f
}
