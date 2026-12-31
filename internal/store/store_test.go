package store

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

func opened(t *testing.T) (*Store, *Project, Actor, Actor) {
	t.Helper()
	ctx := context.Background()
	s, err := Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	u, err := s.AddOwner(ctx, "a@example.org", "Ada", "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	ada := Actor{u.ID, "Ada", Human}
	p, err := s.AddProject(ctx, ada, Project{Name: "Open To Do", Key: "ot"})
	if err != nil {
		t.Fatal(err)
	}
	return s, p, ada, Actor{u.ID, "Claude", Agent}
}

func ptr[T any](v T) *T { return &v }

const rem = "The app SHALL remind the person.\n\n#### Scenario: At the time\n- **WHEN** it is nine\n- **THEN** a notice shows"

func reminders() Proposal {
	return Proposal{
		Features: []ProposedFeature{{Slug: "reminders", FeatureEdit: FeatureEdit{Title: ptr("Reminders"), Purpose: ptr("Nothing is forgotten.")}}},
		Changes: []ProposedChange{{Slug: "first-reminders", ChangeEdit: ChangeEdit{Title: ptr("Remind people"), Summary: ptr("People are told in time."), Priority: ptr("high"),
			Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: "Remind", Text: rem}}}},
			Tests: []TestReport{{Feature: "reminders", Requirement: "Remind", Scenario: "At the time"}}}},
	}
}

func TestAnIdeaBecomesWorkAndShips(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	idea, err := s.AddInput(ctx, ada, p, "idea", "remind me of things", About{})
	if err != nil {
		t.Fatal(err)
	}
	in := reminders()
	in.Changes[0].Inputs = []string{idea}
	got, err := s.Propose(ctx, claude, p, in)
	if err != nil {
		t.Fatal(err)
	}
	ref := got.Changes[0]
	if got.Stage != Proposed {
		t.Fatalf("an agent's change went to %s", got.Stage)
	}
	if err := s.Start(ctx, claude, p, []string{ref}, "Claude", false); err == nil {
		t.Fatal("an agent started what no person accepted")
	}
	if err := s.Move(ctx, ada, p, []string{ref}, Next, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Start(ctx, claude, p, []string{ref}, "Claude", false); err != nil {
		t.Fatal(err)
	}
	if err := s.Start(ctx, claude, p, []string{ref}, "Codex", false); err == nil {
		t.Fatal("two agents are on one change")
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Stage: Shipped}); err == nil {
		t.Fatal("an agent shipped without a proof")
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Note: "done", Links: []Link{{URL: "https://github.com/a/b/pull/1", State: "merged"}},
		Tests: []TestReport{{Feature: "reminders", Requirement: "Remind", Scenario: "At the time", Ref: "a_test.go::TestRemind", State: "passing"}}, Stage: Shipped}); err != nil {
		t.Fatal(err)
	}
	f, err := s.Feature(ctx, p.ID, "reminders")
	if err != nil {
		t.Fatal(err)
	}
	if f.State != "built" || len(f.Requirements) != 1 || f.Requirements[0].Evidence != "https://github.com/a/b/pull/1" || f.Requirements[0].Scenarios[0].State != "passing" || len(f.TestList) != 1 {
		t.Fatalf("not built as said: %+v", f)
	}
	c, err := s.Change(ctx, p, ref)
	if err != nil || c.Work != nil || len(c.FullInputs) != 1 || c.FullInputs[0].State != "done" {
		t.Fatalf("%+v, %v", c, err)
	}
	if err := s.Move(ctx, ada, p, []string{ref}, Backlog, ""); err == nil {
		t.Fatal("history was undone")
	}
	for _, from := range []string{idea, ref, "reminders"} { // the whole way is seen from every end of it
		w, err := s.Trace(ctx, p, from)
		if err != nil || len(w.Inputs) != 1 || len(w.Changes) != 1 || w.Changes[0].Quality != (Quality{Scenarios: 1, Passing: 1}) || len(w.Changes[0].Checks) != 1 {
			t.Fatalf("%s: %+v %v", from, w, err)
		}
		var verbs []string
		for _, e := range w.Changes[0].Events {
			verbs = append(verbs, e.Verb+" "+e.ByKind)
		}
		if !slices.Equal(verbs, []string{"proposed agent", "accepted human", "moved agent", "started agent", "progress agent", "shipped agent"}) {
			t.Fatal(verbs)
		}
	}
}

func TestAProposalSaysEverythingWrongAtOnceAndWritesNothing(t *testing.T) {
	ctx := context.Background()
	s, p, _, claude := opened(t)
	in := reminders()
	in.Changes = append(in.Changes, ProposedChange{Slug: "x", ChangeEdit: ChangeEdit{Title: ptr("X"), Summary: ptr("Y"), Requirements: &[]FeatureDelta{
		{Feature: "nowhere", Delta: spec.Delta{Op: spec.Add, Name: "A", Text: rem}},
		{Feature: "reminders", Delta: spec.Delta{Op: spec.Modify, Name: "Gone", Text: "It works."}}}}})
	_, err := s.Propose(ctx, claude, p, in)
	bad, ok := err.(Problems)
	if !ok || len(bad) != 4 {
		t.Fatalf("%v", err)
	}
	if all, _ := s.Features(ctx, p.ID); len(all) != 0 {
		t.Fatal("something was written")
	}
}

func TestTheOrderOfThePipeline(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	in := Proposal{Features: reminders().Features}
	for _, x := range []string{"a", "b", "c"} {
		in.Changes = append(in.Changes, ProposedChange{Slug: x, ChangeEdit: ChangeEdit{Title: ptr(x), Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: x, Text: rem}}}}})
	}
	in.Changes[0].Waits = &[]string{"c"}
	got, err := s.Propose(ctx, ada, p, in)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, []string{got.Changes[2]}, "", got.Changes[0]); err != nil {
		t.Fatal(err)
	}
	all, _ := s.Changes(ctx, p, "", 0)
	var order string
	for _, c := range all {
		order += c.Slug
	}
	if order != "cab" || len(all[1].Waits) != 1 {
		t.Fatalf("%s %+v", order, all[1])
	}
	if err := s.EditChange(ctx, ada, p, got.Changes[2], ChangeEdit{Waits: &[]string{got.Changes[0]}}); err == nil {
		t.Fatal("two changes wait for each other")
	}
}

