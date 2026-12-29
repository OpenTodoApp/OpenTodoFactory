package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Proposal is a set of additions and alterations written at once, whole or not at all. An agent turning ideas into work,
// the server's own model and a person's form all write one of these.
type Proposal struct {
	Features []ProposedFeature `json:"features"`
	Changes  []ProposedChange  `json:"changes"`
	Findings []Finding         `json:"findings"`
	Closed   []ClosedInput     `json:"closed"`
}

// ProposedFeature is a new feature, or what to alter in the description of one that exists.
type ProposedFeature struct {
	Slug string `json:"slug"`
	FeatureEdit
	// Built are requirements the product has already, for a feature that was never written down.
	Built []spec.Requirement `json:"built"`
}

// ProposedChange is a new change or, with a ref, what to alter in one.
type ProposedChange struct {
	Ref  string `json:"ref"`
	Slug string `json:"slug"`
	ChangeEdit
	Tests  []TestReport `json:"tests"`
	Links  []Link       `json:"links"`
	Inputs []string     `json:"inputs"` // the inputs it answers
}

// ClosedInput is an input that became no change.
type ClosedInput struct {
	Input     string `json:"input"`
	Outcome   string `json:"outcome"`
	Dismissed bool   `json:"dismissed"`
}

// Written says what a proposal became.
type Written struct {
	Features []string `json:"features"`
	Changes  []string `json:"changes"`
	Findings int      `json:"findings"`
	Stage    string   `json:"stage"`
	// Accepted are the changes that go straight in line, because a person had handed over what they came from.
	Accepted []string `json:"accepted"`
}

