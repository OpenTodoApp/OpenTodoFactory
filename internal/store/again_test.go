package store

import (
	"slices"
	"strings"
	"testing"
)

func TestTheLastAnswerIsTakenBack(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	got, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	change := got.Changes[0]
	said, err := s.AddInput(ctx, ada, p, "idea", "Louder", About{})
	if err != nil {
		t.Fatal(err)
	}
	ask := func() string {
		t.Helper()
		ref, err := s.Ask(ctx, claude, p, Decision{Question: "How loud?", Context: "It is quiet.", Reason: "It is heard.", Takes: "phone", Refs: []string{said},
			Options: []Option{{Label: "Loud", Effect: "It is loud.", Accepts: []string{change}}, {Label: "Not", Effect: "Nothing."}}})
		if err != nil {
			t.Fatal(err)
		}
		return ref
	}
	state := func(ref string) string {
		t.Helper()
		all, err := s.Decisions(ctx, p, "")
		if err != nil {
			t.Fatal(err)
		}
		d := all[slices.IndexFunc(all, func(d Decision) bool { return d.Ref == ref })]
		c, err := s.Change(ctx, p, change)
		if err != nil {
			t.Fatal(err)
		}
		i, err := s.Inputs(ctx, p.ID, InputFilter{Ref: said})
		if err != nil {
			t.Fatal(err)
		}
		if d.Takes != "phone" {
			t.Fatalf("what it takes is lost: %+v", d)
		}
		if len(i[0].Notes) > 0 {
			return d.State + " " + c.Stage + " told"
		}
		return d.State + " " + c.Stage
	}
	keep := Keep(ctx)

	ref := ask()
	before := state(ref)
	if err := s.Decide(keep, ada, p, ref, 0, ""); err != nil {
		t.Fatal(err)
	}
	if now := state(ref); now != "decided next told" {
		t.Fatal(now)
	}
	if refs, err := s.LastAnswer(ctx, ada, p); err != nil || !slices.Contains(refs, ref) {
		t.Fatal(refs, err)
	}
	if err := s.TakeBack(ctx, ada, p, "OT-999"); err == nil {
		t.Fatal("took back what was not answered")
	}
	if err := s.TakeBack(ctx, ada, p, ref); err != nil {
		t.Fatal(err)
	}
	if now := state(ref); now != before {
		t.Fatalf("%s, and was %s", now, before)
	}
	if err := s.TakeBack(ctx, ada, p, ref); err == nil {
		t.Fatal("took it back twice")
	}

	// An agent went on from it: it stays.
	if err := s.Decide(keep, ada, p, ref, 0, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, claude, p, []string{said}, "On it.", ""); err != nil {
		t.Fatal(err)
	}
	if err := s.TakeBack(ctx, ada, p, ref); err == nil {
		t.Fatal("took back what an agent has taken up")
	}
	if now := state(ref); now != "decided next told" {
		t.Fatalf("half of it was taken back: %s", now)
	}

	// Outside of a group nothing is kept.
	if err := s.Move(ctx, ada, p, []string{change}, Backlog, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.TakeBack(ctx, ada, p, change); err == nil {
		t.Fatal("took back what was not answered in a group")
	}

	// A point set right is unclear again, and the yes that takes it is no longer there.
	if err := s.SayBack(ctx, claude, p, change, "So?", []Understood{{Text: "Where?", Answers: []string{"Phone", "Everywhere"}}}); err != nil {
		t.Fatal(err)
	}
	point := func() (n Note) {
		t.Helper()
		c, err := s.Change(ctx, p, change)
		if err != nil {
			t.Fatal(err)
		}
		return c.Talk[len(c.Talk)-1]
	}
	if _, err := s.SetRight(keep, ada, p, point().ID, 0, "Phone", ""); err != nil {
		t.Fatal(err)
	}
	if got := point().Points; len(got) != 1 || got[0].Answer != "Phone" {
		t.Fatal(got)
	}
	if err := s.TakeBack(ctx, ada, p, change); err != nil {
		t.Fatal(err)
	}
	if got := point().Points; len(got) != 1 || got[0].Answer != "" {
		t.Fatal(got)
	}
}

func TestAnAgentGivesWholeAddresses(t *testing.T) {
	s, p, person, claude := opened(t)
	ctx := t.Context()
	const run = "OpenTodoApp/OpenTodo/actions/runs/1"
	ask := func(at string) error {
		_, err := s.Ask(ctx, claude, p, Decision{Question: "Approve it?", Context: "It waits here: " + at, Reason: "It is built.", Options: []Option{{Label: "Yes", Effect: "It goes on."}, {Label: "No", Effect: "It stays."}}})
		return err
	}
	if err := ask(run); err == nil || !strings.Contains(err.Error(), "https://") {
		t.Error(err)
	}
	if err := ask("https://github.com/" + run); err != nil {
		t.Error(err)
	}
	said, err := s.AddInput(ctx, person, p, "idea", "See "+run, About{})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, claude, p, []string{said}, "Approve "+run, ""); err == nil {
		t.Error("an address that leads nowhere")
	}
	if err := s.Discuss(ctx, person, p, []string{said}, "Look at "+run, ""); err != nil {
		t.Error("a person writes as they like:", err)
	}
}