func TestStrangersWaitWhereAgentsWorkAlone(t *testing.T) {
	ctx := context.Background()
	s, p, ada, bot := opened(t)
	p.Issues, p.Trusted, p.Auto, p.AgentsAccept = IssuesAll, "@bob, cy", AutoPropose, true
	if err := s.SetProject(ctx, ada, *p); err != nil {
		t.Fatal(err)
	}
	hub := Actor{Name: "GitHub", Kind: System}
	issue := func(n, by string) Issue {
		return Issue{URL: "https://github.com/a/b/issues/" + n, Text: "wish " + n, By: by}
	}
	issues := []Issue{issue("3", "eve"), issue("2", "Bob"), {URL: "https://github.com/a/b/issues/1", Text: "old", By: "bob", Closed: true}}
	for range 2 { // each comes in once
		if err := s.TakeIssues(ctx, hub, p, issues); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.Inputs(ctx, p.ID, InputFilter{State: "new"})
	if err != nil || len(all) != 2 || !all[0].Held || all[1].Held || all[1].By != "@Bob" {
		t.Fatalf("%+v %v", all, err)
	}
	eve, bob := all[0].Ref, all[1].Ref
	now := time.Now().Add(time.Hour)
	s.Now = func() time.Time { return now }
	if refs, err := s.Tend(ctx, bot, p); err != nil || !slices.Equal(refs, []string{bob}) {
		t.Fatal(refs, err)
	}
	if refs, _ := s.Tend(ctx, bot, p); refs != nil {
		t.Fatal("the same twice", refs)
	}
	make := func(slug, input string) error {
		_, err := s.Propose(ctx, bot, p, Proposal{Features: reminders().Features, Changes: []ProposedChange{{Slug: slug, Inputs: []string{input},
			ChangeEdit: ChangeEdit{Title: &slug, Summary: &slug, Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: slug, Text: rem}}}}}}})
		return err
	}
	if err := make("eve", eve); err == nil {
		t.Fatal("an agent worked from a stranger's words")
	}
	if err := make("bob", bob); err != nil {
		t.Fatal(err)
	}
	c, err := s.Change(ctx, p, "bob")
	if err != nil || c.Stage != Backlog || len(c.Links) != 1 || c.Links[0].Kind != "issue" {
		t.Fatalf("%+v %v", c, err)
	}
	if err := s.LetIn(ctx, ada, p, eve); err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, ada, p, []string{eve}, "Only on the phone.", ""); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Hour)
	if refs, err := s.Tend(ctx, bot, p); err != nil || !slices.Equal(refs, []string{eve}) {
		t.Fatal(refs, err)
	}
	issues[0].Closed = true
	if err := s.TakeIssues(ctx, hub, p, issues); err != nil {
		t.Fatal(err)
	}
	if all, _ = s.Inputs(ctx, p.ID, InputFilter{Ref: eve}); all[0].State != "dismissed" || len(all[0].Notes) != 1 {
		t.Fatalf("%+v", all)
	}
}

