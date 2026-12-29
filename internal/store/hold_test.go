package store

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

func TestBuiltAndWaiting(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	now := s.Now()
	at := func(d time.Duration) { s.Now = func() time.Time { return now.Add(d) } }
	at(0)
	got, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	ref := got.Changes[0]
	if err := s.Move(ctx, ada, p, []string{ref}, Next, ""); err != nil {
		t.Fatal(err)
	}
	change := func() *FullChange {
		t.Helper()
		c, err := s.Change(ctx, p, ref)
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	why := func() string { // what an agent is given it for
		t.Helper()
		q, err := s.Queue(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		if i := slices.IndexFunc(q.Items, func(i Queued) bool { return i.Ref == ref }); i >= 0 {
			return q.Items[i].Why
		}
		return ""
	}
	report := func(r Report) {
		t.Helper()
		if err := s.Report(ctx, claude, p, ref, "Claude, thread One", r); err != nil {
			t.Fatal(err)
		}
	}
	refused := func(want string, err error) {
		t.Helper()
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%q is not in %v", want, err)
		}
	}
	start := func(who string, takeOver bool) error { return s.Start(ctx, claude, p, []string{ref}, who, takeOver) }

	closed := &Hold{Why: HoldBranch, Note: "Main is closed until 1.33 is out.", At: "commit 1a2b3c4"}
	refused("start_work first", s.Report(ctx, claude, p, ref, "Claude, thread One", Report{Waiting: closed}))
	if err := start("Claude, thread One", false); err != nil {
		t.Fatal(err)
	}
	for want, h := range map[string]Hold{
		"“why”":    {Why: "tired", Note: "x", At: "x"},
		"“note”":   {Why: HoldBranch, At: "x"},
		"“at”":     {Why: HoldBranch, Note: "x"},
		"“pull”":   {Why: HoldPull, Note: "x", At: "x", Pull: "12"},
		"for ever": {Why: HoldPerson, Note: "x", At: "x"},
	} {
		refused(want, s.Report(ctx, claude, p, ref, "", Report{Waiting: &h}))
	}
	refused("Leave out the stage", s.Report(ctx, claude, p, ref, "", Report{Waiting: closed, Stage: Review}))

	report(Report{Tasks: ptr("- [x] 1.1 Build it\n- [ ] 1.2 Open the pull request"), Waiting: closed})
	at(10 * time.Hour)
	if w := change().Work; w == nil || w.Quiet || !w.Hold.Waits() || w.Hold.Note != closed.Note || w.Hold.At != closed.At || w.Hold.Since != now.Unix() {
		t.Fatalf("it does not say why it waits and where it is: %+v", w)
	}
	if got := why(); got != "" {
		t.Errorf("what is built is given to agents, to %s", got)
	}
	refused("built already, by Claude, thread One, and waits: the branch it goes to is closed. Main is closed until 1.33 is out. The work is at commit 1a2b3c4.", start("Claude, thread Two", false))
	if n, err := s.Counts(ctx, p.ID); err != nil || n.Working != 0 {
		t.Errorf("%d at work, %v", n.Working, err)
	}
	if runs, err := s.Runs(ctx, p.ID, now.Unix()-1); err != nil || len(runs) != 1 || runs[0].Ended != now.Unix() {
		t.Errorf("the time at work goes on: %+v, %v", runs, err)
	}

	// It counts for no limit, a word leaves it as it is, and a message of a person is given to an agent.
	p.AtOnce = 1
	other := Proposal{Changes: []ProposedChange{{Slug: "other", ChangeEdit: ChangeEdit{Title: ptr("Another"), Summary: ptr("Something else."),
		Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: "Snooze", Text: strings.ReplaceAll(rem, "remind", "snooze")}}}}}}}
	got, err = s.Propose(ctx, claude, p, other)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, got.Changes, Next, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Start(ctx, claude, p, got.Changes, "Claude, thread Two", false); err != nil {
		t.Error(err)
	}
	p.AtOnce = 0
	report(Report{Note: "Still closed."})
	if !change().Work.Hold.Waits() {
		t.Error("a word ended the wait")
	}
	if err := s.Discuss(ctx, ada, p, []string{ref}, "How is it?", ""); err != nil {
		t.Fatal(err)
	}
	if got := why(); got != "answer" || !change().Work.Hold.Waits() {
		t.Errorf("the message of a person is for %q", got)
	}
	if err := s.Discuss(ctx, claude, p, []string{ref}, "Built, it waits for the branch.", ""); err != nil {
		t.Fatal(err)
	}

	// Another pull request: over when it is merged, also with every task done.
	pull := "https://github.com/a/b/pull/7"
	report(Report{Ticked: []string{"1.2"}, Waiting: &Hold{Why: HoldPull, Note: "It builds on the new editor.", At: "branch editor-2", Pull: pull + "/files"}})
	if got := why(); got != "" {
		t.Errorf("it is given for %s", got)
	}
	if err := s.Settled(ctx, claude, p, ref, pull); err != nil {
		t.Fatal(err)
	}
	if w := change().Work; why() != "finish" || w.Hold.Waits() || !w.Quiet || w.Hold.At != "branch editor-2" {
		t.Errorf("what it waited for is there, and it is given for %q: %+v", why(), w.Hold)
	}
	if err := start("Claude, thread Two", true); err != nil {
		t.Fatal(err)
	}
	if w := change().Work; w.Hold != nil || w.Quiet {
		t.Errorf("begun again, and it waits: %+v", w)
	}

	// A person: over when they answer.
	ask := "- [ ] 2.1 @person Add a task by voice. Expect: it is in the Inbox.\n  1. Say it."
	report(Report{Tasks: &ask, Waiting: &Hold{Why: HoldPerson, Note: "Only a phone shows it.", At: "branch voice"}})
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: strings.Split(ask, "\n")[0], Text: "Nothing happens."}); err != nil {
		t.Fatal(err)
	}
	if w := change().Work; w.Hold.Waits() || why() != "finish" {
		t.Errorf("answered, and it is given for %q", why())
	}
	report(Report{Note: "I look into it."})
	if w := change().Work; w.Hold != nil || w.Quiet {
		t.Errorf("it goes on, and it waits: %+v", w)
	}
	report(Report{Waiting: closed})
	report(Report{Stage: Building})
	if w := change().Work; w.Hold != nil {
		t.Errorf("it goes on, and it waits: %+v", w)
	}
}
