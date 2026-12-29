package spec

import (
	"reflect"
	"slices"
	"testing"
)

const sample = "# time-sectors Specification\n\n## Purpose\nPlan for a week.\n\n## Requirements\n\n### Requirement: Sector field\nA task SHALL have a sector.\n\n```md\n## Not a section\n### Requirement: Not one\n```\n\n#### Scenario: Default\n- **WHEN** a task is created\n- **THEN** it is empty\n\n### Requirement: One at a time\nIt MUST clear the date.\n\n#### Scenario: Dated\n- **WHEN** x\n- **THEN** y\n"

func TestSpecRoundTrip(t *testing.T) {
	s := ParseSpec(sample)
	if s.Title != "time-sectors" || s.Purpose != "Plan for a week." || len(s.Requirements) != 2 {
		t.Fatalf("parsed %+v", s)
	}
	if got := WriteSpec("time-sectors", s); !reflect.DeepEqual(ParseSpec(got), s) {
		t.Errorf("written and read again it differs:\n%s", got)
	}
	if got := Scenarios(s.Requirements[0].Text); !reflect.DeepEqual(got, []string{"Default"}) {
		t.Errorf("scenarios %v", got)
	}
}

func TestDeltaRoundTrip(t *testing.T) {
	want := []Delta{
		{Op: Rename, Name: "Old", NewName: "New"},
		{Op: Remove, Name: "Gone", Text: "**Reason**: unused"},
		{Op: Modify, Name: "Changed", Text: "It SHALL.\n\n#### Scenario: A\n- **WHEN** x"},
		{Op: Add, Name: "Fresh", Text: "It MUST."},
	}
	if got := ParseDelta(WriteDelta(want)); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}
}

func TestProblems(t *testing.T) {
	if p := Problems("It SHALL work.\n\n#### Scenario: A\n- **WHEN** x"); p != nil {
		t.Errorf("a good requirement has problems: %v", p)
	}
	if p := Problems("It works."); len(p) != 2 {
		t.Errorf("want no SHALL and no scenario, got %v", p)
	}
}

func TestTasks(t *testing.T) {
	if done, all := Tasks("## 1\n- [x] a\n- [ ] b\n  - [X] c\n- not one"); done != 2 || all != 3 {
		t.Errorf("%d of %d", done, all)
	}
}

func TestTheTasksAroundWhereSomeoneIs(t *testing.T) {
	got := Around("# Tasks\n- [x] 1.1 One\n- [x] 1.2 The look page: with a preview\n- [x] 2.1 Maps (server) done.\n- [ ] 2.2 Move the last pages. In five groups.\n- [ ] 3.1 Search\n- [ ] 3.2 Never shown", 2, 2)
	want := []Task{{"The look page", true}, {"Maps (server) done", true}, {"Move the last pages", false}, {"Search", false}}
	if !slices.Equal(got, want) {
		t.Fatalf("%+v", got)
	}
}

func TestAsksArePeoplesTasks(t *testing.T) {
	md := "## 1. Try\n\n- [x] 1.1 @person Done.\n- [ ] 1.2 @person Lock the phone and ask Siri. Expect: the task is there.\n  1. Lock it.\n  - Say it.\n\n- [ ] 1.3 @agent Device run in CI.\n- [ ] 1.4 Device run on TestFlight. Verified by hand.\n- [ ] 1.5 Write the docs."
	got := Asks(md)
	if len(got) != 2 {
		t.Fatalf("%+v", got)
	}
	if a := got[0]; a.Number != "1.2" || a.Text != "Lock the phone and ask Siri." || a.Expect != "the task is there." || len(a.Steps) != 2 || a.Steps[0] != "Lock it." || a.Lacks != "" {
		t.Errorf("%+v", a)
	}
	if a := got[1]; a.Number != "1.4" || a.Lacks == "" {
		t.Errorf("%+v", a)
	}
	for line, clear := range map[string]bool{
		"Open the app on the watch. Expect: a list.\n  1. Raise your wrist.":                             true,
		"Open the app on the watch. Expect: a list.":                                                     false,
		"Open the app on the watch.\n  1. Raise your wrist.":                                             false,
		"Open the app on the watch. Expect: `make ios` builds.\n  1. Raise your wrist.":                  false,
		"Try it (all three ways). Write it in mobile/README.md. Expect: a list.\n  1. Raise your wrist.": false,
		"Try it (on iOS 19.2) at open-todo.app/today. Expect: a list.\n  1. Raise your wrist.":           true,
	} {
		if a := Asks("- [ ] 1 @person " + line); len(a) != 1 || (a[0].Lacks == "") != clear {
			t.Errorf("%s: %+v", line, a)
		}
	}
	if h := Hand(got[0].Line, "agent"); h != "- [ ] 1.2 @agent Lock the phone and ask Siri. Expect: the task is there." {
		t.Error(h)
	}
	if h := Hand(got[1].Line, "agent"); h != "- [ ] 1.4 @agent Device run on TestFlight. Verified by hand." || len(Asks(h)) != 0 {
		t.Error(h)
	}
}

func TestAnAddressForAPersonIsWhole(t *testing.T) {
	const run = "OpenTodoApp/OpenTodo/actions/runs/52565691376"
	for text, want := range map[string]string{
		"Approve it here: " + run:                           run,
		"Approve it on github.com/" + run + ".":             "github.com/" + run,
		"Look at [the run](" + run + ")":                    run,
		"Approve it here: https://github.com/" + run:        "",
		"[The run](https://github.com/" + run + "), please": "",
		"Open open-todo.app and press Today, then 3/4":      "",
		"Mail and/or call, on 12/11/2026":                   "",
	} {
		if got := Unlinked(text); got != want {
			t.Errorf("%s: %q", text, got)
		}
	}
	if a := Asks("- [ ] 1 @person Approve it. Expect: it is green.\n  1. Open https://github.com/" + run + "/index.html"); a[0].Lacks != "" {
		t.Error(a[0].Lacks)
	}
}