func TestReadyLeavesOutWhatWaits(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	d := func(op, name string) *[]FeatureDelta {
		return &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: op, Name: name, Text: rem}}}
	}
	if _, err := s.Propose(ctx, ada, p, Proposal{Features: reminders().Features, Changes: []ProposedChange{
		{Slug: "base", ChangeEdit: ChangeEdit{Title: ptr("Base"), Requirements: d(spec.Add, "A")}},
		{Slug: "said", ChangeEdit: ChangeEdit{Title: ptr("Said"), Requirements: d(spec.Add, "B"), Waits: &[]string{"base"}}},
		{Slug: "urgent", ChangeEdit: ChangeEdit{Title: ptr("Urgent"), Priority: ptr("urgent"), Requirements: d(spec.Add, "C")}}}}); err != nil {
		t.Fatal(err)
	}
	// One that changes a requirement nobody built yet, as an import can bring in.
	err := s.write(ctx, ada, p, func(x *tx) error {
		c, err := x.addChange("follows", "Follows", Backlog, "")
		if err == nil {
			err = x.exec("INSERT INTO deltas (change_id, feature_id, pos, op, name, text) SELECT ?, id, 0, 'modify', 'A', 'x' FROM features", c.id)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	names := func() (out string) {
		ready, blocked, err := s.Ready(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range ready {
			out += r.Slug + " "
		}
		for _, b := range blocked {
			out += "-" + b.Name + " "
		}
		return out
	}
	if got := names(); got != "urgent base -Said -Follows " {
		t.Fatal(got)
	}
	if err := s.Move(ctx, ada, p, []string{"base"}, Shipped, ""); err != nil {
		t.Fatal(err)
	}
	if got := names(); got != "urgent said follows " {
		t.Fatal(got)
	}
}

func TestRestoreAndRename(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	if _, err := s.Propose(ctx, ada, p, Proposal{Features: []ProposedFeature{{Slug: "r", FeatureEdit: FeatureEdit{Title: ptr("R"), Purpose: ptr("P")}, Built: []spec.Requirement{{Name: "One", Text: rem}}}}}); err != nil {
		t.Fatal(err)
	}
	if err := s.ReportTests(ctx, ada, p, []TestReport{{Feature: "r", Requirement: "One", State: "passing", Ref: "x"}}); err != nil {
		t.Fatal(err)
	}
	got, err := s.Propose(ctx, ada, p, Proposal{Changes: []ProposedChange{{Slug: "ren", ChangeEdit: ChangeEdit{Title: ptr("Ren"), Requirements: &[]FeatureDelta{
		{Feature: "r", Delta: spec.Delta{Op: spec.Rename, Name: "One", NewName: "Two"}}, {Feature: "r", Delta: spec.Delta{Op: spec.Modify, Name: "One", Text: rem + "\n- **AND** more"}}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, got.Changes, Shipped, ""); err != nil {
		t.Fatal(err)
	}
	f, _ := s.Feature(ctx, p.ID, "r")
	if len(f.Requirements) != 1 || f.Requirements[0].Name != "Two" || !strings.Contains(f.Requirements[0].Text, "more") || f.TestList[0].Requirement != "Two" {
		t.Fatalf("%+v", f)
	}
	revs, _ := s.Revisions(ctx, p.ID, "r")
	if err := s.Restore(ctx, ada, p, "r", revs[0].Rev); err != nil {
		t.Fatal(err)
	}
	if f, _ = s.Feature(ctx, p.ID, "r"); f.Requirements[0].Name != "One" {
		t.Fatalf("%+v", f)
	}
}

func TestImportFollowsTheRepository(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	files := map[string]string{
		"openspec/specs/reminders/spec.md":                                "# reminders Specification\n\n## Purpose\nNothing is forgotten.\n\n## Requirements\n### Requirement: Remind\n" + rem + "\n",
		"openspec/changes/later/proposal.md":                              "# Proposal\n\n## Why\nPeople snooze.\n",
		"openspec/changes/later/tasks.md":                                 "- [x] 1.1 One\n- [ ] 1.2 Two\n",
		"openspec/changes/later/specs/reminders/spec.md":                  "## ADDED Requirements\n### Requirement: Snooze\n" + rem + "\n",
		"openspec/changes/archive/2026-01-02-old/proposal.md":             "## Why\nx",
		"openspec/changes/archive/2026-01-02-old/specs/reminders/spec.md": "## ADDED Requirements\n### Requirement: Remind\n" + rem + "\n",
		"docs/guide.md": "---\ntitle: Guide\nsection: Guides\nspecs: [reminders]\n---\n# Guide\n\nHello",
	}
	got, err := s.Import(ctx, ada, p, files)
	if err != nil || got.Features != 1 || got.Changes != 1 || got.Shipped != 1 || got.Docs != 1 {
		t.Fatalf("%+v %v", got, err)
	}
	c, err := s.Change(ctx, p, "later")
	if err != nil || c.Stage != Building || c.Done != 1 {
		t.Fatalf("%+v %v", c, err)
	}
	f, _ := s.Feature(ctx, p.ID, "reminders")
	if f.State != "changing" || f.Requirements[0].Evidence != "OT-1" || len(f.Docs) != 1 {
		t.Fatalf("%+v", f)
	}
	if again, err := s.Import(ctx, ada, p, files); err != nil || again.Features+again.Shipped+again.Changes+again.Docs != 0 {
		t.Fatalf("an import of the same did something: %+v %v", again, err)
	}
	// What was altered here stays when the repository is read again, and where both went on, what is done there is done here.
	mine := "- [x] 1.1 One\n- [ ] 1.2 @person Two, in plain words\n- [ ] 1.3 Three"
	if err := s.EditChange(ctx, ada, p, "later", ChangeEdit{Tasks: &mine, Why: ptr("Ours.")}); err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, []string{"later"}, Next, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Import(ctx, ada, p, files); err != nil {
		t.Fatal(err)
	}
	if c, _ = s.Change(ctx, p, "later"); c.TaskList != mine || c.Why != "Ours." || c.Stage != Next {
		t.Fatalf("the repository wrote over it: %+v", c)
	}
	files["openspec/changes/later/tasks.md"] = "- [x] 1.1 One\n- [x] 1.2 Two\n"
	files["openspec/changes/later/design.md"] = "New."
	if _, err := s.Import(ctx, ada, p, files); err != nil {
		t.Fatal(err)
	}
	if c, _ = s.Change(ctx, p, "later"); c.TaskList != strings.Replace(mine, "[ ] 1.2", "[x] 1.2", 1) || c.Why != "Ours." || c.Design != "New." || len(c.Requirements) != 1 {
		t.Fatalf("%+v", c)
	}
	// It is archived: the spec has it, and the change is shipped without being applied twice.
	for name := range files {
		if strings.Contains(name, "/later/") {
			delete(files, name)
		}
	}
	files["openspec/changes/archive/2026-02-02-later/proposal.md"] = "## Why\nPeople snooze."
	files["openspec/specs/reminders/spec.md"] += "\n### Requirement: Snooze\n" + rem + "\n"
	if _, err := s.Import(ctx, ada, p, files); err != nil {
		t.Fatal(err)
	}
	if c, _ = s.Change(ctx, p, "later"); c.Stage != Shipped {
		t.Fatalf("%+v", c)
	}
	if f, _ = s.Feature(ctx, p.ID, "reminders"); len(f.Requirements) != 2 || f.Requirements[1].Evidence != c.Ref {
		t.Fatalf("%+v", f)
	}
}

func TestWhatShippedHereSurvivesARepositoryThatDoesNotKnowIt(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	one := "## Purpose\nX.\n\n## Requirements\n### Requirement: One\n" + rem + "\n"
	files := map[string]string{"openspec/specs/r/spec.md": one}
	if _, err := s.Import(ctx, ada, p, files); err != nil {
		t.Fatal(err)
	}
	got, err := s.Propose(ctx, ada, p, Proposal{Changes: []ProposedChange{{Slug: "two", ChangeEdit: ChangeEdit{Title: ptr("Two"), Requirements: &[]FeatureDelta{
		{Feature: "r", Delta: spec.Delta{Op: spec.Add, Name: "Two", Text: rem}}, {Feature: "r", Delta: spec.Delta{Op: spec.Modify, Name: "One", Text: rem + " ours"}}}}}}})
	if err == nil {
		err = s.Move(ctx, ada, p, got.Changes, Shipped, "")
	}
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Import(ctx, ada, p, files); err != nil {
		t.Fatal(err)
	}
	if f, _ := s.Feature(ctx, p.ID, "r"); len(f.Requirements) != 2 || !strings.HasSuffix(f.Requirements[0].Text, "ours") {
		t.Fatalf("%+v", f.Requirements)
	}
	files["openspec/changes/archive/2026-01-01-two/proposal.md"] = "## Why\nx"
	if _, err := s.Import(ctx, ada, p, files); err != nil {
		t.Fatal(err)
	}
	if f, _ := s.Feature(ctx, p.ID, "r"); len(f.Requirements) != 1 || strings.HasSuffix(f.Requirements[0].Text, "ours") {
		t.Fatalf("the repository knows the change and does not win: %+v", f.Requirements)
	}
}

func TestCheckFindsAndForgets(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	long := func(end string) string {
		return "The app SHALL send a push notification to every phone the person signed in with when the reminder of a task comes due " + end + rem[len("The app SHALL remind the person."):]
	}
	_, err := s.Propose(ctx, ada, p, Proposal{Features: []ProposedFeature{
		{Slug: "a", FeatureEdit: FeatureEdit{Purpose: ptr("A")}, Built: []spec.Requirement{{Name: "Push a due reminder", Text: long("today")}, {Name: "Other", Text: rem}}},
		{Slug: "b", FeatureEdit: FeatureEdit{Purpose: ptr("B")}, Built: []spec.Requirement{{Name: "Push the due reminder", Text: long("now")}, {Name: "Colours", Text: strings.Replace(rem, "remind the person", "paint labels in twelve colours chosen by hand", 1)}}}},
		Changes: []ProposedChange{
			{Slug: "x", ChangeEdit: ChangeEdit{Title: ptr("X"), Summary: ptr("Y"), Requirements: &[]FeatureDelta{{Feature: "a", Delta: spec.Delta{Op: spec.Modify, Name: "Other", Text: rem}}}}},
			{Slug: "y", ChangeEdit: ChangeEdit{Title: ptr("Y"), Requirements: &[]FeatureDelta{{Feature: "a", Delta: spec.Delta{Op: spec.Remove, Name: "Other"}}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Check(ctx, p); err != nil {
		t.Fatal(err)
	}
	all, _ := s.Findings(ctx, p.ID, "open")
	var kinds []string
	for _, f := range all {
		kinds = append(kinds, f.Kind)
	}
	if !slices.Equal(kinds, []string{"inconsistency", "duplicate"}) {
		t.Fatalf("%+v", all)
	}
	if o, r, _ := s.Check(ctx, p); o+r != 0 {
		t.Fatal("a second look found something else")
	}
	if err := s.Move(ctx, ada, p, []string{"y"}, Dropped, ""); err != nil {
		t.Fatal(err)
	}
	if _, r, _ := s.Check(ctx, p); r != 1 {
		t.Fatal("the clash is over and still there")
	}
}

// TestRealRepositories reads the checkouts FACTORY_REPOS names, separated by colons, and says how it went.
func TestRealRepositories(t *testing.T) {
	for _, dir := range filepath.SplitList(os.Getenv("FACTORY_REPOS")) {
		t.Run(filepath.Base(dir), func(t *testing.T) {
			ctx := context.Background()
			s, p, ada, _ := opened(t)
			files := map[string]string{}
			for _, top := range []string{"openspec", "docs"} {
				_ = filepath.WalkDir(filepath.Join(dir, top), func(name string, d fs.DirEntry, err error) error {
					rel, _ := filepath.Rel(dir, name)
					if err == nil && !d.IsDir() && ImportName(rel) != "" {
						raw, _ := os.ReadFile(name)
						files[rel] = string(raw)
					}
					return err
				})
			}
			took := func(what string, from time.Time) { t.Logf("%s: %s", what, time.Since(from).Round(time.Millisecond)) }
			at := time.Now()
			got, err := s.Import(ctx, ada, p, files)
			if err != nil {
				t.Fatal(err)
			}
			took("import of "+got.String(), at)
			at = time.Now()
			again, err := s.Import(ctx, ada, p, files)
			took("again "+again.String(), at)
			if err != nil {
				t.Fatal(err)
			}
			at = time.Now()
			if _, _, err := s.Check(ctx, p); err != nil {
				t.Fatal(err)
			}
			took("check", at)
			at = time.Now()
			all, _ := s.Findings(ctx, p.ID, "open")
			n := map[string]int{}
			for _, f := range all {
				if n[f.Kind+f.Severity]++; n[f.Kind+f.Severity] < 9 {
					t.Log(f.Ref, f.Kind, f.Severity, f.Title, f.Refs)
				}
			}
			t.Log(n)
			took("findings", at)
			at = time.Now()
			fs, _ := s.Features(ctx, p.ID)
			took("features", at)
			at = time.Now()
			cs, _ := s.Changes(ctx, p, "", 0)
			took("changes", at)
			at = time.Now()
			hits, err := s.Search(ctx, p.ID, "calendar reminder", false, 10)
			took("search", at)
			t.Log(len(fs), len(cs), len(hits), err)
		})
	}
}

func TestFeaturesAreArrangedWholeOrNotAtAll(t *testing.T) {
	ctx := context.Background()
	s, p, _, claude := opened(t)
	if _, err := s.Propose(ctx, claude, p, reminders()); err != nil {
		t.Fatal(err)
	}
	_, err := s.Arrange(ctx, claude, p, map[string][]string{"Tasks": {"reminders", "nothing"}, "Notes": {"no-such"}})
	if bad, ok := err.(Problems); !ok || len(bad) != 2 {
		t.Fatalf("not both said: %v", err)
	}
	if all, _ := s.Features(ctx, p.ID); all[0].Area != "" {
		t.Error("half of it was kept")
	}
	if n, err := s.Arrange(ctx, claude, p, map[string][]string{" Tasks ": {"reminders"}}); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if all, _ := s.Features(ctx, p.ID); all[0].Area != "Tasks" {
		t.Errorf("area %q", all[0].Area)
	}
}

func TestWhatNobodyIsOnIsLeft(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	if _, err := s.Propose(ctx, claude, p, reminders()); err != nil {
		t.Fatal(err)
	}
	left := func() bool { all, _ := s.Changes(ctx, p, "", 0); return all[0].Left }
	if err := s.Move(ctx, ada, p, []string{"OT-1"}, Building, ""); err != nil {
		t.Fatal(err)
	}
	if !left() {
		t.Error("nobody is on it, and it does not say so")
	}
	if err := s.Start(ctx, claude, p, []string{"OT-1"}, "Claude", false); err != nil {
		t.Fatal(err)
	}
	if left() {
		t.Error("Claude is on it")
	}
}

func TestADecisionDoesWhatItSays(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	idea, _ := s.AddInput(ctx, ada, p, "idea", "remind me of things", About{})
	got, err := s.Propose(ctx, claude, p, reminders())
	if err != nil {
		t.Fatal(err)
	}
	ref := got.Changes[0]
	if _, err := s.Ask(ctx, claude, p, Decision{Question: "Which?", Options: []Option{{Label: "A"}}, Refs: []string{"nothing"}}); err == nil || strings.Count(err.Error(), "\n- ") < 5 {
		t.Fatalf("a bad question got: %v", err)
	}
	q, err := s.Ask(ctx, claude, p, Decision{Question: "Shall we remind people?", Context: "Two people forget things.", Reason: "It is cheap.", Refs: []string{idea, ref},
		Options: []Option{{Label: "Yes", Effect: "It is built next.", Accepts: []string{ref}}, {Label: "No", Effect: "It is given up.", Drops: []string{ref}}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Decide(ctx, ada, p, q, 0, ""); err != nil {
		t.Fatal(err)
	}
	c, _ := s.Change(ctx, p, ref)
	if c.Stage != Next || len(c.Decisions) != 1 || c.Decisions[0].Answer != "Yes" || c.Decisions[0].DecidedBy != "Ada" {
		t.Fatalf("%s %+v", c.Stage, c.Decisions)
	}
	if said, _ := s.Inputs(ctx, p.ID, InputFilter{Ref: idea}); len(said[0].Notes) != 1 {
		t.Fatal("the answer is not under the idea")
	}
	if err := s.Decide(ctx, ada, p, q, 1, ""); err == nil {
		t.Fatal("decided twice")
	}
}

func TestWhatWasChosenElsewhereIsConfirmedHere(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	d, err := s.Record(ctx, claude, p, Decision{Question: "Reminders?", Answer: "Yes, go", DecidedBy: "Ada", Place: "chat", Accepts: []string{ref}})
	if err != nil {
		t.Fatal(err)
	}
	stage := func() string { c, _ := s.Change(ctx, p, ref); return c.Stage }
	if d.State != Heard || stage() != Proposed {
		t.Fatalf("an agent's word alone accepted it: %s, %s", d.State, stage())
	}
	if err := s.Decide(ctx, ada, p, d.Ref, -1, ""); err != nil || stage() != Next {
		t.Fatalf("%v %s", err, stage())
	}
	if d, err = s.Record(ctx, claude, p, Decision{Question: "Colour?", Answer: "Green", DecidedBy: "Ada", Place: "chat", Refs: []string{"reminders"}}); err != nil || d.State != Decided {
		t.Fatalf("a choice that accepts nothing waits: %s %v", d.State, err)
	}
	if all, _ := s.Decisions(ctx, p, Decided, "reminders"); len(all) != 1 {
		t.Fatalf("%d about the feature", len(all))
	}
}

func TestOnePartOfARequirementChangesAndTheRestStays(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	whole, err := s.EditRequirement(ctx, claude, p, ref, "", "Remind", []Replacement{{"it is nine", "it is ten"}})
	if err != nil || whole != strings.Replace(rem, "nine", "ten", 1) {
		t.Fatalf("%q %v", whole, err)
	}
	if _, err := s.EditRequirement(ctx, claude, p, ref, "", "Remind", []Replacement{{"it is nine", "x"}}); err == nil {
		t.Fatal("replaced what is not there")
	}
	if err := s.Move(ctx, ada, p, []string{ref}, Shipped, ""); err != nil {
		t.Fatal(err)
	}
	next := reminders()
	next.Features, next.Changes[0].Slug, next.Changes[0].Tests = nil, "more", nil
	(*next.Changes[0].Requirements)[0].Name = "Snooze"
	got, err = s.Propose(ctx, claude, p, next)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.EditRequirement(ctx, claude, p, got.Changes[0], "", "Remind", []Replacement{{"it is ten", "it is eleven"}}); err != nil {
		t.Fatal(err)
	}
	c, _ := s.Change(ctx, p, got.Changes[0])
	if len(c.Requirements) != 2 || !slices.ContainsFunc(c.Requirements, func(d FeatureDelta) bool { return d.Op == spec.Modify && strings.Contains(d.Text, "eleven") }) {
		t.Fatalf("%+v", c.Requirements)
	}
}

func TestWhatIsOutIsTried(t *testing.T) {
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
	if all, _ := s.Changes(ctx, p, "trial", 0); len(all) != 1 || all[0].Trial != "on an iPhone" {
		t.Fatalf("%+v", all)
	}
	back, err := s.Tried(ctx, ada, p, ref, false, "no sound")
	if err != nil {
		t.Fatal(err)
	}
	if said, _ := s.Inputs(ctx, p.ID, InputFilter{Ref: back}); said[0].Kind != "feedback" || said[0].Feature != "reminders" {
		t.Fatalf("%+v", said)
	}
	if n, _ := s.Counts(ctx, p.ID); n.Trials != 0 {
		t.Fatal("still to try")
	}
	if c, _ := s.Change(ctx, p, ref); c.Tried == nil || c.Tried.Works || c.Tried.By != ada.Name {
		t.Fatalf("%+v", c.Tried)
	}
	// It is fixed, and somebody says so with one press, though nobody asked: it is kept, and is no feedback.
	before, _ := s.Inputs(ctx, p.ID, InputFilter{})
	if _, err := s.Tried(ctx, ada, p, ref, true, ""); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, ref); c.Tried == nil || !c.Tried.Works || c.Tried.At == 0 {
		t.Fatalf("%+v", c.Tried)
	}
	if after, _ := s.Inputs(ctx, p.ID, InputFilter{}); len(after) != len(before) {
		t.Fatal("a yes became feedback")
	}
}

func TestAPersonAnswersTheirTask(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	ref := got.Changes[0]
	if err := s.Move(ctx, ada, p, []string{ref}, Building, ""); err != nil {
		t.Fatal(err)
	}
	const mine, other = "- [ ] 1.1 @person Try it on an iPhone. Expect: it rings.", "- [ ] 1.2 @person Try it on a watch. Expect: it buzzes."
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: ptr(mine + "\n- [ ] 1.2 Device run on TestFlight."), Stage: Review}); err == nil || !strings.Contains(err.Error(), "no steps") || !strings.Contains(err.Error(), "whose it is") {
		t.Fatal("asks a person what they cannot act on: ", err)
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: ptr(mine + "\n  1. Wait.\n" + other + "\n  1. Wait.\n- [ ] 1.3 Write the docs."), Stage: Review}); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, ref); len(c.Asks) != 2 || c.Asks[0].Expect != "it rings." || len(c.Unclear) != 0 {
		t.Fatalf("%+v", c.Asks)
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: mine}); err == nil {
		t.Fatal("took a no without what is wrong")
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: mine, Text: "it is\nsilent"}); err != nil {
		t.Fatal(err)
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: other, Cant: true, Text: "no watch"}); err != nil {
		t.Fatal(err)
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: other, Works: true}); err == nil {
		t.Fatal("answered twice")
	}
	c, _ := s.Change(ctx, p, ref)
	if want := "- [ ] 1.1 @agent Try it on an iPhone. Expect: it rings.\n  1. Wait.\n  - Found wrong by Ada: it is silent\n- [ ] 1.2 @agent Try it on a watch. Expect: it buzzes.\n  1. Wait.\n  - Ada cannot try this (no watch). Check it another way, or leave it out and say so in the note.\n- [ ] 1.3 Write the docs."; c.TaskList != want || len(c.Asks) != 0 {
		t.Fatalf("%s\n%+v", c.TaskList, c.Asks)
	}
	if said, _ := s.Inputs(ctx, p.ID, InputFilter{State: "new"}); len(said) != 1 {
		t.Fatalf("%+v", said)
	}
	// Merged already: the last answer closes it.
	last := "- [x] 1.1 Build it.\n" + mine + "\n  1. Wait."
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: &last, Links: []Link{{Kind: "pr", URL: "https://github.com/a/b/pull/1", State: "merged"}}}); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, ref); c.Stage != Review {
		t.Fatal("moved with something still to try: ", c.Stage)
	}
	if err := s.Answer(ctx, ada, p, ref, Answer{Line: mine, Works: true}); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, ref); c.Stage != Shipped {
		t.Fatal("nothing left, and still ", c.Stage)
	}
}

func TestAContributorsPullRequestIsSeenBeforeItIsMerged(t *testing.T) {
	ctx := context.Background()
	s, p, _, claude := opened(t)
	p.AgentsAccept = true
	known, _ := s.Sources(ctx, p)
	pull := Issue{URL: "https://github.com/a/b/pull/7", Text: "Snooze", By: "bob", Pull: true, Files: map[string]string{
		"openspec/changes/add-snooze/proposal.md":             "# Change: snooze reminders\n\n## Why\n\nPeople are busy.",
		"openspec/changes/add-snooze/specs/reminders/spec.md": "## ADDED Requirements\n\n### Requirement: Snooze\n" + rem,
	}}
	if err := s.TakePulls(ctx, Actor{Name: "GitHub", Kind: System}, p, []Issue{pull}, known); err != nil {
		t.Fatal(err)
	}
	c, err := s.Change(ctx, p, "add-snooze")
	if err != nil || c.Stage != Proposed || c.By != "@bob" || len(c.Links) != 1 || c.Links[0].Kind != "pr" || len(c.Requirements) != 1 {
		t.Fatalf("%+v %v", c, err)
	}
	if err := s.Move(ctx, claude, p, []string{c.Ref}, Next, ""); err == nil {
		t.Fatal("an agent accepted what a stranger wrote")
	}
}

func TestPicturesAreWhatTheySay(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	got, _ := s.Propose(ctx, claude, p, reminders())
	if _, err := s.AddImage(ctx, ada, p, Image{Ref: got.Changes[0]}, []byte("<svg onload=x>")); err == nil {
		t.Fatal("took an SVG")
	}
	id, err := s.AddImage(ctx, ada, p, Image{Ref: "first-reminders", Kind: "before"}, []byte("\x89PNG\r\n\x1a\n"))
	if err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, got.Changes[0]); len(c.Images) != 1 || c.Images[0].ID != id {
		t.Fatalf("%+v", c.Images)
	}
	if kind, _, err := s.ImageBody(ctx, p.ID+1, id); err == nil {
		t.Fatal("another project sees it: " + kind)
	}
}

func TestAnAgentSaysInPlainWordsWhatPeopleGet(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	in := reminders()
	in.Changes[0].Summary = nil
	if _, err := s.Propose(ctx, claude, p, in); err == nil || !strings.Contains(err.Error(), "summary") {
		t.Fatal(err)
	}
	if _, err := s.Propose(ctx, ada, p, in); err != nil {
		t.Fatal("a person has to as well: ", err)
	}
	long := strings.Repeat("x", 281)
	fix := func(text string) error {
		_, err := s.Propose(ctx, claude, p, Proposal{Changes: []ProposedChange{{Ref: "first-reminders", ChangeEdit: ChangeEdit{Summary: &text}}}})
		return err
	}
	if err := fix(long); err == nil {
		t.Fatal("too long")
	}
	if err := fix("People are told in time."); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, "first-reminders"); c.Summary != "People are told in time." || c.Title != "Remind people" {
		t.Fatalf("%+v", c.Change)
	}
}

// A person's word goes all the way: pressed on feedback, it is first in line, its change is accepted, and beginning it answers.
func TestHandOver(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	said, err := s.AddInput(ctx, ada, p, "feedback", "The badge shows the wrong number", About{})
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.AddInput(ctx, ada, p, "idea", "A dark mode", About{})
	if err != nil {
		t.Fatal(err)
	}
	why := func() (out []string) {
		q, err := s.Queue(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		for _, i := range q.Items {
			out = append(out, i.Ref+" "+i.Why)
		}
		return
	}
	if got := why(); len(got) != 0 {
		t.Fatalf("nothing was handed over, yet %v", got)
	}
	if err := s.Discuss(ctx, ada, p, []string{said}, "", "go"); err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, ada, p, []string{other}, "just for me", "note"); err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, claude, p, []string{said}, "", "go"); err == nil {
		t.Error("an agent said yes")
	}
	if got := why(); !slices.Equal(got, []string{said + " answer"}) {
		t.Fatalf("queue %v", got)
	}
	if err := s.Checked(ctx, claude, p); err != nil {
		t.Fatal(err)
	}
	in := Proposal{Features: reminders().Features, Changes: []ProposedChange{{Slug: "badge", Inputs: []string{said}, ChangeEdit: ChangeEdit{Title: ptr("Right badge"), Summary: ptr("The badge is right."), Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: "Badge", Text: rem}}}}}}}
	got, err := s.Propose(ctx, claude, p, in)
	if err != nil {
		t.Fatal(err)
	}
	ref := got.Changes[0]
	if !slices.Equal(got.Accepted, []string{ref}) {
		t.Fatalf("accepted %v", got.Accepted)
	}
	if now := why(); !slices.Equal(now, []string{ref + " build"}) {
		t.Fatalf("queue %v", now)
	}
	// A proposal of an agent alone waits for a person; words of a person accept it, those of an agent do not.
	got, err = s.Propose(ctx, claude, p, Proposal{Changes: []ProposedChange{{Slug: "dark", Inputs: []string{other}, ChangeEdit: ChangeEdit{Title: ptr("Dark"), Summary: ptr("It can be dark."), Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: "Dark", Text: rem}}}}}}})
	if err != nil || len(got.Accepted) > 0 {
		t.Fatal(err, got.Accepted)
	}
	dark := got.Changes[0]
	if err := s.Discuss(ctx, claude, p, []string{dark}, "Shall I?", ""); err != nil {
		t.Fatal(err)
	}
	last := func() Note {
		c, err := s.Change(ctx, p, dark)
		if err != nil {
			t.Fatal(err)
		}
		return c.Talk[len(c.Talk)-1]
	}
	if err := s.AcceptFor(ctx, claude, p, []string{dark}, last().ID); err == nil {
		t.Error("an agent's own words accepted a change")
	}
	// Handed over and taken back, it is where it was.
	if err := s.Discuss(ctx, ada, p, []string{dark}, "", "go"); err != nil {
		t.Fatal(err)
	}
	if now := why(); !slices.Equal(now, []string{dark + " answer", ref + " build"}) {
		t.Fatalf("queue %v", now)
	}
	if err := s.Unsay(ctx, ada, p, last().ID); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Change(ctx, p, dark); c.Stage != Proposed {
		t.Errorf("taken back it is %s", c.Stage)
	}
	if err := s.Discuss(ctx, ada, p, []string{dark}, "Yes, build it", ""); err != nil {
		t.Fatal(err)
	}
	if err := s.AcceptFor(ctx, claude, p, []string{dark}, last().ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, ada, p, []string{dark}, "Black, not grey", "go"); err != nil {
		t.Fatal(err)
	}
	if err := s.Start(ctx, claude, p, []string{dark}, "Claude", false); err != nil {
		t.Fatal(err)
	}
	if n := last(); n.Waits || n.ReadBy != "Claude" {
		t.Errorf("begun, and %+v", n)
	}
}

