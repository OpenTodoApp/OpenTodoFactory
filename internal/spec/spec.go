// Package spec reads and writes the OpenSpec format: capability specs, change deltas and task lists. It knows Markdown
// and nothing of the store, so that a change in OpenSpec's format is a change here alone.
package spec

import (
	"fmt"
	"regexp"
	"strings"
)

// Requirement is one rule of a feature: its name and everything under it, scenarios included.
type Requirement struct {
	Name string `json:"name"`
	Text string `json:"text"`
}

// Spec is a capability as it is built.
type Spec struct {
	Title, Purpose string
	Requirements   []Requirement
}

// What a delta does to a requirement.
const (
	Add    = "add"
	Modify = "modify"
	Remove = "remove"
	Rename = "rename"
)

// Delta is one difference a change makes to a feature.
type Delta struct {
	Op      string `json:"op"`
	Name    string `json:"name"`
	NewName string `json:"newName,omitempty"` // only for Rename
	Text    string `json:"text,omitempty"`
}

var (
	reqHeading      = regexp.MustCompile(`^###\s+Requirement:\s*(.+?)\s*$`)
	scenarioHeading = regexp.MustCompile(`^####\s+Scenario:\s*(.+?)\s*$`)
	renameLine      = regexp.MustCompile("^\\s*-?\\s*(FROM|TO):\\s*`?(?:###\\s+)?(?:Requirement:\\s*)?(.+?)`?\\s*$")
	taskLine        = regexp.MustCompile(`^\s*[-*]\s+\[([ xX])\]\s+(.+)$`)
	normative       = regexp.MustCompile(`\b(SHALL|MUST)\b`)
)

// section is a "## " part of a document; lines inside a code fence are never headings.
type section struct {
	title string
	lines []string
}

func sections(md string) []section {
	all := []section{{}}
	fenced := false
	for _, line := range strings.Split(strings.ReplaceAll(md, "\r\n", "\n"), "\n") {
		if fence(line) {
			fenced = !fenced
		}
		if title, ok := strings.CutPrefix(line, "## "); ok && !fenced {
			all = append(all, section{title: strings.TrimSpace(title)})
			continue
		}
		last := &all[len(all)-1]
		last.lines = append(last.lines, line)
	}
	return all
}

func fence(line string) bool { return strings.HasPrefix(strings.TrimSpace(line), "```") }

func requirements(lines []string) []Requirement {
	var all []Requirement
	var body []string
	fenced := false
	flush := func() {
		if len(all) > 0 {
			all[len(all)-1].Text = strings.TrimSpace(strings.Join(body, "\n"))
		}
		body = nil
	}
	for _, line := range lines {
		if fence(line) {
			fenced = !fenced
		}
		if m := reqHeading.FindStringSubmatch(line); m != nil && !fenced {
			flush()
			all = append(all, Requirement{Name: m[1]})
			continue
		}
		body = append(body, line)
	}
	flush()
	return all
}

// ParseSpec reads openspec/specs/<capability>/spec.md.
func ParseSpec(md string) Spec {
	var s Spec
	for i, part := range sections(md) {
		switch {
		case i == 0:
			for _, line := range part.lines {
				if t, ok := strings.CutPrefix(line, "# "); ok {
					s.Title = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(t), "Specification"))
				}
			}
		case strings.EqualFold(part.title, "Purpose"):
			s.Purpose = strings.TrimSpace(strings.Join(part.lines, "\n"))
		case strings.EqualFold(part.title, "Requirements"):
			s.Requirements = append(s.Requirements, requirements(part.lines)...)
		}
	}
	return s
}

