package store

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/spec"
)

// Quality is how much of what a change adds or alters is tested, in scenarios.
type Quality struct {
	Scenarios int `json:"scenarios"`
	Planned   int `json:"planned"` // a test is thought of, or written and not run
	Passing   int `json:"passing"`
	Failing   int `json:"failing"`
}

func (q *Quality) count(all []Scenario) {
	for _, s := range all {
		q.Scenarios++
		switch s.State {
		case "passing":
			q.Passing++
		case "failing":
			q.Failing++
		case "planned", "written":
			q.Planned++
		}
	}
}

// measure fills in where changes come from and how they are tested.
func (s *Store) measure(ctx context.Context, project int64, all []Change) error {
	at := map[int64]*Change{}
	ids := make([]int64, 0, len(all))
	for i := range all {
		all[i].Inputs = []string{}
		at[all[i].ID] = &all[i]
		ids = append(ids, all[i].ID)
	}
	raw, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	tests, err := s.Tests(ctx, project)
	if err != nil {
		return err
	}
	of := map[string][]Test{}
	for _, t := range tests {
		of[t.Feature] = append(of[t.Feature], t)
	}
	_, err = list(ctx, s.rd, func(r scanner) (_ struct{}, err error) {
		var id int64
		var feature, name, body string
		if err = r.Scan(&id, &feature, &name, &body); err == nil {
			at[id].Quality.count(cover(name, body, of[feature]))
		}
		return
	}, `SELECT d.change_id, f.slug, d.name, d.text FROM deltas d JOIN features f ON f.id = d.feature_id WHERE d.op IN ('add','modify') AND d.change_id IN (SELECT value FROM json_each(?))`, string(raw))
	if err != nil {
		return err
	}
	_, err = list(ctx, s.rd, func(r scanner) (_ struct{}, err error) {
		var id int64
		var ref string
		if err = r.Scan(&id, &ref); err == nil {
			at[id].Inputs = append(at[id].Inputs, ref)
		}
		return
	}, `SELECT x.change_id, p.key || '-' || i.num FROM input_changes x JOIN inputs i ON i.id = x.input_id JOIN projects p ON p.id = i.project_id WHERE x.change_id IN (SELECT value FROM json_each(?)) ORDER BY i.num`, string(raw))
	return err
}

// Trace follows one thing through the factory: what came in, what it was turned into and by whom, what was built, and
// how that is tested.
type Trace struct {
	Inputs  []Input `json:"inputs"`
	Changes []Pass  `json:"changes"`
}

// Pass is a change on its way: everything done to it, the oldest first.
type Pass struct {
	Change
	Requirements []FeatureDelta `json:"requirements"`
	Events       []Event        `json:"events"`
	Checks       []Test         `json:"checks"`
}

// maxPasses is how many changes a trace of a feature follows, the last first.
const maxPasses = 25

// Trace follows an input, a change or a feature.
func (s *Store) Trace(ctx context.Context, p *Project, ref string) (*Trace, error) {
	out := &Trace{Inputs: []Input{}, Changes: []Pass{}}
	var refs []string
	num, err := ParseRef(p, ref)
	if err == nil {
		if out.Inputs, err = s.Inputs(ctx, p.ID, InputFilter{Ref: p.ref(num)}); err != nil {
			return nil, err
		}
		if len(out.Inputs) > 0 {
			refs = out.Inputs[0].Changes
		} else {
			refs = []string{ref}
		}
	} else {
		refs, err = list(ctx, s.rd, text, `SELECT p.key || '-' || c.num FROM changes c JOIN projects p ON p.id = c.project_id WHERE c.project_id = ? AND c.stage <> 'dropped'
		  AND c.id IN (SELECT change_id FROM deltas d JOIN features f ON f.id = d.feature_id WHERE f.project_id = c.project_id AND f.slug = ?)
		  ORDER BY c.stage = 'shipped', c.shipped_at DESC, c.num DESC LIMIT ?`, p.ID, ref, maxPasses)
		if err != nil {
			return nil, err
		}
		if len(refs) == 0 {
			if _, err := s.Feature(ctx, p.ID, ref); err != nil {
				return nil, err
			}
		}
	}
	tests, err := s.Tests(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	for _, r := range refs {
		c, err := s.Change(ctx, p, r)
		if errors.Is(err, ErrNotFound) && len(refs) > 1 {
			continue
		} else if err != nil {
			return nil, err
		}
		done, err := s.Events(ctx, p.ID, c.Ref, 0, 200)
		if err != nil {
			return nil, err
		}
		slices.Reverse(done)
		pass := Pass{Change: c.Change, Requirements: c.Requirements, Events: done, Checks: []Test{}}
		for _, t := range tests {
			if slices.ContainsFunc(c.Requirements, func(d FeatureDelta) bool {
				return d.Feature == t.Feature && (d.Op == spec.Add || d.Op == spec.Modify) && d.Name == t.Requirement
			}) {
				pass.Checks = append(pass.Checks, t)
			}
		}
		for i := range pass.Requirements { // the trace says what, not the whole text
			pass.Requirements[i].Text, pass.Requirements[i].Before = "", ""
		}
		out.Changes = append(out.Changes, pass)
		for _, i := range c.FullInputs {
			if !slices.ContainsFunc(out.Inputs, func(have Input) bool { return have.Ref == i.Ref }) {
				out.Inputs = append(out.Inputs, i)
			}
		}
	}
	return out, nil
}
