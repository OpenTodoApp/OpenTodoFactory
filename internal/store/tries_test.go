package store

import (
	"context"
	"strings"
	"testing"
)

const onPhone = "- [ ] 3.1 @person Try it on a phone. Expect: it rings."

func TestItWorksIsTakenBackAfterTheRelease(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	if err := s.Move(ctx, ada, p, []string{ref}, Building, ""); err != nil {
		t.Fatal(err)
	}
	tasks := "- [x] 1.1 Build it.\n" + onPhone + "\n  1. Wait."
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: &tasks, Links: []Link{{Kind: "pr", URL: "https://github.com/a/b/pull/1", State: "merged"}}, Stage: Review}); err != nil {
		t.Fatal(err)
	}
	if err := s.Untry(ctx, ada, p, ref); err == nil {
		t.Fatal("took back what nobody said")
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: onPhone, Works: true}); err != nil {
		t.Fatal(err)
	}
	c, _ := s.Change(ctx, p, ref)
	if c.Stage != Shipped || len(c.Works) != 1 || c.Works[0].Number != "3.1" || c.Works[0].By != ada.Name {
		t.Fatalf("%s %+v", c.Stage, c.Works)
	}
	if err := s.Untry(ctx, ada, p, ref); err != nil {
		t.Fatal(err)
	}
	c, _ = s.Change(ctx, p, ref)
	if c.Stage != Shipped || c.Tried != nil || len(c.Works) != 0 || len(c.Asks) != 1 || len(c.Asks[0].Steps) != 1 || c.TaskList != tasks {
		t.Fatalf("%s %+v %+v\n%s", c.Stage, c.Tried, c.Asks, c.TaskList)
	}
	if all, _ := s.Changes(ctx, p, "trial", 0); len(all) != 1 {
		t.Fatal("it does not wait for the person")
	}
	// Answered again, an agent opens it again too, and the change stays where it is.
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: onPhone, Works: true}); err != nil {
		t.Fatal(err)
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Note: "The build was not out yet.", Unticked: []string{"3.1"}}); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, ref); c.Stage != Shipped || len(c.Asks) != 1 || len(c.Works) != 0 {
		t.Fatalf("%s %+v", c.Stage, c.Asks)
	}
}

func TestItWorksIsTakenBackWithoutATask(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	if err := s.Move(ctx, ada, p, []string{ref}, Release, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Try: ptr("on an iPhone"), Stage: Shipped, Links: []Link{{URL: "https://github.com/a/b/pull/1"}}}); err != nil {
		t.Fatal(err)
	}
	for range 2 { // the first was asked for, the second not
		if _, err := s.Tried(ctx, ada, p, ref, true, ""); err != nil {
			t.Fatal(err)
		}
	}
	for _, want := range []string{"", "on an iPhone"} {
		if err := s.Untry(ctx, ada, p, ref); err != nil {
			t.Fatal(err)
		}
		if c, _ := s.Change(ctx, p, ref); c.Trial != want || c.Stage != Shipped || (c.Tried == nil) != (want != "") {
			t.Fatalf("%q %+v", c.Trial, c.Tried)
		}
	}
}

// The way back inside a round forgets the answer to a try as well.
func TestTheLastAnswerToATryIsTakenBack(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	if err := s.Move(ctx, ada, p, []string{ref}, Building, ""); err != nil {
		t.Fatal(err)
	}
	tasks := onPhone + "\n  1. Wait."
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: &tasks, Stage: Review}); err != nil {
		t.Fatal(err)
	}
	if err := s.Answer(Keep(ctx), ada, p, ref, Answer{Line: onPhone, Works: true}); err != nil {
		t.Fatal(err)
	}
	if err := s.TakeBack(ctx, ada, p, ref); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, ref); c.Tried != nil || len(c.Asks) != 1 {
		t.Fatalf("%+v %+v", c.Tried, c.Asks)
	}
}

func TestANoteThatStillAsksForATry(t *testing.T) {
	c := FullChange{Works: []Worked{{TriedBy{"Ada", 5, true}, "3.1", "Try it on a watch"}}}
	for note, want := range map[string]bool{
		"A person still has to do 3.1.":                           true,
		"Needed from you: 3.1, on a watch.":                       true,
		"Merged. Needed from you: the try on a real Apple Watch.": true,
		"Nothing needed from you. 3.1 was tried.":                 false,
		"Nothing needed from you: the try is done.":               false,
		"13.1 still has to be written.":                           false,
		"Needed from you: the try of 4.1.":                        false,
		"":                                                        false,
	} {
		if got := len(c.StillAsked(note)) == 1; got != want {
			t.Errorf("%q: %v", strings.TrimSpace(note), got)
		}
	}
}