// ParseDelta reads openspec/changes/<change>/specs/<capability>/spec.md.
func ParseDelta(md string) []Delta {
	var all []Delta
	for _, part := range sections(md) {
		verb, _, _ := strings.Cut(strings.ToUpper(part.title), " ")
		op := map[string]string{"ADDED": Add, "MODIFIED": Modify, "REMOVED": Remove}[verb]
		if op != "" {
			for _, r := range requirements(part.lines) {
				all = append(all, Delta{Op: op, Name: r.Name, Text: r.Text})
			}
			continue
		}
		if verb != "RENAMED" {
			continue
		}
		from := ""
		for _, line := range part.lines {
			m := renameLine.FindStringSubmatch(line)
			switch {
			case m == nil:
			case m[1] == "FROM":
				from = m[2]
			case from != "":
				all = append(all, Delta{Op: Rename, Name: from, NewName: m[2]})
				from = ""
			}
		}
	}
	return all
}

// Scenarios are the names of the scenarios in a requirement's text.
func Scenarios(text string) []string {
	var names []string
	fenced := false
	for _, line := range strings.Split(text, "\n") {
		if fence(line) {
			fenced = !fenced
		}
		if m := scenarioHeading.FindStringSubmatch(line); m != nil && !fenced {
			names = append(names, m[1])
		}
	}
	return names
}

// Lead is a requirement's text before its first scenario.
func Lead(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		if scenarioHeading.MatchString(line) {
			return strings.TrimSpace(strings.Join(lines[:i], "\n"))
		}
	}
	return strings.TrimSpace(text)
}

// Problems says what OpenSpec's strict validation would refuse in a requirement.
func Problems(text string) []string {
	var all []string
	if !normative.MatchString(Lead(text)) {
		all = append(all, "says no SHALL or MUST before its first scenario")
	}
	if len(Scenarios(text)) == 0 {
		all = append(all, `has no scenario ("#### Scenario: name", then - **WHEN** … and - **THEN** …)`)
	}
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, "# ") || strings.HasPrefix(line, "## ") || strings.HasPrefix(line, "### ") {
			all = append(all, "has a heading above #### in its text, which would break the document")
			break
		}
	}
	return all
}

// Tasks counts the ticked and all the tasks of a checklist.
func Tasks(md string) (done, all int) {
	for _, line := range strings.Split(md, "\n") {
		if m := taskLine.FindStringSubmatch(line); m != nil {
			all++
			if m[1] != " " {
				done++
			}
		}
	}
	return done, all
}

// Task is one line of a checklist.
type Task struct {
	Text string `json:"text"`
	Done bool   `json:"done"`
}

// Around are the last tasks that are done and the next that are not, each cut to what it says first.
func Around(md string, last, next int) []Task {
	var done, todo []Task
	for _, line := range strings.Split(md, "\n") {
		m := taskLine.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		t := Task{first(taskOwner.ReplaceAllString(m[2], "")), m[1] != " "}
		if t.Done {
			done = append(done, t)
		} else if len(todo) < next {
			todo = append(todo, t)
		}
	}
	return append(done[max(0, len(done)-last):], todo...)
}

// first is a text up to where its first thought ends, in at most 90 characters.
func first(s string) string {
	for _, end := range []string{". ", "; ", ": ", " ("} {
		if at := strings.Index(s, end); at > 12 {
			s = s[:at]
		}
	}
	if r := []rune(s); len(r) > 90 {
		s = strings.TrimSpace(string(r[:89])) + "…"
	}
	return strings.TrimSuffix(s, ".")
}

// OpenTask is an open task that is an agent's.
type OpenTask struct{ Number, Text string }

// Name is its number, or what it says first.
func (o OpenTask) Name() string {
	if o.Number != "" {
		return o.Number
	}
	return "“" + first(o.Text) + "”"
}

// Open are the open tasks of a checklist that are the agents': all but those that are, or seem to be, a person's.
func Open(md string) []OpenTask {
	var all []OpenTask
	for _, line := range strings.Split(md, "\n") {
		m := taskLine.FindStringSubmatch(line)
		if m == nil || m[1] != " " {
			continue
		}
		head := taskOwner.FindStringSubmatch(m[2])
		if owner := strings.ToLower(head[2]); owner == "agent" || owner == "" && !byPerson.MatchString(m[2]) {
			all = append(all, OpenTask{strings.Trim(head[1], ". "), m[2][len(head[0]):]})
		}
	}
	return all
}

