package spec

import (
	"reflect"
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
