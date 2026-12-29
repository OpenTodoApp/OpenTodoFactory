package store

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Feature is something the product does: what it is for, how it works, and the requirements that are built.
type Feature struct {
	ID      int64  `json:"-"`
	Slug    string `json:"slug"`
	Title   string `json:"title"`
	Purpose string `json:"purpose"`
	Area    string `json:"area"`
	Rev     int64  `json:"rev"`
	Updated int64  `json:"updated"`
	Origin  string `json:"origin,omitempty"`
	// Built and Coming count the requirements built, and those open changes add or alter.
	Built  int `json:"built"`
	Coming int `json:"coming"`
	// State is planned (nothing built yet), built, or changing (built, with open changes).
	State string `json:"state"`
	// Changes are the open changes that touch it.
	Changes []string `json:"changes"`
	// Tests counts its tests by state.
	Tests map[string]int `json:"tests"`
	// Feedback counts what was said of it and waits.
	Feedback int `json:"feedback"`
}

// Requirement is one that is built, or one to come from a change.
type Requirement struct {
	Name     string `json:"name"`
	Text     string `json:"text"`
	Evidence string `json:"evidence,omitempty"`
	// Scenarios are its cases, with the tests that cover each.
	Scenarios []Scenario `json:"scenarios"`
	// Next is what open changes do to it.
	Next []Coming `json:"next,omitempty"`
}

// Scenario is one case of a requirement.
type Scenario struct {
	Name string `json:"name"`
	// State is that of its tests: "" without any, else the worst of planned, failing, written and passing.
	State string `json:"state"`
}

// Coming is a difference an open change makes to a feature.
type Coming struct {
	Change string `json:"change"`
	Title  string `json:"title"`
	Stage  string `json:"stage"`
	spec.Delta
}

// Test is a check of a requirement, or of one of its scenarios.
type Test struct {
	ID          int64  `json:"id"`
	Feature     string `json:"feature"`
	Requirement string `json:"requirement"`
	Scenario    string `json:"scenario"`
	Title       string `json:"title"`
	Kind        string `json:"kind"`
	Ref         string `json:"ref"`
	State       string `json:"state"`
	Updated     int64  `json:"updated"`
}

// FullFeature is a feature with everything in it.
type FullFeature struct {
	Feature
	Doc          string        `json:"doc"`
	Requirements []Requirement `json:"requirements"`
	// New are the requirements open changes add.
	New      []Coming `json:"new"`
	TestList []Test   `json:"testList"`
	Docs     []Doc    `json:"docs"`
	Said     []Input  `json:"said"`
}

const open = "('proposed','backlog','next','building','review','release')"

func listFeatures(ctx context.Context, q querier, project int64, slug string) ([]Feature, error) {
	return list(ctx, q, func(r scanner) (Feature, error) {
		f := Feature{Changes: []string{}, Tests: map[string]int{}}
		var changes, tests string
		err := r.Scan(&f.ID, &f.Slug, &f.Title, &f.Purpose, &f.Area, &f.Rev, &f.Updated, &f.Origin, &f.Built, &f.Coming, &changes, &tests, &f.Feedback)
		if changes != "" {
			f.Changes = strings.Split(changes, ",")
		}
		for _, state := range strings.Split(tests, ",") {
			if state != "" {
				f.Tests[state]++
			}
		}
		switch {
		case f.Built == 0:
			f.State = "planned"
		case f.Coming > 0:
			f.State = "changing"
		default:
			f.State = "built"
		}
		return f, err
	}, `SELECT f.id, f.slug, f.title, f.purpose, f.area, f.rev, f.updated_at, f.origin,
	  (SELECT count(*) FROM requirements WHERE feature_id = f.id),
	  (SELECT count(*) FROM deltas d JOIN changes c ON c.id = d.change_id WHERE d.feature_id = f.id AND c.stage IN `+open+`),
	  coalesce((SELECT group_concat(DISTINCT p.key || '-' || c.num) FROM deltas d JOIN changes c ON c.id = d.change_id WHERE d.feature_id = f.id AND c.stage IN `+open+`), ''),
	  coalesce((SELECT group_concat(state) FROM (SELECT DISTINCT CASE ref WHEN '' THEN id ELSE ref END, state FROM tests WHERE feature_id = f.id)), ''),
	  (SELECT count(*) FROM inputs WHERE feature_id = f.id AND state = 'new')
	  FROM features f JOIN projects p ON p.id = f.project_id
	  WHERE f.project_id = ? AND (? = '' OR f.slug = ?) ORDER BY f.area = '', f.area COLLATE NOCASE, f.title COLLATE NOCASE`, project, slug, slug)
}

