package store

import (
	"context"
	"slices"
)

// Queued is something that waits for an agent.
type Queued struct {
	Ref   string `json:"ref"`
	Title string `json:"title"`
	Input bool   `json:"input"`
	Stage string `json:"stage"`
	// Why is answer (a person wrote), opened (built, and the branch it waited for is open), merge (built, and the project lets agents merge), finish (begun, and nobody is on it), write (its requests to a person are unclear) or
	// shape (new, and the project wants agents to look into what comes in) or build (accepted).
	Why   string `json:"why"`
	Since int64  `json:"since"`
	// Waits are the changes that have to go out before it can be built.
	Waits []string `json:"waits"`

	// For is the agent that built it and has it first, until Until; empty when anyone may take it.
	For   string `json:"for"`
	Until int64  `json:"-"`
	// Handed says that a person pressed “Build it” for it.
	Handed bool `json:"handed"`
	// Pictures is how many it has.
	Pictures int `json:"-"`

	Talk   *Talk   `json:"-"`
	Change *Change `json:"-"`
}

// Queue is what waits for the agents of a project, the first to take first, and when one looked last.
type Queue struct {
	Items []Queued `json:"items"`
	// Checked is when an agent last asked what waits, and CheckedBy who; 0 when none ever did.
	Checked   int64  `json:"checked"`
	CheckedBy string `json:"checkedBy"`
	// Next is about when the look after the last is due, when the looks have a rhythm; 0 when nothing can be promised. Once it is
	// past, agents are late.
	Next int64 `json:"next"`
}

// Queue lists what waits for an agent: messages of people first, then what waited for the main branch, then work that was begun, then what is accepted in the
// order people gave it.
func (s *Store) Queue(ctx context.Context, p *Project) (*Queue, error) {
	q := &Queue{Items: []Queued{}}
	if err := s.rd.QueryRowContext(ctx, "SELECT checked_at, checked_by FROM projects WHERE id = ?", p.ID).Scan(&q.Checked, &q.CheckedBy); err != nil {
		return nil, err
	}
	looks, err := list(ctx, s.rd, func(r scanner) (at int64, err error) {
		err = r.Scan(&at)
		return at, err
	}, "SELECT at FROM looks WHERE project_id = ?", p.ID)
	if err != nil {
		return nil, err
	}
	if len(looks) > 0 {
		q.Next = nextLook(looks, slices.Max(looks))
	}
	talks, err := s.talks(ctx, p)
	if err != nil {
		return nil, err
	}
	ready, blocked, err := s.Ready(ctx, p)
	if err != nil {
		return nil, err
	}
	all, err := s.Changes(ctx, p, "", 0)
	if err != nil {
		return nil, err
	}
	for i := range talks {
		v := &talks[i]
		at := slices.IndexFunc(v.Notes, func(n Note) bool { return n.Waits })
		one := Queued{Ref: v.Ref, Title: v.Title, Input: v.Input, Stage: v.Stage, Why: "answer", Since: v.Notes[max(at, 0)].At, Waits: []string{}, Talk: v}
		if c := slices.IndexFunc(all, func(c Change) bool { return c.Ref == v.Ref }); c >= 0 {
			if w := all[c].Work; w != nil && !w.Quiet && !w.Hold.Waits() {
				continue // whoever is on it is told with their next report
			}
			one.Change = &all[c]
		}
		q.Items = append(q.Items, one)
	}
	add := func(c *Change, why string, waits []string) {
		if !slices.ContainsFunc(q.Items, func(x Queued) bool { return x.Ref == c.Ref }) {
			q.Items = append(q.Items, Queued{Ref: c.Ref, Title: c.Title, Stage: c.Stage, Why: why, Since: c.Updated, Waits: waits, Change: c})
		}
	}
	for i := range all { // what waited for the main branch, first for who built it
		if c := &all[i]; c.Stage == Building && c.Work != nil && c.Work.Hold.opened() {
			add(c, "opened", []string{})
			if last := &q.Items[len(q.Items)-1]; last.Ref == c.Ref && last.Why == "opened" {
				if last.Until = c.Work.Hold.kept(s.Now()); last.Until > 0 {
					last.For = c.Work.Who
				}
			}
		}
	}
	if p.AgentsMerge && p.Closed == "" {
		for i := range all {
			if c := &all[i]; c.Stage == Review && (c.Work == nil || c.Work.Quiet) && c.Done == c.Tasks && c.openPull() && !c.CheckCode {
				add(c, "merge", []string{})
			}
		}
	}
	// What a person handed over comes before what was only begun or accepted some time.
	handed, err := list(ctx, s.rd, text, `SELECT ?2 || '-' || c.num FROM changes c WHERE c.project_id = ?1 AND c.stage = 'next' AND EXISTS (
	  SELECT 1 FROM messages m WHERE m.project_id = ?1 AND m.by_kind = 'human' AND m.wish = 'go' AND (m.num = c.num OR m.num IN (SELECT i.num FROM inputs i JOIN input_changes x ON x.input_id = i.id WHERE x.change_id = c.id)))
	  ORDER BY c.rank`, p.ID, p.Key)
	if err != nil {
		return nil, err
	}
	for _, r := range ready {
		if c := slices.IndexFunc(all, func(c Change) bool { return c.Ref == r.Ref }); c >= 0 && slices.Contains(handed, r.Ref) {
			add(&all[c], "build", []string{})
			if last := &q.Items[len(q.Items)-1]; last.Ref == r.Ref {
				last.Handed = true
			}
		}
	}
	for i := range all {
		c := &all[i]
		if c.Work != nil && !c.Work.Quiet || c.Stage != Building && c.Stage != Review && c.Stage != Release || c.Stage == Building && len(c.Links) == 0 && c.Work == nil {
			continue // of those begun elsewhere long ago, only what has work to show
		}
		if c.Tasks-c.Done-len(c.Asks)-len(c.Unclear) > 0 {
			add(c, "finish", []string{})
		} else if len(c.Unclear) > 0 {
			add(c, "write", []string{})
		} else if c.Stage == Building && c.Work != nil && c.Work.Hold != nil {
			add(c, "finish", []string{}) // what it waited for is there
		}
	}
	if p.Auto == AutoDiscuss || p.Auto == AutoPropose {
		inputs, err := s.Inputs(ctx, p.ID, InputFilter{State: "new"})
		if err != nil {
			return nil, err
		}
		asked, err := s.Decisions(ctx, p, "waiting")
		if err != nil {
			return nil, err
		}
		for _, i := range slices.Backward(inputs) {
			said := slices.ContainsFunc(i.Notes, func(n Note) bool { return n.ByKind == Agent }) || i.Split != nil
			if i.Known && !i.Held && !said && !slices.ContainsFunc(asked, func(d Decision) bool { return slices.Contains(d.Refs, i.Ref) }) &&
				!slices.ContainsFunc(q.Items, func(x Queued) bool { return x.Ref == i.Ref }) {
				q.Items = append(q.Items, Queued{Ref: i.Ref, Title: short(i.Text), Input: true, Stage: i.State, Why: "shape", Since: i.Created, Waits: []string{}})
			}
		}
	}
	for i := range all {
		c := &all[i]
		if c.Stage != Next {
			continue
		}
		if slices.ContainsFunc(ready, func(r Ready) bool { return r.Ref == c.Ref }) {
			add(c, "build", []string{})
		} else if at := slices.IndexFunc(blocked, func(b Blocked) bool { return b.Ref == c.Ref }); at >= 0 {
			add(c, "build", blocked[at].On)
		}
	}
	_, err = list(ctx, s.rd, func(r scanner) (_ struct{}, err error) {
		var ref string
		var n int
		if err = r.Scan(&ref, &n); err == nil {
			for i := range q.Items {
				if q.Items[i].Ref == ref {
					q.Items[i].Pictures = n
				}
			}
		}
		return
	}, "SELECT ref, count(*) FROM images WHERE project_id = ? AND ref <> '' GROUP BY ref", p.ID)
	return q, err
}