func TestAgentsMergeOnlyWhereAPersonLetsThem(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	got, err := s.Propose(ctx, ada, p, Proposal{Features: reminders().Features, Changes: []ProposedChange{{Slug: "badge", ChangeEdit: ChangeEdit{Title: ptr("Right badge"), Summary: ptr("The badge is right."), Tasks: ptr("- [ ] 1.1 Build it"), Requirements: &[]FeatureDelta{{Feature: "reminders", Delta: spec.Delta{Op: spec.Add, Name: "Badge", Text: rem}}}}}}})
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
	open := []Link{{Kind: "pr", URL: "https://github.com/a/b/pull/1", State: "open"}}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Links: open, Stage: Review}); err != nil {
		t.Fatal(err)
	}
	merges := func() bool {
		q, err := s.Queue(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		return slices.ContainsFunc(q.Items, func(i Queued) bool { return i.Ref == ref && i.Why == "merge" })
	}
	now := s.Now()
	s.Now = func() time.Time { return now.Add(2 * QuietAfter) } // whoever built it is gone
	p.AgentsMerge = true
	if err := s.SetProject(ctx, ada, *p); err != nil {
		t.Fatal(err)
	}
	if p, err = s.Project(ctx, ada.UserID, p.Slug); err != nil || !p.AgentsMerge {
		t.Fatal("the setting was not kept", err)
	}
	if merges() {
		t.Error("it is to be merged with a task open")
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Tasks: ptr("- [x] 1.1 Build it")}); err != nil {
		t.Fatal(err)
	}
	s.Now = func() time.Time { return now.Add(4 * QuietAfter) }
	if !merges() {
		t.Error("it is built, and nobody is told to merge it")
	}
	// A person wants to look at the code first: only they can agree.
	if err := s.EditChange(ctx, claude, p, ref, ChangeEdit{CheckCode: ptr(true)}); err != nil {
		t.Fatal(err)
	}
	if merges() {
		t.Error("it is to be merged before the person agreed")
	}
	if err := s.EditChange(ctx, claude, p, ref, ChangeEdit{CheckCode: ptr(false)}); err == nil {
		t.Error("an agent agreed for the person")
	}
	if err := s.EditChange(ctx, ada, p, ref, ChangeEdit{CheckCode: ptr(false)}); err != nil {
		t.Fatal(err)
	}
	if !merges() {
		t.Error("the person agreed, and nobody is told to merge it")
	}
	p.AgentsMerge = false
	if merges() {
		t.Error("agents are told to merge where a person does")
	}
}

