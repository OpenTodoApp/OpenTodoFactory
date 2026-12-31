package store

import (
	"context"
	"strings"
	"testing"
)

func TestAChatAnswerSettlesTheOpenQuestion(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	stage := func() string { c, _ := s.Change(ctx, p, ref); return c.Stage }
	ask := func(yes, no Option) string {
		t.Helper()
		q, err := s.Ask(ctx, claude, p, Decision{Question: "Remind people?", Context: "They forget.", Reason: "It is cheap.", Refs: []string{ref}, Options: []Option{yes, no}})
		if err != nil {
			t.Fatal(err)
		}
		return q
	}
	yes, no := Option{Label: "Yes", Effect: "It is built.", Accepts: []string{ref}}, Option{Label: "No", Effect: "It is given up.", Drops: []string{ref}}
	q := ask(yes, no)
	chat := Decision{Answer: "sure, go", DecidedBy: "Ada", Place: "chat"}
	d, err := s.Settle(ctx, claude, p, q, 0, chat)
	if err != nil || d.State != Heard || d.Answer != "Yes. sure, go" || stage() != Proposed {
		t.Fatalf("%+v %v %s", d, err, stage())
	}
	if all, _ := s.Decisions(ctx, p, ""); len(all) != 1 || all[0].Ref != q || all[0].Picked != 0 {
		t.Fatalf("another entry: %+v", all)
	}
	if _, err := s.Settle(ctx, claude, p, q, 1, chat); err == nil {
		t.Fatal("an answer that waits was written over")
	}
	// It was not chosen: the question is open again, with its answers and nothing of the other.
	if again, err := s.Withdraw(ctx, ada, p, q); err != nil || !again {
		t.Fatal(err)
	}
	if all, _ := s.Decisions(ctx, p, Asked); len(all) != 1 || len(all[0].Options) != 2 || all[0].Answer != "" || all[0].Picked != -1 || len(all[0].Accepts) != 0 {
		t.Fatalf("%+v", all)
	}
	// Giving a change up waits as well, and the confirmation does it.
	if d, err = s.Settle(ctx, claude, p, q, 1, Decision{DecidedBy: "Ada", Place: "chat"}); err != nil || d.State != Heard || d.Answer != "No" {
		t.Fatalf("%+v %v", d, err)
	}
	if err := s.Confirm(ctx, ada, p, []Seen{{q, "No"}}); err != nil || stage() != Dropped {
		t.Fatal(err, stage())
	}
	if all, _ := s.Decisions(ctx, p, Decided); len(all) != 1 || all[0].DecidedBy != "Ada" || all[0].Place != "chat" {
		t.Fatalf("%+v", all)
	}
}

func TestAChatAnswerThatMovesNothingCountsAtOnce(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	idea, err := s.AddInput(ctx, ada, p, "idea", "Remind me", About{})
	if err != nil {
		t.Fatal(err)
	}
	ask := func(d Decision) string {
		t.Helper()
		d.Question, d.Context, d.Reason, d.Refs = "How loud?", "It is quiet.", "It is heard.", []string{idea}
		q, err := s.Ask(ctx, claude, p, d)
		if err != nil {
			t.Fatal(err)
		}
		return q
	}
	chat := Decision{Answer: "Louder than that", DecidedBy: "Ada", Place: "chat"}
	q := ask(Decision{Options: []Option{{Label: "Loud", Effect: "It rings."}, {Label: "Soft", Effect: "It hums."}}})
	if _, err := s.Settle(ctx, claude, p, q, 2, chat); err == nil {
		t.Fatal("took an option that is not there")
	}
	if d, err := s.Settle(ctx, claude, p, q, -1, chat); err != nil || d.State != Decided {
		t.Fatalf("%+v %v", d, err)
	}
	if said, _ := s.Inputs(ctx, p.ID, InputFilter{Ref: idea}); len(said[0].Notes) != 0 {
		t.Fatal("an agent spoke for the person")
	}
	// What a rule may answer is confirmed by a person, whatever the project lets agents accept.
	p.AgentsAccept = true
	q = ask(Decision{Kind: "look", Options: []Option{{Label: "Pictures first", Effect: "I draw it.", Is: "designs"}, {Label: "Build it", Effect: "I build it.", Is: "build"}}})
	if d, err := s.Settle(ctx, claude, p, q, 1, chat); err != nil || d.State != Heard {
		t.Fatalf("%+v %v", d, err)
	}
	// A person who answers it here by themselves is heard, and not the agent.
	if err := s.Decide(ctx, ada, p, q, 0, ""); err != nil {
		t.Fatal(err)
	}
	if all, _ := s.Decisions(ctx, p, Decided); all[0].Answer != "Pictures first" && all[1].Answer != "Pictures first" {
		t.Fatalf("%+v", all)
	}
}

func TestRecordedChoicesAreConfirmedTogether(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	var refs []string
	var seen []Seen
	for _, slug := range []string{"one", "two", "three", "four"} {
		in := reminders()
		if len(refs) > 0 {
			in.Features = nil
		}
		in.Changes[0].Slug, in.Changes[0].Tests = slug, nil
		(*in.Changes[0].Requirements)[0].Name = "Remind " + slug
		got, err := s.Propose(ctx, claude, p, in)
		if err != nil {
			t.Fatal(err)
		}
		d, err := s.Record(ctx, claude, p, Decision{Question: slug + "?", Answer: "Yes to " + slug, DecidedBy: "Ada", Place: "chat", Accepts: got.Changes})
		if err != nil || d.State != Heard {
			t.Fatal(err, d.State)
		}
		refs, seen = append(refs, got.Changes[0]), append(seen, Seen{d.Ref, d.Answer})
	}
	stages := func() string {
		var all []string
		for _, r := range refs {
			c, _ := s.Change(ctx, p, r)
			all = append(all, c.Stage)
		}
		return strings.Join(all, " ")
	}
	// What says something else by now was not in sight, and then none counts.
	if err := s.Confirm(ctx, ada, p, []Seen{seen[0], {seen[1].Ref, "Something else"}}); err == nil || stages() != "proposed proposed proposed proposed" {
		t.Fatal(err, stages())
	}
	if _, err := s.Withdraw(ctx, ada, p, seen[2].Ref); err != nil { // one is not right
		t.Fatal(err)
	}
	if err := s.Confirm(ctx, ada, p, seen[:2]); err != nil { // and the fourth came in meanwhile
		t.Fatal(err)
	}
	if got := stages(); got != "next next proposed proposed" {
		t.Fatal(got)
	}
	if left, _ := s.Decisions(ctx, p, Heard); len(left) != 1 || left[0].Ref != seen[3].Ref {
		t.Fatalf("%+v", left)
	}
}