// Features are a project's, by area and title.
func (s *Store) Features(ctx context.Context, project int64) ([]Feature, error) {
	return listFeatures(ctx, s.rd, project, "")
}

func testsOf(ctx context.Context, q querier, feature int64) ([]Test, error) {
	return list(ctx, q, scanTest, testColumns+"WHERE t.feature_id = ? ORDER BY t.requirement, t.scenario, t.id", feature)
}

const testColumns = `SELECT t.id, f.slug, t.requirement, t.scenario, t.title, t.kind, t.ref, t.state, t.updated_at FROM tests t JOIN features f ON f.id = t.feature_id `

func scanTest(r scanner) (Test, error) {
	var t Test
	err := r.Scan(&t.ID, &t.Feature, &t.Requirement, &t.Scenario, &t.Title, &t.Kind, &t.Ref, &t.State, &t.Updated)
	return t, err
}

// Tests are all those of a project.
func (s *Store) Tests(ctx context.Context, project int64) ([]Test, error) {
	return list(ctx, s.rd, scanTest, testColumns+"WHERE f.project_id = ? ORDER BY f.slug, t.requirement, t.scenario, t.id", project)
}

// worst orders the states of tests from what most needs a look.
var worst = []string{"failing", "planned", "written", "passing"}

// cover says how each scenario of a text is tested. A test that names no scenario covers them all.
func cover(name, text string, tests []Test) []Scenario {
	all := []Scenario{}
	for _, sc := range spec.Scenarios(text) {
		state := ""
		for _, t := range tests {
			if t.Requirement == name && (t.Scenario == "" || t.Scenario == sc) && (state == "" || slices.Index(worst, t.State) < slices.Index(worst, state)) {
				state = t.State
			}
		}
		all = append(all, Scenario{sc, state})
	}
	return all
}

// Feature is one feature, whole.
func (s *Store) Feature(ctx context.Context, project int64, slug string) (*FullFeature, error) {
	found, err := listFeatures(ctx, s.rd, project, slug)
	if err != nil {
		return nil, err
	}
	if slug == "" || len(found) == 0 {
		return nil, ErrNotFound
	}
	f := &FullFeature{Feature: found[0], New: []Coming{}}
	if err := s.rd.QueryRowContext(ctx, "SELECT doc FROM features WHERE id = ?", f.ID).Scan(&f.Doc); err != nil {
		return nil, err
	}
	if f.TestList, err = testsOf(ctx, s.rd, f.ID); err != nil {
		return nil, err
	}
	f.Requirements, err = list(ctx, s.rd, func(r scanner) (Requirement, error) {
		var q Requirement
		err := r.Scan(&q.Name, &q.Text, &q.Evidence)
		q.Scenarios = cover(q.Name, q.Text, f.TestList)
		return q, err
	}, "SELECT name, text, evidence FROM requirements WHERE feature_id = ? ORDER BY pos, id", f.ID)
	if err != nil {
		return nil, err
	}
	coming, err := list(ctx, s.rd, func(r scanner) (Coming, error) {
		var c Coming
		err := r.Scan(&c.Change, &c.Title, &c.Stage, &c.Op, &c.Name, &c.NewName, &c.Text)
		return c, err
	}, `SELECT p.key || '-' || c.num, c.title, c.stage, d.op, d.name, d.new_name, d.text FROM deltas d JOIN changes c ON c.id = d.change_id JOIN projects p ON p.id = c.project_id
	  WHERE d.feature_id = ? AND c.stage IN `+open+` ORDER BY c.rank, d.pos`, f.ID)
	if err != nil {
		return nil, err
	}
	for _, c := range coming {
		at := slices.IndexFunc(f.Requirements, func(r Requirement) bool { return r.Name == c.Name })
		if c.Op == spec.Add || at < 0 {
			f.New = append(f.New, c)
		} else {
			f.Requirements[at].Next = append(f.Requirements[at].Next, c)
		}
	}
	if f.Said, err = s.Inputs(ctx, project, InputFilter{Feature: slug}); err != nil {
		return nil, err
	}
	docs, err := s.Docs(ctx, project, false)
	f.Docs = []Doc{}
	for _, d := range docs {
		if slices.Contains(d.Features, slug) {
			f.Docs = append(f.Docs, d)
		}
	}
	return f, err
}