func TestWhatAnIdeaBelongsTo(t *testing.T) {
	s, p, ada, bot := opened(t)
	ctx := context.Background()
	first, err := s.AddInput(ctx, ada, p, "feedback", "drop pictures", About{})
	if err != nil {
		t.Fatal(err)
	}
	png := []byte("\x89PNG\r\n\x1a\n")
	pic, err := s.AddImage(ctx, ada, p, Image{}, png)
	if err != nil {
		t.Fatal(err)
	}
	other, _ := s.AddImage(ctx, ada, p, Image{}, png)
	ref, err := s.AddInput(ctx, ada, p, "idea", fmt.Sprintf("A page\n\n![today](image:%d)", pic),
		About{Tags: []string{" editor ", "Editor", "two  words"}, Refs: []string{first, first}, Links: []string{"https://example.com/a"}})
	if err != nil {
		t.Fatal(err)
	}
	one := func() Input {
		t.Helper()
		all, err := s.Inputs(ctx, p.ID, InputFilter{Ref: ref})
		if err != nil || len(all) != 1 {
			t.Fatal(all, err)
		}
		return all[0]
	}
	i := one()
	if !slices.Equal(i.Tags, []string{"editor", "two words"}) || !slices.Equal(i.Refs, []string{first}) || !slices.Equal(i.Images, []int64{pic}) || len(i.Links) != 1 {
		t.Fatalf("%+v", i)
	}
	if loose, _ := s.Images(ctx, p.ID, ""); len(loose) != 1 || loose[0].ID != other {
		t.Fatal("a picture the text does not show is not its own", loose)
	}
	err = s.SetAbout(ctx, ada, p, ref, About{Feature: "nope", Refs: []string{"OT-999"}, Links: []string{"javascript:alert(1)"}, Tags: []string{strings.Repeat("x", 31)}})
	var bad Problems
	if !errors.As(err, &bad) || len(bad) != 4 {
		t.Fatal("not everything that is wrong was said", err)
	}
	if err := s.SetAbout(ctx, ada, p, ref, About{Tags: []string{"later"}, Refs: []string{ref}}); err != nil {
		t.Fatal(err)
	}
	if i = one(); !slices.Equal(i.Tags, []string{"later"}) || len(i.Refs)+len(i.Links) != 0 {
		t.Fatalf("%+v", i)
	}
	now := s.Now()
	s.Now = func() time.Time { return now.Add(31 * 24 * time.Hour) }
	if _, err := s.AddImage(ctx, ada, p, Image{}, png); err != nil {
		t.Fatal(err)
	}
	if loose, _ := s.Images(ctx, p.ID, ""); len(loose) != 1 || loose[0].ID == other {
		t.Fatal("a picture that was never used stays", loose)
	}
	if len(one().Images) != 1 {
		t.Fatal("a picture of an idea went with them")
	}
	if _, err := s.AddImage(ctx, bot, p, Image{}, png); err == nil {
		t.Fatal("an agent has to say what a picture is of")
	}
}

