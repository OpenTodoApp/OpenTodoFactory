package store

import (
	"testing"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// A person tried what was theirs, and a task of an agent before it is still open: nothing is left for a person.
func TestWhatAPersonTriedNoLongerWaitsForThem(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	got, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	ref := got.Changes[0]
	const tasks = `## 3. Docs and check

- [x] 3.1 The docs
- [ ] 3.2 @agent The checks pass on an emulator (the try on a real phone is 3.3)
- [ ] 3.3 @person Add a task from the notification on your phone.
  1. Pull down the notifications and tap Add task.
  Expect: the task is there.
`
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: ptr(tasks), Links: []Link{{URL: "https://github.com/a/b/pull/1"}}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, []string{ref}, Shipped, ""); err != nil {
		t.Fatal(err)
	}
	waits := func(want int) {
		t.Helper()
		all, err := s.Changes(ctx, p, "trial", 0)
		if err != nil {
			t.Fatal(err)
		}
		n, err := s.Counts(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		if len(all) != want || n.Trials != want {
			t.Errorf("%d in the list, %d counted, want %d", len(all), n.Trials, want)
		}
	}
	waits(1)
	c, err := s.Change(ctx, p, ref)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: spec.Asks(c.TaskList)[0].Line, Works: true}); err != nil {
		t.Fatal(err)
	}
	if c, err = s.Change(ctx, p, ref); err != nil || c.Done != 2 || c.Tried == nil || !c.Tried.Works {
		t.Fatalf("%+v %v", c, err)
	}
	waits(0)
}
