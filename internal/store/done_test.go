package store

import "testing"

func TestWhatIsDoneDoesNotComeBack(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	ref, err := s.AddInput(ctx, ada, p, "feedback", "The nightly run fails", About{})
	if err != nil {
		t.Fatal(err)
	}
	say := func(who Actor, words, wish string) {
		t.Helper()
		if err := s.Discuss(ctx, who, p, []string{ref}, words, wish); err != nil {
			t.Fatal(err)
		}
	}
	is := func(state, outcome string, calm bool, line int) {
		t.Helper()
		all, err := s.Inputs(ctx, p.ID, InputFilter{Ref: ref})
		if err != nil {
			t.Fatal(err)
		}
		i := all[0]
		if i.State != state || i.Outcome != outcome || i.Notes[len(i.Notes)-1].Calm != calm {
			t.Errorf("state %q, outcome %q, notes %+v", i.State, i.Outcome, i.Notes)
		}
		q, err := s.Queue(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		if len(q.Items) != line {
			t.Errorf("in line: %+v, want %d", q.Items, line)
		}
	}
	say(ada, "", "go")
	say(claude, "What do you mean by nightly?", "")
	is("new", "", false, 0)
	say(claude, "I am on it.", "nothing")
	is("new", "", true, 0)
	say(claude, "Nothing needed from you. It is being checked.", "")
	is("new", "", true, 0)
	say(ada, "", "go")
	is("new", "", false, 1)
	say(claude, "Nothing needed from you. It is fixed.", "close")
	is("done", "It is fixed.", true, 0)
	say(ada, "just for me", "note")
	is("done", "It is fixed.", false, 0)
	say(ada, "It failed again", "")
	is("new", "", false, 1)

	if err := s.Discuss(ctx, ada, p, []string{ref}, "Done", "close"); err == nil {
		t.Error("a person closes it with the button, not with a wish")
	}
	if _, err := s.Ask(ctx, claude, p, Decision{Question: "Which run?", Context: "Two failed.", Reason: "It is the newer.", Refs: []string{ref},
		Options: []Option{{Label: "The first", Effect: "It is fixed."}, {Label: "The second", Effect: "It is fixed."}}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, claude, p, []string{ref}, "Fixed.", "close"); err == nil {
		t.Error("closed over a question that waits for a person")
	}
}