func TestWordsAreCorrectedWithAYes(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	p.AgentsAccept = true
	if err := s.SetProject(ctx, ada, *p); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Propose(ctx, claude, p, Proposal{Features: []ProposedFeature{{Slug: "badge", FeatureEdit: FeatureEdit{Purpose: ptr("A badge")}, Built: []spec.Requirement{{Name: "Count", Text: rem}}}}}); err != nil {
		t.Fatal(err)
	}
	better := strings.Replace(rem, "SHALL", "MUST", 1)
	if better == rem {
		t.Fatal("the texts have to differ")
	}
	propose := func(slug string, e ChangeEdit, inputs ...string) (string, error) {
		e.Title, e.Summary, e.WordsOnly = ptr(slug), ptr("It reads right."), ptr(true)
		got, err := s.Propose(ctx, claude, p, Proposal{Changes: []ProposedChange{{Slug: slug, ChangeEdit: e, Inputs: inputs}}})
		if err != nil {
			return "", err
		}
		if len(got.Accepted) > 0 {
			t.Errorf("%s was accepted unread", slug)
		}
		return got.Changes[0], nil
	}
	modify := func(text string) *[]FeatureDelta {
		return &[]FeatureDelta{{Feature: "badge", Delta: spec.Delta{Op: spec.Modify, Name: "Count", Text: text}}}
	}
	// More than words is an ordinary change.
	if _, err := propose("tasks", ChangeEdit{Requirements: modify(better), Tasks: ptr("- [ ] 1.1 Build")}); err == nil {
		t.Error("it has tasks")
	}
	if _, err := propose("adds", ChangeEdit{Requirements: &[]FeatureDelta{{Feature: "badge", Delta: spec.Delta{Op: spec.Add, Name: "New", Text: rem}}}}); err == nil {
		t.Error("it adds a requirement")
	}
	// A yes to the feedback it came from is none to the words, which nobody has read yet.
	said, err := s.AddInput(ctx, ada, p, "feedback", "The text is wrong", About{})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, ada, p, []string{said}, "", "go"); err != nil {
		t.Fatal(err)
	}
	ref, err := propose("words", ChangeEdit{Requirements: modify(better)}, said)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.EditChange(ctx, claude, p, ref, ChangeEdit{Tasks: ptr("- [ ] 1.1 Build")}); err == nil {
		t.Error("it took a task later")
	}
	// No agent gets past the person, though the project lets agents accept.
	for _, stage := range []string{Next, Backlog, Shipped} {
		if err := s.Move(ctx, claude, p, []string{ref}, stage, ""); err == nil {
			t.Errorf("an agent moved it to %s", stage)
		}
	}
	if err := s.Start(ctx, claude, p, []string{ref}, "Claude", false); err == nil {
		t.Error("an agent began it")
	}
	if err := s.Report(ctx, claude, p, ref, "Claude", Report{Links: []Link{{Kind: "commit", URL: "https://github.com/a/b/commit/1"}}, Stage: Shipped}); err == nil {
		t.Error("an agent shipped it")
	}
	f, err := s.Feature(ctx, p.ID, "badge")
	if err != nil || f.Requirements[0].Text != rem {
		t.Fatal("the words changed before the yes", err)
	}
	if err := s.Discuss(ctx, ada, p, []string{ref}, "", "go"); err != nil {
		t.Fatal(err)
	}
	c, err := s.Change(ctx, p, ref)
	if err != nil || c.Stage != Shipped || c.Waiting != 0 {
		t.Fatalf("after the yes it is %s, waiting %d (%v)", c.Stage, c.Waiting, err)
	}
	f, err = s.Feature(ctx, p.ID, "badge")
	if err != nil || f.Requirements[0].Text != better || !strings.Contains(f.Requirements[0].Evidence, ref+", yes from "+ada.Name) {
		t.Fatalf("%+v %v", f.Requirements, err)
	}
	events, err := s.Events(ctx, p.ID, ref, 0, 100)
	if err != nil || !slices.ContainsFunc(events, func(e Event) bool { return e.Verb == "accepted" && e.By == ada.Name }) {
		t.Errorf("who said yes is not kept: %+v %v", events, err)
	}
	// In words, under the change itself; and a second correction does not pile up.
	again, err := propose("again", ChangeEdit{Requirements: modify(rem)})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Discuss(ctx, ada, p, []string{again}, "Yes", ""); err != nil {
		t.Fatal(err)
	}
	c, err = s.Change(ctx, p, again)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.AcceptFor(ctx, claude, p, []string{again}, c.Talk[len(c.Talk)-1].ID); err != nil {
		t.Fatal(err)
	}
	f, err = s.Feature(ctx, p.ID, "badge")
	if err != nil || f.Requirements[0].Text != rem || strings.Count(f.Requirements[0].Evidence, "corrected") != 1 {
		t.Fatalf("%+v %v", f.Requirements, err)
	}
}