// kept is a feature as a revision keeps it.
type kept struct {
	Title        string             `json:"title"`
	Purpose      string             `json:"purpose"`
	Area         string             `json:"area"`
	Doc          string             `json:"doc"`
	Requirements []spec.Requirement `json:"requirements"`
}

func (t *tx) keep(id int64) (kept, error) {
	var k kept
	if _, err := one(0, t.QueryRowContext(t.ctx, "SELECT title, purpose, area, doc FROM features WHERE id = ?", id).Scan(&k.Title, &k.Purpose, &k.Area, &k.Doc)); err != nil {
		return k, err
	}
	var err error
	k.Requirements, err = list(t.ctx, t, func(r scanner) (q spec.Requirement, err error) { err = r.Scan(&q.Name, &q.Text); return },
		"SELECT name, text FROM requirements WHERE feature_id = ? ORDER BY pos, id", id)
	return k, err
}

// revise keeps a feature as it is, then counts one revision more. It is called before a feature changes, once a write.
func (t *tx) revise(id int64, reason string) error {
	if t.touched[id] {
		return nil
	}
	k, err := t.keep(id)
	if err != nil {
		return err
	}
	raw, err := json.Marshal(k)
	if err != nil {
		return err
	}
	t.touched[id] = true
	if err := t.exec("INSERT INTO revisions (feature_id, rev, body, by, by_kind, reason, at) SELECT id, rev, ?, ?, ?, ?, ? FROM features WHERE id = ?",
		string(raw), t.who.Name, t.who.Kind, reason, t.now, id); err != nil {
		return err
	}
	return t.exec("UPDATE features SET rev = rev + 1, updated_at = ? WHERE id = ?", t.now, id)
}

// Revision is a feature before a write.
type Revision struct {
	Rev    int64  `json:"rev"`
	By     string `json:"by"`
	ByKind string `json:"byKind"`
	Reason string `json:"reason"` // of the write that replaced it
	At     int64  `json:"at"`
	Text   string `json:"text"` // the feature then, as Markdown
}

// Revisions are a feature's, newest first.
func (s *Store) Revisions(ctx context.Context, project int64, slug string) ([]Revision, error) {
	return list(ctx, s.rd, func(r scanner) (Revision, error) {
		var v Revision
		var body string
		if err := r.Scan(&v.Rev, &v.By, &v.ByKind, &v.Reason, &v.At, &body); err != nil {
			return v, err
		}
		var k kept
		err := json.Unmarshal([]byte(body), &k)
		v.Text = spec.WriteSpec(slug, spec.Spec{Purpose: k.Purpose, Requirements: k.Requirements})
		if k.Doc != "" {
			v.Text += "\n## How it works\n\n" + k.Doc + "\n"
		}
		return v, err
	}, `SELECT v.rev, v.by, v.by_kind, v.reason, v.at, v.body FROM revisions v JOIN features f ON f.id = v.feature_id WHERE f.project_id = ? AND f.slug = ? ORDER BY v.id DESC LIMIT 50`, project, slug)
}

