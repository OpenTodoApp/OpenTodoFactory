package store

import (
	"context"
	"strings"
	"testing"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

func TestAStepForAPerson(t *testing.T) {
	ctx := context.Background()
	s, err := Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	u, _ := s.AddOwner(ctx, "a@example.org", "Ada", "x")
	ada, claude := Actor{UserID: u.ID, Name: "Ada", Kind: Human}, Actor{UserID: u.ID, Name: "Claude", Kind: Agent}
	p, err := s.AddProject(ctx, ada, Project{Name: "P", Key: "PX", Repo: "a/b"})
	if err != nil {
		t.Fatal(err)
	}
	step := func(page string, refs ...string) (Decision, bool, error) {
		return s.RequestStep(ctx, claude, p, Decision{Question: "Approve it", Context: "It is ready.", Refs: refs, Step: &Step{Pages: []Page{{Label: "Approve", URL: page}}}}, "It stays.")
	}
	for _, page := range []string{"", "github.com/a/b/actions/runs/7", "http://github.com/a", "javascript:alert(1)", "https://", "https://me:pw@github.com/a"} {
		if _, _, err := step(page); err == nil || !strings.Contains(err.Error(), "whole address") {
			t.Errorf("%q: %v", page, err)
		}
	}
	first, there, err := step("https://github.com/a/b/actions/runs/7")
	if err != nil || there {
		t.Fatal(there, err)
	}
	for _, page := range []string{"https://github.com/a/b/actions/runs/7", "https://github.com/A/B/actions/runs/7/attempts/2", "https://github.com/a/b/actions/runs/7#summary"} {
		if d, there, err := step(page); err != nil || !there || d.Ref != first.Ref {
			t.Errorf("%s made another: %v %v", page, d.Ref, err)
		}
	}
	if d, there, err := step("https://github.com/a/b/actions/runs/70"); err != nil || there {
		t.Errorf("another run is another step: %v %v", d.Ref, err)
	}
	if _, err := s.Withdraw(ctx, claude, p, first.Ref); err != nil {
		t.Fatal(err)
	}
	if again, there, err := step("https://github.com/a/b/actions/runs/7"); err != nil || there {
		t.Errorf("it was taken back, and is asked anew: %v %v", again.Ref, err)
	}
	// What waited for it goes on with the person's word, and also when GitHub says it.
	for n, end := range []func(ref string) error{
		func(ref string) error { return s.Decide(ctx, ada, p, ref, 0, "") },
		func(ref string) error {
			return s.EndStep(ctx, Actor{Name: "GitHub", Kind: System}, p, ref, StepDone, "ada")
		},
	} {
		slug := []string{"one", "two"}[n]
		title := slug
		if _, err := s.Propose(ctx, ada, p, Proposal{Features: []ProposedFeature{{Slug: "f-" + slug, FeatureEdit: FeatureEdit{Purpose: &title}}},
			Changes: []ProposedChange{{Slug: slug, ChangeEdit: ChangeEdit{Title: &title, Requirements: &[]FeatureDelta{{Feature: "f-" + slug, Delta: spec.Delta{Op: spec.Add, Name: "R", Text: "It SHALL work.\n\n#### Scenario: S\n- **WHEN** a\n- **THEN** b"}}}}}}}); err != nil {
			t.Fatal(err)
		}
		if err := s.Start(ctx, ada, p, []string{slug}, "Claude", false); err != nil {
			t.Fatal(err)
		}
		d, _, err := step("https://example.org/keys/"+slug, slug)
		if err != nil {
			t.Fatal(err)
		}
		if err := s.Report(ctx, claude, p, slug, "Claude", Report{Waiting: &Hold{Why: HoldPerson, Note: "It needs the key.", At: "a branch"}}); err != nil {
			t.Fatal(err)
		}
		if err := end(d.Ref); err != nil {
			t.Fatal(err)
		}
		if c, err := s.Change(ctx, p, slug); err != nil || c.Work.Hold.Waits() {
			t.Errorf("%s still waits (%v)", slug, err)
		}
		if err := end(d.Ref); (err != nil) != (n == 0) { // GitHub may say it twice
			t.Errorf("%s ended twice: %v", slug, err)
		}
	}
}