func TestOneTestChecksSeveralCases(t *testing.T) {
	ctx := context.Background()
	s, p, ada, _ := opened(t)
	three := "It SHALL work.\n\n#### Scenario: A\n- **WHEN** a\n- **THEN** a\n\n#### Scenario: B\n- **WHEN** b\n- **THEN** b\n\n#### Scenario: C\n- **WHEN** c\n- **THEN** c"
	if _, err := s.Propose(ctx, ada, p, Proposal{Features: []ProposedFeature{{Slug: "r", FeatureEdit: FeatureEdit{Title: ptr("R"), Purpose: ptr("P")},
		Built: []spec.Requirement{{Name: "One", Text: three}, {Name: "Two", Text: three}}}}}); err != nil {
		t.Fatal(err)
	}
	// says reports, and gives how the cases of the first requirement stand, the rows and how many tests there are.
	says := func(all ...TestReport) string {
		t.Helper()
		for i := range all {
			all[i].Feature, all[i].Requirement = "r", cmp.Or(all[i].Requirement, "One")
		}
		if err := s.ReportTests(ctx, ada, p, all); err != nil {
			t.Fatal(err)
		}
		f, err := s.Feature(ctx, p.ID, "r")
		if err != nil {
			t.Fatal(err)
		}
		c, err := s.Counts(ctx, p.ID)
		if err != nil {
			t.Fatal(err)
		}
		n, m := 0, 0
		for _, v := range f.Tests {
			n += v
		}
		for _, v := range c.Tests {
			m += v
		}
		q := f.Requirements[0].Scenarios
		return fmt.Sprintf("%s,%s,%s rows %d tests %d %d", q[0].State, q[1].State, q[2].State, len(f.TestList), n, m)
	}
	for _, step := range []struct {
		what, want string
		say        []TestReport
	}{
		{"planned", "planned,planned, rows 2 tests 2 2", []TestReport{{Scenario: "A"}, {Scenario: "B"}}},
		{"one test for three, and planned ones become it", "passing,passing,passing rows 3 tests 1 1", []TestReport{{Scenario: "A", Ref: "x", State: "passing"}, {Scenario: "B", Ref: "x", State: "passing"}, {Scenario: "C", Ref: "x", State: "passing"}}},
		{"again", "passing,passing,passing rows 3 tests 1 1", []TestReport{{Scenario: "B", Ref: "x", State: "passing"}}},
		{"fails for one", "failing,failing,failing rows 3 tests 1 1", []TestReport{{Scenario: "B", Ref: "x", State: "failing"}}},
		{"passes, also in another requirement", "passing,passing,passing rows 4 tests 1 1", []TestReport{{Requirement: "Two", Scenario: "A", Ref: "x", State: "passing"}}},
		{"both at once, the worse counts", "failing,failing,failing rows 4 tests 1 1", []TestReport{{Scenario: "A", Ref: "x", State: "failing"}, {Scenario: "B", Ref: "x", State: "passing"}}},
		{"a second test", "failing,failing,failing rows 5 tests 2 2", []TestReport{{Requirement: "Two", Ref: "y", State: "passing"}}},
		{"which had the whole requirement and now has one case", "failing,failing,failing rows 5 tests 2 2", []TestReport{{Requirement: "Two", Scenario: "C", Ref: "y", State: "passing"}}},
	} {
		if got := says(step.say...); got != step.want {
			t.Fatalf("%s: %s, not %s", step.what, got, step.want)
		}
	}
	// A case with a new name takes its test along when it is reported again.
	if _, err := s.Propose(ctx, ada, p, Proposal{Changes: []ProposedChange{{Slug: "names", ChangeEdit: ChangeEdit{Title: ptr("Names"), Requirements: &[]FeatureDelta{
		{Feature: "r", Delta: spec.Delta{Op: spec.Modify, Name: "One", Text: strings.Replace(three, "Scenario: C", "Scenario: D", 1)}}}}}}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Move(ctx, ada, p, []string{"names"}, Shipped, ""); err != nil {
		t.Fatal(err)
	}
	if got := says(TestReport{Scenario: "D", Ref: "x", State: "passing"}); got != "passing,passing,passing rows 5 tests 2 2" {
		t.Fatal(got)
	}
}

func TestTheRepositoryTakesNoTickAway(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	list := func(done int) string {
		out := []string{}
		for i := range 15 {
			out = append(out, fmt.Sprintf("- [%s] 1.%d Do %d", map[bool]string{true: "x", false: " "}[i < done], i+1, i+1))
		}
		return strings.Join(out, "\n")
	}
	files := map[string]string{"openspec/changes/later/proposal.md": "## Why\nx", "openspec/changes/later/tasks.md": list(0),
		"openspec/changes/later/specs/r/spec.md": "## ADDED Requirements\n### Requirement: One\n" + rem + "\n"}
	read := func(what string, done, there, here int) {
		t.Helper()
		if _, err := s.Import(ctx, ada, p, files); err != nil {
			t.Fatal(err)
		}
		c, err := s.Change(ctx, p, "later")
		if err != nil || c.Done != done || (c.Repo == nil) != (there == done) || c.Repo != nil && (c.Repo.Done != there || c.Repo.Tasks != 15 || len(c.Repo.Here) != here || len(c.Repo.There) != 0) {
			t.Fatalf("%s: %d done, %+v, %v", what, c.Done, c.Repo, err)
		}
	}
	read("new", 0, 0, 0)
	for _, numbers := range [][]string{{"1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10", "1.11", "1.12"}, {"1.13", "1.14", "1.15"}} {
		if err := s.Report(ctx, claude, p, "later", "Claude", Report{Ticked: numbers}); err != nil {
			t.Fatal(err)
		}
	}
	read("none is ticked there", 15, 0, 15)
	files["openspec/changes/later/tasks.md"] = list(4)
	read("four are ticked there", 15, 4, 11)
	files["openspec/changes/later/tasks.md"] = list(15)
	read("the same", 15, 15, 0)
	files["openspec/changes/later/tasks.md"] = list(0)
	read("opened again there", 15, 0, 15)
	// A person opens a task again on the page; what an agent ticked since they began to edit stays done.
	if err := s.EditChange(ctx, ada, p, "later", ChangeEdit{Unticked: []string{"1.3 Do 3"}}); err != nil {
		t.Fatal(err)
	}
	read("a person opened one", 14, 0, 14)
	if err := s.EditChange(ctx, ada, p, "later", ChangeEdit{Tasks: ptr(list(1)), TasksWere: list(2)}); err != nil {
		t.Fatal(err)
	}
	read("a person edited an older list", 13, 0, 13)
}

func TestAChangeIsAcceptedOnceItIsUnderstood(t *testing.T) {
	ctx := context.Background()
	s, p, ada, claude := opened(t)
	if _, err := s.Propose(ctx, claude, p, reminders()); err != nil {
		t.Fatal(err)
	}
	if err := s.SayBack(ctx, claude, p, "OT-1", "So?", []Understood{{Text: "It rings."}, {Text: "Where?", Answers: []string{"Phone", "Everywhere"}}}); err != nil {
		t.Fatal(err)
	}
	last := func() Note { c, _ := s.Change(ctx, p, "OT-1"); return c.Talk[len(c.Talk)-1] }
	accept := func() error { return s.Move(ctx, ada, p, []string{"OT-1"}, Next, "") }
	if accept() == nil {
		t.Error("accepted while a point is unclear")
	}
	said := last()
	if _, err := s.SetRight(ctx, ada, p, said.ID, 1, "Phone", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetRight(ctx, ada, p, said.ID, 0, "", "It buzzes."); err != nil {
		t.Fatal(err)
	}
	if accept() == nil {
		t.Error("accepted while a correction waits")
	}
	if err := s.Unsay(ctx, ada, p, last().ID); err != nil {
		t.Fatal(err)
	}
	if x := last().Points[0]; x.Wrong != "" || x.Said != 0 {
		t.Errorf("taken back, and still there: %+v", x)
	}
	if err := accept(); err != nil {
		t.Error(err)
	}
	if s.SayBack(ctx, claude, p, "OT-1", "So?", []Understood{{Text: "It rings."}}) == nil {
		t.Error("asked after the yes")
	}
}

func TestAThoughtIsInLineAtOnce(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	pic, err := s.AddImage(ctx, ada, p, Image{}, []byte("\x89PNG\r\n\x1a\n"))
	if err != nil {
		t.Fatal(err)
	}
	ref, err := s.HandInput(ctx, ada, p, "idea", fmt.Sprintf("Darker at night\n\n![](image:%d)", pic), About{})
	if err != nil {
		t.Fatal(err)
	}
	q, err := s.Queue(ctx, p)
	if err != nil || len(q.Items) != 1 || q.Items[0].Ref != ref || q.Items[0].Why != "answer" {
		t.Fatalf("it is not in line: %+v %v", q, err)
	}
	all, err := s.Inputs(ctx, p.ID, InputFilter{Ref: ref})
	if err != nil || len(all) != 1 || len(all[0].Images) != 1 {
		t.Fatalf("its picture is missing: %+v %v", all, err)
	}
	if _, err := s.HandInput(ctx, claude, p, "idea", "Mine", About{}); err == nil {
		t.Fatal("an agent put its own idea in line")
	}
	if err := s.Discuss(ctx, claude, p, []string{ref}, "It can follow the sun.", ""); err != nil {
		t.Fatal(err)
	}
	if q, _ := s.Queue(ctx, p); len(q.Items) != 0 {
		t.Fatalf("answered, and still in line: %+v", q.Items)
	}
}