// Section is the text of one "## " part of a document, or "".
func Section(md string, titles ...string) string {
	for _, part := range sections(md) {
		for _, t := range titles {
			if part.title != "" && strings.EqualFold(part.title, t) {
				return strings.TrimSpace(strings.Join(part.lines, "\n"))
			}
		}
	}
	return ""
}

// WriteRequirements writes requirements under a heading already written.
func WriteRequirements(b *strings.Builder, all []Requirement) {
	for _, r := range all {
		fmt.Fprintf(b, "### Requirement: %s\n%s\n\n", r.Name, strings.TrimSpace(r.Text))
	}
}

// WriteSpec writes a capability's spec.md.
func WriteSpec(slug string, s Spec) string {
	var b strings.Builder
	purpose := s.Purpose
	if purpose == "" {
		purpose = "To be written."
	}
	fmt.Fprintf(&b, "# %s Specification\n\n## Purpose\n%s\n\n## Requirements\n\n", slug, purpose)
	WriteRequirements(&b, s.Requirements)
	return strings.TrimRight(b.String(), "\n") + "\n"
}

// WriteDelta writes a change's spec.md for one capability, in the order OpenSpec applies the parts.
func WriteDelta(all []Delta) string {
	var b strings.Builder
	for _, part := range []struct{ op, title string }{{Rename, "RENAMED"}, {Remove, "REMOVED"}, {Modify, "MODIFIED"}, {Add, "ADDED"}} {
		var in []Delta
		for _, d := range all {
			if d.Op == part.op {
				in = append(in, d)
			}
		}
		if len(in) == 0 {
			continue
		}
		fmt.Fprintf(&b, "## %s Requirements\n\n", part.title)
		for _, d := range in {
			if d.Op == Rename {
				fmt.Fprintf(&b, "- FROM: `### Requirement: %s`\n- TO: `### Requirement: %s`\n\n", d.Name, d.NewName)
				continue
			}
			WriteRequirements(&b, []Requirement{{d.Name, d.Text}})
		}
	}
	return strings.TrimRight(b.String(), "\n") + "\n"
}

// Ask is an open task that only a person can do, such as a try on a real phone. Its line has “@person” before the text;
// what follows “Expect:” is what they should see, and the lines under it are the steps.
type Ask struct {
	Number string   `json:"number"`
	Text   string   `json:"text"`
	Expect string   `json:"expect"`
	Steps  []string `json:"steps"`
	// Lacks is what keeps a person from acting on it; empty when it is a clear request.
	Lacks string `json:"lacks,omitempty"`
	// Line is the line as it stands, which is how an answer names it.
	Line string `json:"line"`
}

var (
	taskOwner = regexp.MustCompile(`(?i)^(\d+(?:\.\d+)*\.?\s+)?(?:@(person|agent)\b:?\s*)?`)
	expected  = regexp.MustCompile(`(?i)\s*(?:\bexpect(?:ed)?|\bverify|\bverified by|\bverified with)\b:?\s+`)
	byPerson  = regexp.MustCompile(`(?i)\b(?:device run|(?:on|with) (?:a |an )?(?:real|physical) (?:devices?|phones?|iphones?|ipads?|watch)|by a person|testflight)\b`)
	// codeLike is what only a developer reads: code, the name of a file, a call.
	codeLike = regexp.MustCompile("`|\\b[\\w-]+/[\\w./-]*\\.\\w+\\b|\\b[\\w-]+\\.(?:md|go|tsx?|jsx?|swift|kt|json|ya?ml|sh)\\b|\\w\\([\\w.:, ]*\\)")
	listMark = regexp.MustCompile(`^\s+(?:[-*+]|\d+[.)])\s+`)
)