// Restore puts a feature back as it was at a revision; what it was until now stays a revision too.
func (s *Store) Restore(ctx context.Context, who Actor, p *Project, slug string, rev int64) error {
	return s.write(ctx, who, p, func(t *tx) error {
		id, err := t.feature(slug)
		if err != nil {
			return err
		}
		body, err := one(text(t.QueryRowContext(ctx, "SELECT body FROM revisions WHERE feature_id = ? AND rev = ?", id, rev)))
		if err != nil {
			return err
		}
		var k kept
		if err := json.Unmarshal([]byte(body), &k); err != nil {
			return err
		}
		if err := t.revise(id, "restored an earlier revision"); err != nil {
			return err
		}
		if err := t.exec("UPDATE features SET title = ?, purpose = ?, area = ?, doc = ? WHERE id = ?", k.Title, k.Purpose, k.Area, k.Doc, id); err != nil {
			return err
		}
		if err := t.setRequirements(id, k.Requirements); err != nil {
			return err
		}
		return t.note("restored", slug, k.Title, "")
	})
}

// Arrange lists features under the areas of the product, whole or not at all: each area's name with the slugs in it.
// An empty name takes them out of any. It answers with how many moved.
func (s *Store) Arrange(ctx context.Context, who Actor, p *Project, areas map[string][]string) (moved int, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		var bad Problems
		in := map[string]string{}
		for area, slugs := range areas {
			area = strings.TrimSpace(area)
			for _, slug := range slugs {
				id, err := t.feature(slug)
				if errors.Is(err, ErrNotFound) {
					bad = append(bad, fmt.Sprintf("There is no feature %q.", slug))
					continue
				} else if err != nil {
					return err
				}
				if other, twice := in[slug]; twice && other != area {
					bad = append(bad, fmt.Sprintf("%s is in two areas: %q and %q.", slug, other, area))
					continue
				}
				in[slug] = area
				res, err := t.ExecContext(ctx, "UPDATE features SET area = ? WHERE id = ? AND area <> ?", area, id, area)
				if err != nil {
					return err
				}
				n, _ := res.RowsAffected()
				moved += int(n)
			}
		}
		if len(bad) > 0 {
			slices.Sort(bad)
			return bad
		}
		if moved == 0 {
			return nil
		}
		return t.note("arranged", "", "", fmt.Sprint(moved))
	})
	return moved, err
}

// setRequirements makes the built requirements of a feature exactly these, keeping the evidence of those that stay.
func (t *tx) setRequirements(id int64, all []spec.Requirement) error {
	have, err := list(t.ctx, t, text, "SELECT name FROM requirements WHERE feature_id = ?", id)
	if err != nil {
		return err
	}
	for _, name := range have {
		if !slices.ContainsFunc(all, func(r spec.Requirement) bool { return r.Name == name }) {
			if err := t.exec("DELETE FROM requirements WHERE feature_id = ? AND name = ?", id, name); err != nil {
				return err
			}
		}
	}
	for i, r := range all {
		if err := t.exec(`INSERT INTO requirements (feature_id, pos, name, text) VALUES (?, ?, ?, ?) ON CONFLICT (feature_id, name) DO UPDATE SET pos = excluded.pos, text = excluded.text`,
			id, i, r.Name, r.Text); err != nil {
			return err
		}
	}
	return nil
}

func (t *tx) feature(slug string) (id int64, err error) {
	return one(id, t.QueryRowContext(t.ctx, "SELECT id FROM features WHERE project_id = ? AND slug = ?", t.project.ID, slug).Scan(&id))
}

// FeatureEdit is what to change of a feature; nil leaves as it is.
type FeatureEdit struct {
	Title   *string `json:"title,omitempty"`
	Purpose *string `json:"purpose,omitempty"`
	Area    *string `json:"area,omitempty"`
	Doc     *string `json:"doc,omitempty"`
	// Requirements replaces what is built. Only a person does this by hand: agents go through a change.
	Requirements *[]spec.Requirement `json:"requirements,omitempty"`
}

