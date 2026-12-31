package store

import (
	"slices"
	"testing"
	"time"
)

func TestTheLatestHasEachThingOnce(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	now := s.Now()
	at := func(minutes int) { s.Now = func() time.Time { return now.Add(time.Duration(minutes) * time.Minute) } }
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	became, err := s.AddInput(ctx, ada, p, "idea", "remind me of things", About{})
	must(err)
	other, err := s.AddInput(ctx, ada, p, "feedback", "it is slow", About{})
	must(err)
	in := reminders()
	in.Changes[0].Inputs = []string{became}
	got, err := s.Propose(ctx, claude, p, in)
	must(err)
	ref := got.Changes[0]
	must(s.Move(ctx, ada, p, []string{ref}, Next, ""))
	must(s.Start(ctx, claude, p, []string{ref}, "Claude", false))
	for i := range 5 {
		at(i + 1)
		must(s.Report(ctx, claude, p, ref, "Claude", Report{Note: "still at it"}))
	}
	all, err := s.Latest(ctx, p.ID, 0, 100)
	must(err)
	refs := make([]string, 0, len(all))
	for _, x := range all {
		refs = append(refs, x.Ref)
	}
	if !slices.Equal(refs, []string{ref, other}) {
		t.Fatalf("got %v, not the change and the feedback once each", refs)
	}
	if all[0].At != now.Add(5*time.Minute).Unix() || all[0].Stage != Building || all[1].Kind != "feedback" {
		t.Errorf("not as it stands now: %+v", all)
	}
	if more, err := s.Latest(ctx, p.ID, all[0].Event, 100); err != nil || len(more) != 1 || more[0].Ref != other {
		t.Errorf("the page after the first: %+v %v", more, err)
	}

	// An edit is no news.
	at(9)
	_, err = s.Propose(ctx, claude, p, Proposal{Changes: []ProposedChange{{Ref: ref, ChangeEdit: ChangeEdit{Title: ptr("Remind everyone")}}}})
	must(err)
	if again, _ := s.Latest(ctx, p.ID, 0, 1); again[0].At != all[0].At || again[0].Title != "Remind everyone" {
		t.Errorf("after an edit: %+v", again)
	}
}

func TestTheFlowOfADay(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	if _, err := s.AddInput(ctx, ada, p, "idea", "of yesterday", About{}); err != nil {
		t.Fatal(err)
	}
	now := s.Now().Add(24 * time.Hour)
	s.Now = func() time.Time { return now }
	since := now.Add(-time.Hour).Unix()
	if f, err := s.Flow(ctx, p.ID, since); err != nil || f != (Flow{}) {
		t.Fatalf("a day with nothing: %+v %v", f, err)
	}
	if _, err := s.AddInput(ctx, ada, p, "idea", "of today", About{}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, got.Changes, Shipped, ""); err != nil {
		t.Fatal(err)
	}
	if f, err := s.Flow(ctx, p.ID, since); err != nil || f != (Flow{Came: 1, Newest: "of today", Out: 1, Shipped: "Remind people"}) {
		t.Errorf("got %+v %v", f, err)
	}
}

func TestTheRunsOfADay(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	now := s.Now()
	at := func(d time.Duration) { s.Now = func() time.Time { return now.Add(d) } }
	got, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	ref := got.Changes[0]
	if err := s.Move(ctx, ada, p, []string{ref}, Next, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Start(ctx, claude, p, []string{ref}, "Claude", false); err != nil {
		t.Fatal(err)
	}
	at(10 * time.Minute)
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Note: "half of it"}); err != nil {
		t.Fatal(err)
	}
	want := Run{Ref: ref, Title: "Remind people", Who: "Claude", Started: now.Unix(), Beat: now.Add(10 * time.Minute).Unix()}
	if all, err := s.Runs(ctx, p.ID, now.Add(time.Hour).Unix()); err != nil || len(all) != 1 || all[0] != want {
		t.Fatalf("at work: got %+v %v, not %+v", all, err, want)
	}
	at(20 * time.Minute)
	if err := s.Move(ctx, ada, p, []string{ref}, Next, ""); err != nil {
		t.Fatal(err)
	}
	want.Ended = now.Add(20 * time.Minute).Unix()
	if all, err := s.Runs(ctx, p.ID, now.Unix()); err != nil || len(all) != 1 || all[0] != want {
		t.Errorf("ended: got %+v %v, not %+v", all, err, want)
	}
	if all, err := s.Runs(ctx, p.ID, now.Add(time.Hour).Unix()); err != nil || len(all) != 0 {
		t.Errorf("long ago: %+v %v", all, err)
	}
}