func (a Ask) lacks(marked bool) string {
	switch {
	case !marked:
		return "it does not say whose it is: @person or @agent"
	case codeLike.MatchString(address.ReplaceAllString(a.Text+"\n"+a.Expect+"\n"+strings.Join(a.Steps, "\n"), "")):
		return "it has code or the name of a file in it, which a person cannot act on"
	case len(a.Steps) == 0:
		return "it has no steps: what to open, press or say, each on an indented line under it"
	case a.Expect == "":
		return "it does not say what they should see: Expect: …"
	}
	return ""
}

var (
	address = regexp.MustCompile(`https?://[^\s<>)\]]+`)
	// A page of GitHub, or of a site by its name, without the https:// that makes it a link.
	unlinked = regexp.MustCompile(`(?i)(?:^|[\s("'“«:])((?:(?:[a-z0-9-]+\.)+(?:com|org|net|dev|app|io|it|eu)|[\w.-]+/[\w.-]+/(?:actions/runs|pull|issues|commit|releases))/[\w./#?=&%-]+)`)
)

// Unlinked is the first address in a text for people that they could not press, or "".
func Unlinked(text string) string {
	if m := unlinked.FindStringSubmatch(address.ReplaceAllString(text, "")); m != nil {
		return strings.TrimRight(m[1], ".")
	}
	return ""
}

// WholeAddress is what to do about an address that leads nowhere.
func WholeAddress(at string) string {
	return "“" + at + "” is no link. Give the whole address of that exact page, with https://, so that they can press it."
}

// Asks are the open tasks of a checklist that a person has to do, and those that seem to be a person's but are no clear
// request, which say what they lack.
func Asks(md string) []Ask { return asks(md, false) }

// Answered are the tasks of a checklist that were a person's and are done.
func Answered(md string) []Ask { return asks(md, true) }

func asks(md string, ticked bool) []Ask {
	var all []Ask
	var marked []bool
	mine := false // the lines that follow belong to the last ask
	for _, line := range strings.Split(md, "\n") {
		m := taskLine.FindStringSubmatch(line)
		if m == nil {
			if mine && strings.TrimSpace(line) != "" && strings.TrimLeft(line, " \t") != line {
				a := &all[len(all)-1]
				step := strings.TrimSpace(listMark.ReplaceAllString(line, ""))
				if at := expected.FindStringIndex(step); at != nil && at[0] == 0 {
					a.Expect = step[at[1]:]
				} else {
					a.Steps = append(a.Steps, step)
				}
			} else if strings.TrimSpace(line) != "" {
				mine = false
			}
			continue
		}
		mine = false
		head := taskOwner.FindStringSubmatch(m[2])
		owner := strings.ToLower(head[2])
		if (m[1] != " ") != ticked || owner == "agent" || owner == "" && !byPerson.MatchString(m[2]) {
			continue
		}
		a := Ask{Number: strings.Trim(head[1], ". "), Text: m[2][len(head[0]):], Steps: []string{}, Line: line}
		if at := expected.FindStringIndex(a.Text); at != nil && at[0] > 0 {
			a.Text, a.Expect = strings.TrimSpace(a.Text[:at[0]]), a.Text[at[1]:]
		}
		all, mine, marked = append(all, a), true, append(marked, owner != "")
	}
	for i := range all {
		all[i].Lacks = all[i].lacks(marked[i])
	}
	return all
}

// Tick marks in a checklist the tasks that are done in another one of the same numbers.
func Tick(md, other string) string {
	done := map[string]bool{}
	number := func(m []string) string { return strings.Trim(taskOwner.FindStringSubmatch(m[2])[1], ". ") }
	for _, line := range strings.Split(other, "\n") {
		if m := taskLine.FindStringSubmatch(line); m != nil && m[1] != " " {
			done[number(m)] = true
		}
	}
	lines := strings.Split(md, "\n")
	for i, line := range lines {
		if m := taskLine.FindStringSubmatch(line); m != nil && m[1] == " " && number(m) != "" && done[number(m)] {
			lines[i] = strings.Replace(line, "[ ]", "[x]", 1)
		}
	}
	return strings.Join(lines, "\n")
}