func (t *tx) editFeature(id int64, e FeatureEdit, reason string) error {
	k, err := t.keep(id)
	if err != nil {
		return err
	}
	set := func(to *string, from *string) bool {
		if from == nil || strings.TrimSpace(*from) == *to {
			return false
		}
		*to = strings.TrimSpace(*from)
		return true
	}
	changed := set(&k.Title, e.Title)
	changed = set(&k.Purpose, e.Purpose) || changed
	changed = set(&k.Area, e.Area) || changed
	changed = set(&k.Doc, e.Doc) || changed
	if k.Title == "" {
		return problem("A feature needs a title.")
	}
	same := e.Requirements == nil || slices.Equal(*e.Requirements, k.Requirements)
	if !changed && same {
		return nil
	}
	if err := t.revise(id, reason); err != nil {
		return err
	}
	if err := t.exec("UPDATE features SET title = ?, purpose = ?, area = ?, doc = ? WHERE id = ?", k.Title, k.Purpose, k.Area, k.Doc, id); err != nil {
		return err
	}
	if same {
		return nil
	}
	seen := map[string]bool{}
	for _, r := range *e.Requirements {
		if strings.TrimSpace(r.Name) == "" || seen[r.Name] {
			return problem("Every requirement needs a name of its own; look at %q.", r.Name)
		}
		seen[r.Name] = true
	}
	return t.setRequirements(id, *e.Requirements)
}

// addFeature makes a feature with nothing built.
func (t *tx) addFeature(slug, title, origin string) (int64, error) {
	if slug == "" || slug != Slug(slug) {
		return 0, problem("%q is not a slug: use lower-case letters, digits and dashes.", slug)
	}
	id, err := t.insert("INSERT INTO features (project_id, slug, title, origin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", t.project.ID, slug, title, origin, t.now, t.now)
	if err == nil {
		t.touched[id] = true // new: there is no earlier revision to keep
	}
	return id, taken(err)
}

// EditFeature changes a feature.
func (s *Store) EditFeature(ctx context.Context, who Actor, p *Project, slug string, e FeatureEdit) error {
	return s.write(ctx, who, p, func(t *tx) error {
		id, err := t.feature(slug)
		if err != nil {
			return err
		}
		if err := t.editFeature(id, e, "edited"); err != nil {
			return err
		}
		if !t.touched[id] {
			return nil
		}
		title, err := text(t.QueryRowContext(ctx, "SELECT title FROM features WHERE id = ?", id))
		if err != nil {
			return err
		}
		return t.note("edited", slug, title, "")
	})
}

// DeleteFeature removes a feature with its requirements, tests and history.
func (s *Store) DeleteFeature(ctx context.Context, who Actor, p *Project, slug string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		id, err := t.feature(slug)
		if err != nil {
			return err
		}
		if err := t.unindex("feature", slug); err != nil {
			return err
		}
		if err := t.exec("DELETE FROM features WHERE id = ?", id); err != nil {
			return err
		}
		return t.note("deleted", slug, slug, "")
	})
}

// TestReport is what is said of one test.
type TestReport struct {
	Feature     string `json:"feature"`
	Requirement string `json:"requirement"`
	Scenario    string `json:"scenario"`
	Title       string `json:"title"`
	Kind        string `json:"kind"`
	Ref         string `json:"ref"`
	State       string `json:"state"`
}

