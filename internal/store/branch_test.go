package store

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestTheMainBranchIsClosed(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	now := s.Now()
	at := func(d time.Duration) { s.Now = func() time.Time { return now.Add(d) } }
	at(0)
	again := func() {
		t.Helper()
		got, err := s.Project(ctx, ada.UserID, p.Slug)
		if err != nil {
			t.Fatal(err)
		}
		p = got
	}
	var refs []string
	for _, name := range []string{"one", "two", "three", "new"} {
		in := reminders()
		in.Changes = in.Changes[:1]
		in.Changes[0].Slug, in.Changes[0].Title = name, ptr("Change "+name)
		got, err := s.Propose(ctx, claude, p, in)
		if err != nil {
			t.Fatal(err)
		}
		refs = append(refs, got.Changes...)
	}
	if err := s.Move(ctx, ada, p, refs, Next, ""); err != nil {
		t.Fatal(err)
	}
	line := func() (out []Queued) {
		t.Helper()
		q, err := s.Queue(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		return q.Items
	}
	names := func() (out []string) {
		for _, i := range line() {
			out = append(out, i.Ref)
		}
		return
	}

	if err := s.CloseBranch(ctx, claude, p, "Claude, thread One", " "); err == nil {
		t.Error("closed without a reason")
	}
	if err := s.CloseBranch(ctx, claude, p, "Claude, thread One", "Version 1.33 goes out."); err != nil {
		t.Fatal(err)
	}
	again()
	if p.Closed != "Version 1.33 goes out." || p.ClosedBy != "Claude, thread One" || p.ClosedAt != now.Unix() {
		t.Fatalf("it does not say why, who and since when: %+v", p)
	}
	built := refs[:3]
	for _, ref := range built {
		if err := s.Start(ctx, claude, p, []string{ref}, "Claude, thread One", false); err != nil {
			t.Fatal(err)
		}
		if err := s.Report(ctx, claude, p, ref, "Claude, thread One", Report{Waiting: &Hold{Why: HoldBranch, Note: "Closed.", At: "branch " + ref}}); err != nil {
			t.Fatal(err)
		}
	}
	at(10 * time.Hour)
	if got := names(); !slices.Equal(got, refs[3:]) {
		t.Errorf("while it is closed the line has %v", got)
	}

	// A person opens it: the three come first, for who built them.
	if err := s.Discuss(ctx, ada, p, refs[3:], "How is it?", ""); err != nil {
		t.Fatal(err)
	}
	got, err := s.OpenBranch(ctx, ada, p)
	if err != nil || !slices.Equal(got, built) {
		t.Fatalf("%v, %v", got, err)
	}
	again()
	if p.Closed != "" || p.ClosedAt != 0 {
		t.Errorf("still closed: %+v", p)
	}
	if got := names(); !slices.Equal(got, append([]string{refs[3]}, built...)) {
		t.Errorf("a message comes first, then what waited: %v", got)
	}
	for _, i := range line()[1:] {
		if i.Why != "opened" || i.For != "Claude, thread One" {
			t.Errorf("it does not say whose it is: %+v", i)
		}
	}
	start := func(ref, who string) error { return s.Start(ctx, claude, p, []string{ref}, who, false) }
	if err := start(built[0], "Claude, thread Two"); err == nil || !strings.Contains(err.Error(), "was built by Claude, thread One") {
		t.Errorf("another agent takes it: %v", err)
	}
	if err := start(built[0], "Claude, thread One"); err != nil {
		t.Error(err)
	}
	at(12*time.Hour + time.Second)
	if i := line()[1]; i.Ref != built[1] || i.For != "" {
		t.Errorf("after two hours it is not for anyone: %+v", i)
	}
	if err := start(built[1], "Claude, thread Two"); err != nil {
		t.Error(err)
	}
}