// Propose writes a proposal. What is wrong with it is said all at once, so that one more try is enough.
func (s *Store) Propose(ctx context.Context, who Actor, p *Project, in Proposal) (Written, error) {
	out := Written{Features: []string{}, Changes: []string{}, Stage: Backlog}
	if who.Kind == Agent && !p.AgentsAccept {
		out.Stage = Proposed
	}
	err := s.write(ctx, who, p, func(t *tx) error {
		var bad Problems
		// failed keeps a problem and goes on; any other error ends the write.
		failed := func(err error, at string) (bool, error) {
			var some Problems
			switch {
			case err == nil:
				return false, nil
			case errors.As(err, &some):
				for _, one := range some {
					bad = append(bad, at+one)
				}
				return true, nil
			case errors.Is(err, ErrNotFound):
				bad = append(bad, at+"there is no such thing in this project.")
				return true, nil
			}
			return true, err
		}
		for _, f := range in.Features {
			id, err := t.feature(f.Slug)
			fresh := err == ErrNotFound
			if fresh {
				title := f.Slug
				if f.Title != nil {
					title = *f.Title
				}
				if f.Purpose == nil || strings.TrimSpace(*f.Purpose) == "" {
					bad = append(bad, "features › "+f.Slug+": a new feature needs a purpose.")
					continue
				}
				id, err = t.addFeature(f.Slug, title, "")
			}
			if no, err := failed(err, "features › "+f.Slug+": "); no {
				if err != nil {
					return err
				}
				continue
			}
			edit := f.FeatureEdit
			edit.Requirements = nil
			if f.Built != nil {
				if !fresh && who.Kind == Agent {
					bad = append(bad, "features › "+f.Slug+": “built” is only for a feature that is new here. Alter this one with a change.")
				} else {
					for _, r := range f.Built {
						for _, wrong := range spec.Problems(r.Text) {
							bad = append(bad, fmt.Sprintf("features › %s › “%s” %s.", f.Slug, r.Name, wrong))
						}
					}
					edit.Requirements = &f.Built
				}
			}
			if no, err := failed(t.editFeature(id, edit, "described"), "features › "+f.Slug+": "); no {
				if err != nil {
					return err
				}
				continue
			}
			out.Features = append(out.Features, f.Slug)
			if err := t.note(map[bool]string{true: "added", false: "edited"}[fresh], f.Slug, *orSlug(f.Title, f.Slug), ""); err != nil {
				return err
			}
		}
		// Changes are made first and filled in after, so that one can wait for another of the same proposal by its slug.
		rows := make([]*row, len(in.Changes))
		for i, c := range in.Changes {
			var got row
			var err error
			name := c.Ref
			if c.Ref != "" {
				got, err = t.change(c.Ref)
			} else {
				name = *orSlug(c.Title, c.Slug)
				if len(deref(c.Requirements)) == 0 {
					bad = append(bad, "changes › "+name+": a new change needs at least one requirement it adds, modifies, removes or renames.")
				}
				if who.Kind == Agent && strings.TrimSpace(deref(c.Summary)) == "" {
					bad = append(bad, "changes › "+name+": a new change needs a “summary”: what changes for the person who uses the product, in one or two plain sentences.")
				}
				stage := out.Stage
				if deref(c.WordsOnly) {
					stage = Proposed // a person says yes to words in every project: nothing else proves them
				}
				got, err = t.addChange(c.Slug, deref(c.Title), stage, "")
			}
			no, err := failed(err, "changes › "+name+": ")
			if err != nil {
				return err
			}
			if !no {
				rows[i] = &got
			}
		}
		for i, c := range in.Changes {
			got := rows[i]
			if got == nil {
				continue
			}
			at := "changes › " + got.title + ": "
			if _, err := failed(t.editChange(got, c.ChangeEdit), at); err != nil {
				return err
			}
			if _, err := failed(t.report(c.Tests), at); err != nil {
				return err
			}
			for _, l := range c.Links {
				if _, err := failed(t.link(got.id, l), at); err != nil {
					return err
				}
			}
			by, err := t.handed(c.Inputs)
			if err != nil {
				return err
			}
			for _, input := range c.Inputs {
				if _, err := failed(t.closeInput(input, "done", "", got.id), at); err != nil {
					return err
				}
			}
			ref := p.ref(got.num)
			out.Changes = append(out.Changes, ref)
			verb := "proposed"
			if c.Ref != "" {
				verb = "edited"
			}
			if err := t.note(verb, ref, got.title, ""); err != nil {
				return err
			}
			if by != "" && got.stage == Proposed && !got.words { // to new words they say yes when they have read them
				if err := t.exec("UPDATE changes SET stage = ? WHERE id = ?", Next, got.id); err != nil {
					return err
				}
				got.stage = Next
				if err := t.order([]row{*got}, "start"); err != nil {
					return err
				}
				if err := t.saidYes(by, ref, got.title, ""); err != nil {
					return err
				}
				out.Accepted = append(out.Accepted, ref)
			}
		}
		for _, f := range in.Findings {
			for i, r := range f.Refs { // a finding may name a change of the same proposal by its slug
				if c, err := t.change(r); err == nil {
					f.Refs[i] = p.ref(c.num)
				}
			}
			no, err := failed(t.addFinding(f, ""), "findings › "+f.Title+": ")
			if err != nil {
				return err
			}
			if !no {
				out.Findings++
			}
		}
		for _, c := range in.Closed {
			state := "done"
			if c.Dismissed {
				state = "dismissed"
			}
			if strings.TrimSpace(c.Outcome) == "" {
				bad = append(bad, "closed › "+c.Input+": say in “outcome” what became of it.")
				continue
			}
			if _, err := failed(t.closeInput(c.Input, state, c.Outcome), "closed › "); err != nil {
				return err
			}
		}
		if bad != nil {
			return bad
		}
		return nil
	})
	return out, err
}

func deref[T any](p *T) (v T) {
	if p != nil {
		v = *p
	}
	return v
}

func orSlug(title *string, slug string) *string {
	if title != nil {
		return title
	}
	return &slug
}

// handed is who said that these inputs are to be built, when someone did and nobody took it up yet.
func (t *tx) handed(inputs []string) (string, error) {
	for _, ref := range inputs {
		num, err := ParseRef(t.project, ref)
		if err != nil {
			continue // said where it is closed
		}
		by, err := text(t.QueryRowContext(t.ctx, "SELECT by FROM messages WHERE project_id = ? AND num = ? AND by_kind = 'human' AND wish = 'go' AND waits = 1 LIMIT 1", t.project.ID, num))
		if err == nil || !noRows(err) {
			return by, err
		}
	}
	return "", nil
}