// openPull says whether a pull request of it waits to be merged.
func (c *Change) openPull() bool {
	return slices.ContainsFunc(c.Links, func(l Link) bool { return l.Kind == "pr" && l.State == "open" })
}

// Checked notes that an agent asked what waits, and that it has read the messages it was given. It says so at most once a
// minute, unless there is a message nobody had read.
func (s *Store) Checked(ctx context.Context, who Actor, p *Project) error {
	var last, unread int64
	if err := s.rd.QueryRowContext(ctx, "SELECT checked_at, (SELECT count(*) FROM messages WHERE project_id = ?1 AND waits = 1 AND read_at = 0) FROM projects WHERE id = ?1", p.ID).Scan(&last, &unread); err != nil {
		return err
	}
	if unread == 0 && s.Now().Unix()-last < 60 {
		return nil
	}
	return s.write(ctx, who, p, func(t *tx) error {
		if err := t.exec("UPDATE messages SET read_at = ?, read_by = ? WHERE project_id = ? AND waits = 1 AND read_at = 0", t.now, who.Name, p.ID); err != nil {
			return err
		}
		if err := t.exec("INSERT OR IGNORE INTO looks VALUES (?, ?)", p.ID, t.now); err != nil {
			return err
		}
		if err := t.exec("DELETE FROM looks WHERE project_id = ? AND at < ?", p.ID, t.now-lookKept); err != nil {
			return err
		}
		return t.exec("UPDATE projects SET checked_at = ?, checked_by = ? WHERE id = ?", t.now, who.Name, p.ID)
	})
}