// report keeps tests, once for each case they check. One is the same when it has the same ref and case or, before it
// is written, the same title. A test has one state, so what is said of it counts for all its cases in the feature.
func (t *tx) report(all []TestReport) error {
	var bad Problems
	// Said twice in one report, such as passing for one case and failing for another, the worse counts.
	said := map[[2]string]string{}
	for _, r := range all {
		k := [2]string{r.Feature, r.Ref}
		if had, ok := said[k]; !ok || slices.Index(worst, cmp.Or(r.State, "planned")) < slices.Index(worst, had) {
			said[k] = cmp.Or(r.State, "planned")
		}
	}
	for _, r := range all {
		id, err := t.feature(r.Feature)
		if err == ErrNotFound {
			bad = append(bad, "There is no feature "+r.Feature+" for the test "+r.Title+r.Ref+".")
			continue
		} else if err != nil {
			return err
		}
		body, err := text(t.QueryRowContext(t.ctx, `SELECT text FROM (SELECT text, 0 AS o FROM requirements WHERE feature_id = ?1 AND name = ?2
		  UNION ALL SELECT d.text, 1 FROM deltas d JOIN changes c ON c.id = d.change_id WHERE d.feature_id = ?1 AND (d.name = ?2 OR d.new_name = ?2) AND c.stage IN `+open+`) ORDER BY o DESC LIMIT 1`, id, r.Requirement))
		if noRows(err) {
			bad = append(bad, r.Feature+" has no requirement named "+quote(r.Requirement)+", built or planned.")
			continue
		} else if err != nil {
			return err
		}
		if names := spec.Scenarios(body); r.Scenario != "" && body != "" && !slices.Contains(names, r.Scenario) {
			bad = append(bad, "The requirement "+quote(r.Requirement)+" of "+r.Feature+" has no scenario "+quote(r.Scenario)+". It has: "+strings.Join(names, "; ")+".")
			continue
		}
		if r.State == "" {
			r.State = "planned"
		}
		if !slices.Contains(worst, r.State) {
			bad = append(bad, "The state of a test is planned, written, passing or failing, not "+quote(r.State)+".")
			continue
		}
		if r.Ref != "" {
			r.State = said[[2]string{r.Feature, r.Ref}]
		}
		if r.Title == "" {
			if r.Title = r.Scenario; r.Title == "" {
				r.Title = r.Requirement
			}
		}
		var have int64
		// Its row for this case, or the planned test of the case, which becomes this one, or its row for the whole
		// requirement or for a case that no text has any more.
		err = t.QueryRowContext(t.ctx, `SELECT id FROM tests x WHERE feature_id = ?1 AND requirement = ?2 AND (
		    (ref = ?4 AND scenario = ?3 AND (?4 <> '' OR title = ?5))
		    OR (ref = '' AND ?4 <> '' AND scenario = ?3)
		    OR (ref = ?4 AND ?4 <> '' AND ?3 <> '' AND (scenario = '' OR (?6
		      AND NOT EXISTS (SELECT 1 FROM requirements WHERE feature_id = ?1 AND name = ?2 AND instr(text, x.scenario))
		      AND NOT EXISTS (SELECT 1 FROM deltas d JOIN changes c ON c.id = d.change_id WHERE d.feature_id = ?1 AND (d.name = ?2 OR d.new_name = ?2) AND c.stage IN `+open+` AND instr(d.text, x.scenario))))))
		  ORDER BY ref = ?4 AND scenario = ?3 DESC, ref = '' DESC, id LIMIT 1`, id, r.Requirement, r.Scenario, r.Ref, r.Title, body != "").Scan(&have)
		switch {
		case noRows(err):
			err = t.exec("INSERT INTO tests (feature_id, requirement, scenario, title, kind, ref, state, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
				id, r.Requirement, r.Scenario, r.Title, r.Kind, r.Ref, r.State, t.now)
		case err == nil:
			err = t.exec("UPDATE tests SET scenario = ?, title = ?, kind = CASE WHEN ? = '' THEN kind ELSE ? END, ref = ?, state = ?, updated_at = ? WHERE id = ?",
				r.Scenario, r.Title, r.Kind, r.Kind, r.Ref, r.State, t.now, have)
		}
		if err == nil && r.Ref != "" {
			err = t.exec("UPDATE tests SET state = ?, updated_at = ? WHERE feature_id = ? AND ref = ? AND state <> ?", r.State, t.now, id, r.Ref, r.State)
		}
		if err != nil {
			return err
		}
	}
	if bad != nil {
		return bad
	}
	return nil
}

func quote(s string) string { return "“" + s + "”" }

// ReportTests keeps what is known of tests.
func (s *Store) ReportTests(ctx context.Context, who Actor, p *Project, all []TestReport) error {
	return s.write(ctx, who, p, func(t *tx) error { return t.report(all) })
}

// DeleteTest removes a test.
func (s *Store) DeleteTest(ctx context.Context, who Actor, p *Project, id int64) error {
	return s.write(ctx, who, p, func(t *tx) error {
		return t.exec("DELETE FROM tests WHERE id = ? AND feature_id IN (SELECT id FROM features WHERE project_id = ?)", id, p.ID)
	})
}