// Mark sets or takes away the tick of tasks, each named by its number or its whole words, and says which are not there.
func Mark(md string, names []string, done bool) (list string, missing []string) {
	lines := strings.Split(md, "\n")
	for _, name := range names {
		found := false
		for i, line := range lines {
			m := taskLine.FindStringSubmatchIndex(line)
			if m == nil {
				continue
			}
			words := strings.TrimSpace(line[m[4]:])
			number := strings.Trim(taskOwner.FindStringSubmatch(words)[1], ". ")
			if words != strings.TrimSpace(name) && (number == "" || number != strings.Trim(name, ". ")) {
				continue
			}
			lines[i] = line[:m[2]] + map[bool]string{true: "x", false: " "}[done] + line[m[3]:]
			found = true
			break
		}
		if !found {
			missing = append(missing, name)
		}
	}
	return strings.Join(lines, "\n"), missing
}

// done are the words of the tasks of a checklist that are done, and all of them.
func done(md string) (ticked, all map[string]bool) {
	ticked, all = map[string]bool{}, map[string]bool{}
	for _, line := range strings.Split(md, "\n") {
		if m := taskLine.FindStringSubmatch(line); m != nil {
			words := strings.TrimSpace(m[2])
			all[words] = true
			if m[1] != " " {
				ticked[words] = true
			}
		}
	}
	return ticked, all
}

// Keep ticks in a new checklist what is done in the one it replaces, where the words are the same. What whoever wrote
// the new one had seen as done, in seen, they may have opened again.
func Keep(md, was, seen string) string {
	before, _ := done(was)
	known, _ := done(seen)
	lines := strings.Split(md, "\n")
	for i, line := range lines {
		if m := taskLine.FindStringSubmatchIndex(line); m != nil && line[m[2]:m[3]] == " " {
			if words := strings.TrimSpace(line[m[4]:]); before[words] && !known[words] {
				lines[i] = line[:m[2]] + "x" + line[m[3]:]
			}
		}
	}
	return strings.Join(lines, "\n")
}

// Apart are the tasks done in one of two checklists and open in the other, by their number or else their words.
func Apart(ours, theirs string) (here, there []string) {
	type task struct {
		words string
		done  bool
	}
	read := func(md string) (order []string, by map[string]task) {
		by = map[string]task{}
		for _, line := range strings.Split(md, "\n") {
			if m := taskLine.FindStringSubmatch(line); m != nil {
				words := strings.TrimSpace(m[2])
				key := strings.Trim(taskOwner.FindStringSubmatch(words)[1], ". ")
				if key == "" {
					key = words
				}
				if _, twice := by[key]; !twice {
					order = append(order, key)
				}
				by[key] = task{words, m[1] != " "}
			}
		}
		return order, by
	}
	order, mine := read(ours)
	_, other := read(theirs)
	for _, key := range order {
		if o, both := other[key]; both && mine[key].done && !o.done {
			here = append(here, mine[key].words)
		} else if both && !mine[key].done && o.done {
			there = append(there, mine[key].words)
		}
	}
	return here, there
}

// Hand gives a line of a checklist to a person or an agent.
func Hand(line, to string) string {
	m := taskLine.FindStringSubmatchIndex(line)
	if m == nil {
		return line
	}
	head := taskOwner.FindStringSubmatch(line[m[4]:])
	return line[:m[4]] + head[1] + "@" + to + " " + line[m[4]+len(head[0]):]
}

// Reopen takes the tick off the line of a task.
func Reopen(line string) string {
	m := taskLine.FindStringSubmatchIndex(line)
	if m == nil {
		return line
	}
	return line[:m[2]] + " " + line[m[3]:]
}
