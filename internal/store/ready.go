package store

import (
	"cmp"
	"context"
	"slices"
)

// Ready is a change that can be built now, with what to know before it begins.
type Ready struct {
	Change
	// Beside are the changes someone is on, or with an open pull request, that touch the same features: the code may meet.
	Beside []string `json:"beside"`
}

// Blocked is a change that has to wait, and for what.
type Blocked struct {
	Ref  string   `json:"ref"`
	Name string   `json:"title"`
	On   []string `json:"on"`
	// Said tells those a person or an agent said it waits for from those that follow from its requirements.
	Said bool `json:"said"`
}

// Ready says what can be built now: accepted, with nobody on it and nothing it needs still open. A change needs those it
// says it waits for, and the one that adds a requirement it changes. What is next up comes first, then by priority.
func (s *Store) Ready(ctx context.Context, p *Project) (ready []Ready, blocked []Blocked, err error) {
	all, err := s.Changes(ctx, p, "", 0)
	if err != nil {
		return nil, nil, err
	}
	type need struct{ change, on string }
	needs, err := list(ctx, s.rd, func(r scanner) (n need, err error) {
		var a, b int64
		err = r.Scan(&a, &b)
		return need{p.ref(a), p.ref(b)}, err
	}, `SELECT DISTINCT c.num, o.num FROM deltas d JOIN changes c ON c.id = d.change_id
	  JOIN deltas a ON a.feature_id = d.feature_id AND a.change_id <> d.change_id AND ((a.op = 'add' AND a.name = d.name) OR (a.op = 'rename' AND a.new_name = d.name))
	  JOIN changes o ON o.id = a.change_id
	  LEFT JOIN requirements r ON r.feature_id = d.feature_id AND r.name = d.name
	  WHERE c.project_id = ? AND d.op <> 'add' AND r.id IS NULL AND c.stage IN `+open+` AND o.stage IN `+open, p.ID)
	if err != nil {
		return nil, nil, err
	}
	ready, blocked = []Ready{}, []Blocked{}
	for _, c := range all {
		if (c.Stage != Backlog && c.Stage != Next) || (c.Work != nil && !c.Work.Quiet) {
			continue
		}
		on := slices.Clone(c.Waits)
		for _, n := range needs {
			if n.change == c.Ref && !slices.Contains(on, n.on) {
				on = append(on, n.on)
			}
		}
		if len(on) > 0 {
			blocked = append(blocked, Blocked{c.Ref, c.Title, on, len(c.Waits) > 0})
			continue
		}
		r := Ready{Change: c, Beside: []string{}}
		for _, o := range all {
			busy := o.Work != nil && !o.Work.Quiet || slices.ContainsFunc(o.Links, func(l Link) bool { return l.Kind == "pr" && l.State == "open" })
			if busy && (o.Stage == Building || o.Stage == Review) && slices.ContainsFunc(o.Features, func(f string) bool { return slices.Contains(c.Features, f) }) {
				r.Beside = append(r.Beside, o.Ref)
			}
		}
		ready = append(ready, r)
	}
	slices.SortStableFunc(ready, func(a, b Ready) int {
		if a.Stage != b.Stage {
			return -cmp.Compare(slices.Index(Stages, a.Stage), slices.Index(Stages, b.Stage))
		}
		if a.Stage == Next {
			return 0 // a person put them in order
		}
		return -cmp.Compare(slices.Index(Priorities, a.Priority), slices.Index(Priorities, b.Priority))
	})
	return ready, blocked, nil
}
