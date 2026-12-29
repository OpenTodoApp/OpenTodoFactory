package store

import (
	"context"
	"slices"
	"testing"
	"time"
)

func TestAReplyBringsBackWhatARuleAnswered(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	now := s.Now()
	s.Now = func() time.Time { now = now.Add(time.Second); return now }
	do := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const issue = "https://github.com/a/b/issues/"
	report := func(n, by, text string, trusted bool) (ref string) {
		t.Helper()
		do(s.write(ctx, ada, p, func(tx *tx) (err error) {
			ref, err = tx.addInput(Actor{Name: "@" + by, Kind: Human}, "feedback", "", text, issue+n, trusted)
			return
		}))
		return ref
	}
	ask := func(ref string) Decision {
		t.Helper()
		d, _, err := s.AskOrRule(ctx, claude, p, Decision{Kind: KindSolved, Question: "It is solved. Post the reply?", Context: "It is written.", Reason: "It works.", Refs: []string{ref},
			Options: []Option{{Label: "Post it and close", Effect: "The issue is closed.", Is: "close"}, {Label: "Post it", Effect: "It stays open.", Is: "open"}}})
		do(err)
		return d
	}
	find := func(ref string) Decision {
		t.Helper()
		all, err := s.Decisions(ctx, p, "")
		do(err)
		return all[slices.IndexFunc(all, func(d Decision) bool { return d.Ref == ref })]
	}
	state := func(ref string) string {
		t.Helper()
		all, err := s.Inputs(ctx, p.ID, InputFilter{})
		do(err)
		return all[slices.IndexFunc(all, func(i Input) bool { return i.Ref == ref })].State
	}

	if at, err := s.Awaited(ctx, p); at != 0 || err != nil {
		t.Errorf("GitHub is asked for nothing: %d %v", at, err)
	}
	rule := Rule{Kind: KindSolved, Answer: "close", From: FromAnyone, On: true}
	do(s.SetRule(ctx, ada, p, rule))
	first, other := report("1", "eve", "It crashes.", false), report("2", "bob", "It is slow.", false)
	d, e := ask(first), ask(other)
	if !d.Ruled || !e.Ruled {
		t.Fatal("the rule is on")
	}
	if at, _ := s.Awaited(ctx, p); at == 0 {
		t.Error("nobody listens for a reply")
	}

	// Before the answer, from somebody else, or on another issue: nothing.
	hear := func(r Reply) { t.Helper(); do(s.TakeReplies(ctx, Actor{Name: "GitHub", Kind: System}, p, []Reply{r})) }
	hear(Reply{Issue: issue + "1", By: "eve", At: d.Decided - 5, Text: "More about it."})
	hear(Reply{Issue: issue + "1", By: "bob", At: d.Decided + 5, Text: "Me too."})
	if find(d.Ref).State != Decided {
		t.Fatal("it came back for nothing")
	}
	gone := []Issue{{URL: issue + "1", By: "eve", Closed: true}}
	p.Issues = IssuesAll
	do(s.TakeIssues(ctx, Actor{Name: "GitHub", Kind: System}, p, gone))
	if state(first) != "dismissed" {
		t.Fatal("closed on GitHub")
	}
	hear(Reply{Issue: issue + "1", By: "eve", At: d.Decided + 5, Text: "It still crashes.", URL: issue + "1#c"})
	back := find(d.Ref)
	if back.State != Asked || back.Reply == nil || back.Reply.Text != "It still crashes." || back.Reply.Did != "Post it and close" || back.Undone == 0 {
		t.Fatalf("%+v", back)
	}

	// What an exception would have changed is known before there is one.
	all, err := s.Rules(ctx, p)
	do(err)
	kept := all.Rules[slices.IndexFunc(all.Rules, func(r Rule) bool { return r.Kind == KindSolved })]
	if !slices.Equal(kept.Spared[ExceptAgain], []string{d.Ref}) || len(kept.Spared[ExceptData]) > 0 {
		t.Errorf("%v", kept.Spared)
	}

	// The answer hands it to an agent, also when the issue is closed still.
	do(s.Decide(ctx, ada, p, d.Ref, 0, ""))
	do(s.TakeIssues(ctx, Actor{Name: "GitHub", Kind: System}, p, gone))
	if state(first) != "new" {
		t.Error("nobody looks into it again")
	}

	// With the exceptions, what they cover waits for a person, and the rest is answered still.
	if ask(report("3", "eve", "It is blue.", false)).State != Decided {
		t.Error("without an exception the rule answers")
	}
	rule.Except = []string{ExceptAgain, ExceptData}
	if s.SetRule(ctx, claude, p, rule) == nil {
		t.Error("an agent added an exception")
	}
	do(s.SetRule(ctx, ada, p, rule))
	for text, want := range map[string]string{"It is red.": Decided, "My notes are gone.": Asked, "Le note sono sparite.": Asked} {
		if got := ask(report("b"+text, "bob", text, false)).State; got != want {
			t.Errorf("%s: %s", text, got)
		}
	}
	if ask(report("4", "eve", "It is green.", false)).State != Asked {
		t.Error("who said once that it was not solved is not asked about")
	}
	for _, bad := range []Rule{{Kind: KindLook, Answer: "build", On: true, Except: []string{ExceptData}}, {Kind: KindSolved, Answer: "close", From: FromTrusted, Except: []string{ExceptOurs}}, {Kind: KindSolved, Answer: "close", From: FromAnyone, Except: []string{"else"}}} {
		if s.SetRule(ctx, ada, p, bad) == nil {
			t.Errorf("%+v", bad)
		}
	}
}
