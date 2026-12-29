package store

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestRules(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	now := s.Now()
	s.Now = func() time.Time { now = now.Add(time.Second); return now }
	report := func(trusted bool) string {
		t.Helper()
		var ref string
		if err := s.write(ctx, ada, p, func(tx *tx) (err error) {
			ref, err = tx.addInput(Actor{Name: "@eve", Kind: Human}, "feedback", "", "It crashes.", "", trusted)
			return
		}); err != nil {
			t.Fatal(err)
		}
		return ref
	}
	solved := func(ref string) Decision {
		return Decision{Kind: KindSolved, Question: "It is solved. Post the reply?", Context: "The reply is written.", Reason: "It works now.", Refs: []string{ref},
			Options: []Option{{Label: "Post it and close", Effect: "The issue is closed.", Is: "close"}, {Label: "Post it", Effect: "The issue stays open.", Is: "open"}, {Label: "No", Effect: "Nothing is posted."}}}
	}
	ask := func(d Decision) (Decision, string) {
		t.Helper()
		out, why, err := s.AskOrRule(ctx, claude, p, d)
		if err != nil {
			t.Fatal(err)
		}
		return out, why
	}
	rules := func() *Rules {
		t.Helper()
		all, err := s.Rules(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		return all
	}
	find := func(ref string) Decision {
		t.Helper()
		all, err := s.Decisions(ctx, p, "")
		if err != nil {
			t.Fatal(err)
		}
		return all[slices.IndexFunc(all, func(d Decision) bool { return d.Ref == ref })]
	}

	// Three equal answers: proposed, with their names, and nothing happens until it is on.
	var asked []string
	for range 3 {
		if len(rules().Proposals) > 0 {
			t.Fatal("proposed too early")
		}
		d, _ := ask(solved(report(true)))
		if d.State != Asked {
			t.Fatalf("nobody made a rule, and it is %s", d.State)
		}
		if err := s.Decide(ctx, ada, p, d.Ref, 0, ""); err != nil {
			t.Fatal(err)
		}
		asked = append(asked, d.Ref)
	}
	got := rules()
	if len(got.Proposals) != 1 || got.Proposals[0].Answer != "close" || got.Proposals[0].From != FromTrusted || len(got.Proposals[0].Because) != 3 || got.Proposals[0].Because[2].Ref != asked[0] || len(got.Asked[KindSolved]) != 3 {
		t.Fatalf("%+v", got)
	}
	if d, _ := ask(solved(report(true))); d.State != Asked {
		t.Error("a proposal answers already")
	}
	rule := got.Proposals[0].Rule
	rule.On = true

	// An agent does not make, change or switch one.
	if err := s.SetRule(ctx, claude, p, rule); err == nil {
		t.Error("an agent made a rule")
	}
	if err := s.NoRule(ctx, claude, p, KindSolved); err == nil {
		t.Error("an agent declined a rule")
	}
	for _, kind := range []string{"release", "delete", "rules"} {
		if err := s.SetRule(ctx, ada, p, Rule{Kind: kind, Answer: "close", On: true}); err == nil {
			t.Errorf("a rule on %s", kind)
		}
	}
	if err := s.SetRule(ctx, ada, p, rule); err != nil {
		t.Fatal(err)
	}
	if len(rules().Proposals) != 0 {
		t.Error("it is on, and proposed still")
	}

	// Answered at once, with the name of the rule. Not for strangers, whom this rule leaves out.
	mine := report(true)
	d, _ := ask(solved(mine))
	if d.State != Decided || !d.Ruled || d.Answer != "Post it and close" || d.DecidedBy != "Ada" || !strings.Contains(d.Place, "close the issue") {
		t.Fatalf("%+v", d)
	}
	if d, why := ask(solved(report(false))); d.State != Asked || why == "" {
		t.Errorf("a stranger's report is answered: %+v", d)
	}

	// Never by a rule: another kind, a release or deleting under a false name, what accepts a change, no report at all.
	with := func(change func(*Decision)) Decision {
		d := solved(report(true))
		d.Options = slices.Clone(d.Options)
		change(&d)
		return d
	}
	prop, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	for name, q := range map[string]Decision{
		"no kind":  with(func(d *Decision) { d.Kind = ""; d.Options[0].Is, d.Options[1].Is = "", "" }),
		"release":  with(func(d *Decision) { d.Question = "Shall I release 1.33?" }),
		"delete":   with(func(d *Decision) { d.Options[0].Effect = "Deletes the account." }),
		"rules":    with(func(d *Decision) { d.Question = "Change the rule?" }),
		"accepts":  with(func(d *Decision) { d.Options[0].Accepts = prop.Changes }),
		"no refs":  with(func(d *Decision) { d.Refs = nil }),
		"look off": with(func(d *Decision) { d.Kind = KindLook; d.Options[0].Is, d.Options[1].Is = "designs", "build" }),
	} {
		if d, _ := ask(q); d.State != Asked {
			t.Errorf("%s: decided by a rule", name)
		}
	}
	if _, _, err := s.AskOrRule(ctx, claude, p, with(func(d *Decision) { d.Kind = "release" })); err == nil {
		t.Error("there is a kind for releases")
	}

	// Undone: it waits again, the agent is told, and the rule leaves it alone.
	if err := s.Undo(ctx, claude, p, d.Ref); err == nil {
		t.Error("an agent took it back")
	}
	if err := s.Undo(ctx, ada, p, d.Ref); err != nil {
		t.Fatal(err)
	}
	if d := find(d.Ref); d.State != Asked || d.Undone == 0 || d.Answer != "" {
		t.Errorf("%+v", d)
	}
	q, err := s.Queue(ctx, p)
	if err != nil || !slices.ContainsFunc(q.Items, func(i Queued) bool { return i.Ref == mine && i.Why == "answer" }) {
		t.Errorf("the agent is not told: %v", err)
	}
	if err := s.Undo(ctx, ada, p, d.Ref); err == nil {
		t.Error("taken back twice")
	}
	if d, _ := ask(solved(mine)); d.State != Asked {
		t.Error("the rule decides again what was taken back")
	}
	if r := rules().Rules; r[1].Kind != KindSolved || len(r[1].Decided) != 1 || r[1].Decided[0].Undone == 0 {
		t.Errorf("what it decided is not in sight: %+v", r)
	}

	// Off: a person is asked.
	rule.On = false
	if err := s.SetRule(ctx, ada, p, rule); err != nil {
		t.Fatal(err)
	}
	if d, _ := ask(solved(report(true))); d.State != Asked {
		t.Error("it is off, and it answers")
	}
}

func TestMergingIsARule(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	again := func() {
		t.Helper()
		got, err := s.Project(ctx, ada.UserID, p.Slug)
		if err != nil {
			t.Fatal(err)
		}
		p = got
	}
	merge := func() Rule {
		t.Helper()
		all, err := s.Rules(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		return all.Rules[0]
	}
	if r := merge(); r.Kind != KindMerge || !r.On {
		t.Fatalf("the setting is not kept as it is: %+v", r)
	}
	review := func(slug, link string) string {
		t.Helper()
		in := reminders()
		in.Changes[0].Slug = slug
		got, err := s.Propose(ctx, claude, p, in)
		if err != nil {
			t.Fatal(err)
		}
		if err := s.Move(ctx, ada, p, got.Changes, Next, ""); err != nil {
			t.Fatal(err)
		}
		if err := s.Start(ctx, claude, p, got.Changes, "Claude", false); err != nil {
			t.Fatal(err)
		}
		if err := s.Report(ctx, claude, p, got.Changes[0], "Claude", Report{Stage: Review, Links: []Link{{URL: link, State: "open"}}}); err != nil {
			t.Fatal(err)
		}
		return got.Changes[0]
	}
	link := "https://github.com/a/b/pull/7"
	first := review("one", link)
	r := merge()
	if len(r.Decided) != 1 || r.Decided[0].Refs[0] != first {
		t.Fatalf("it does not say what it let agents merge: %+v", r)
	}
	if err := s.Undo(ctx, ada, p, r.Decided[0].Ref); err != nil {
		t.Fatal(err)
	}
	if c, err := s.Change(ctx, p, first); err != nil || !c.CheckCode || c.Waiting == 0 {
		t.Errorf("taken back, and it may be merged: %v", err)
	}

	// In already: the person is asked, and an agent takes it out again when they say so.
	second := review("two", "https://github.com/a/b/pull/8")
	if err := s.Report(ctx, claude, p, second, "Claude", Report{Links: []Link{{URL: "https://github.com/a/b/pull/8", State: "merged"}}, Stage: Shipped}); err != nil {
		t.Fatal(err)
	}
	did := merge().Decided[0].Ref
	if err := s.Undo(ctx, ada, p, did); err != nil {
		t.Fatal(err)
	}
	if err := s.Decide(ctx, ada, p, did, 1, ""); err != nil {
		t.Fatal(err)
	}
	q, err := s.Queue(ctx, p)
	if err != nil || !slices.ContainsFunc(q.Items, func(i Queued) bool { return i.Input && strings.HasPrefix(i.Title, "Take "+second+" out again") }) {
		t.Errorf("nobody takes it out: %+v, %v", q, err)
	}

	// Its last task is to see it live, so it is never in review with all done: the merge itself says it.
	in := reminders()
	tasks := "- [x] 1.1 Build it\n- [ ] 2.1 Merged, and the live address serves it"
	in.Changes[0].Slug, in.Changes[0].Tasks = "three", &tasks
	for i := range *in.Changes[0].Requirements {
		(*in.Changes[0].Requirements)[i].Name += " again"
	}
	got, err := s.Propose(ctx, claude, p, in)
	if err != nil {
		t.Fatal(err)
	}
	third := got.Changes[0]
	pull := Link{Kind: "pr", URL: "https://github.com/a/b/pull/9", State: "merged"}
	github := Actor{Name: "GitHub", Kind: System}
	before := len(merge().Decided)
	if err := s.SetLinks(ctx, github, p, third, []Link{pull}); err != nil {
		t.Fatal(err)
	}
	if n := len(merge().Decided); n != before {
		t.Error("nobody accepted or began it, and the rule is said to have merged it")
	}
	if err := s.Move(ctx, ada, p, got.Changes, Next, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Start(ctx, claude, p, got.Changes, "Claude", false); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.SetLinks(ctx, github, p, third, []Link{pull}); err != nil {
			t.Fatal(err)
		}
	}
	if d := merge().Decided; len(d) != before+1 || d[0].Refs[0] != third {
		t.Errorf("merged without asking, and not kept once: %+v", d)
	}

	// The rule and the setting are one.
	if err := s.SetRule(ctx, ada, p, Rule{Kind: KindMerge, Answer: "merge"}); err != nil {
		t.Fatal(err)
	}
	if again(); p.AgentsMerge || merge().On {
		t.Error("switched off, and agents merge still")
	}
}
