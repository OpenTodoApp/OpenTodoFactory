package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// Input is what someone said, as they said it: an idea, or feedback on a feature.
type Input struct {
	Ref     string   `json:"ref"`
	Kind    string   `json:"kind"`
	Feature string   `json:"feature"`
	Text    string   `json:"text"`
	State   string   `json:"state"` // new, done (it became something) or dismissed
	Outcome string   `json:"outcome"`
	By      string   `json:"by"`
	ByKind  string   `json:"byKind"`
	Created int64    `json:"created"`
	Closed  int64    `json:"closed"`
	Changes []string `json:"changes"` // what it became
	Source  string   `json:"source"`  // the issue it was
	Tags    []string `json:"tags"`
	Refs    []string `json:"refs"`   // other entries it is linked to
	Links   []string `json:"links"`  // addresses of pages elsewhere
	Images  []int64  `json:"images"` // the numbers of its pictures
	// Known says that someone of the project wrote it or let it in. Held is what it means where agents work without a
	// person's yes: they do not see it, and nothing is made of it.
	Known bool   `json:"known"`
	Held  bool   `json:"held"`
	Notes []Note `json:"notes"`
	// Split is what its message is divided into, nil for most.
	Split *Split `json:"split"`
}

// About is what an input belongs to, all of it optional.
type About struct {
	Feature string   `json:"feature"`
	Tags    []string `json:"tags"`
	Refs    []string `json:"refs"`
	Links   []string `json:"links"`
}

// Limits of what an input belongs to.
const (
	maxTags  = 10
	maxTag   = 30 // letters
	maxLinks = 30 // links, and linked entries
)

// InputFilter chooses inputs; its zero value is all of them.
type InputFilter struct {
	State, Feature, Ref string
	change              int64
}

// Inputs are a project's, newest first.
func (s *Store) Inputs(ctx context.Context, project int64, f InputFilter) ([]Input, error) {
	return list(ctx, s.rd, func(r scanner) (Input, error) {
		var i Input
		var changes, notes, tags, refs, links, images, pieces string
		if err := r.Scan(&i.Ref, &i.Kind, &i.Feature, &i.Text, &i.State, &i.Outcome, &i.By, &i.ByKind, &i.Created, &i.Closed, &i.Source, &i.Known, &i.Held, &notes, &changes, &tags, &refs, &links, &images, &pieces); err != nil {
			return i, err
		}
		i.Changes = split(changes)
		err := errors.Join(json.Unmarshal([]byte(notes), &i.Notes), json.Unmarshal([]byte(tags), &i.Tags), json.Unmarshal([]byte(refs), &i.Refs),
			json.Unmarshal([]byte(links), &i.Links), json.Unmarshal([]byte(images), &i.Images), json.Unmarshal([]byte(pieces), &i.Split))
		if i.Split != nil {
			i.Split.fill(i.Text)
		}
		return i, err
	}, `SELECT p.key || '-' || i.num, i.kind, coalesce(f.slug, ''), i.text, i.state, i.outcome, i.by, i.by_kind, i.created_at, i.closed_at, i.source, i.trust, i.trust = 0 AND p.agents_accept = 1,
	  `+talkOf("i")+`,
	  coalesce((SELECT group_concat(p.key || '-' || c.num) FROM input_changes x JOIN changes c ON c.id = x.change_id WHERE x.input_id = i.id), ''), i.tags, i.refs, i.links,
	  (SELECT json_group_array(m.id ORDER BY m.id) FROM images m WHERE m.project_id = i.project_id AND m.ref = p.key || '-' || i.num), i.pieces
	  FROM inputs i JOIN projects p ON p.id = i.project_id LEFT JOIN features f ON f.id = i.feature_id
	  WHERE i.project_id = ?1 AND (?2 = '' OR i.state = ?2) AND (?3 = '' OR f.slug = ?3) AND (?4 = '' OR p.key || '-' || i.num = ?4)
	  AND (?5 = 0 OR i.id IN (SELECT input_id FROM input_changes WHERE change_id = ?5)) ORDER BY i.id DESC LIMIT 500`, project, f.State, f.Feature, f.Ref, f.change)
}

// AddInput keeps what someone said. Pictures its text shows, sent before it had a number, are its own from now on.
func (s *Store) AddInput(ctx context.Context, who Actor, p *Project, kind, words string, about About) (ref string, err error) {
	return s.takeIn(ctx, who, p, kind, words, about, false)
}

// HandInput keeps what a person said and puts it in line at once, for an agent to look into.
func (s *Store) HandInput(ctx context.Context, who Actor, p *Project, kind, words string, about About) (ref string, err error) {
	if who.Kind != Human {
		return "", problem("Only a person hands something to the agents.")
	}
	return s.takeIn(ctx, who, p, kind, words, about, true)
}

func (s *Store) takeIn(ctx context.Context, who Actor, p *Project, kind, words string, about About, look bool) (ref string, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		if ref, err = t.addInput(who, kind, "", words, "", true); err != nil {
			return err
		}
		if err := t.setAbout(ref, about); err != nil {
			return err
		}
		for _, m := range shown.FindAllStringSubmatch(words, -1) {
			if err := t.exec("UPDATE images SET ref = ? WHERE id = ? AND project_id = ? AND ref = '' AND by = ? AND by_kind = ?", ref, m[1], p.ID, who.Name, who.Kind); err != nil {
				return err
			}
		}
		if !look {
			return nil
		}
		num, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		if err := t.say(num, "", "look", ""); err != nil {
			return err
		}
		return t.note("handed over", ref, short(words), "")
	})
	return ref, err
}

// shown finds the pictures in a text: ![what it shows](image:12).
var shown = regexp.MustCompile(`!\[[^\]]*\]\(image:(\d{1,15})\)`)

// SetAbout says anew what an input belongs to.
func (s *Store) SetAbout(ctx context.Context, who Actor, p *Project, ref string, about About) error {
	return s.write(ctx, who, p, func(t *tx) error {
		_, words, err := t.input(ref)
		if err != nil {
			return err
		}
		if err := t.setAbout(ref, about); err != nil {
			return err
		}
		return t.note("edited", strings.ToUpper(ref), short(words), "")
	})
}

func (t *tx) setAbout(ref string, a About) error {
	n, err := ParseRef(t.project, ref)
	if err != nil {
		return err
	}
	var bad Problems
	var feature any
	if a.Feature != "" {
		if feature, err = t.feature(a.Feature); err != nil {
			bad, feature = append(bad, fmt.Sprintf("There is no feature %q.", a.Feature)), nil
		}
	}
	tags := []string{}
	for _, tag := range a.Tags {
		tag = strings.Join(strings.Fields(strings.ReplaceAll(tag, ",", " ")), " ")
		if tag == "" || slices.ContainsFunc(tags, func(x string) bool { return strings.EqualFold(x, tag) }) {
			continue
		}
		if len([]rune(tag)) > maxTag {
			bad = append(bad, fmt.Sprintf("A tag has up to %d letters: %q is longer.", maxTag, tag))
		}
		tags = append(tags, tag)
	}
	if len(tags) > maxTags {
		bad = append(bad, fmt.Sprintf("Up to %d tags.", maxTags))
	}
	links := []string{}
	for _, link := range a.Links {
		link = strings.TrimSpace(link)
		if u, err := url.Parse(link); err != nil || u.Host == "" || u.Scheme != "https" && u.Scheme != "http" || len(link) > 2000 {
			bad = append(bad, fmt.Sprintf("%q is no address: it begins with https:// or http://.", short(link)))
		} else if !slices.Contains(links, link) {
			links = append(links, link)
		}
	}
	refs, err := t.refs(a.Refs)
	var wrong Problems
	if errors.As(err, &wrong) {
		bad = append(bad, wrong...)
	} else if err != nil {
		return err
	}
	refs = slices.DeleteFunc(refs, func(r string) bool { return r == t.project.ref(n) })
	if len(links) > maxLinks || len(refs) > maxLinks {
		bad = append(bad, fmt.Sprintf("Up to %d links and %d linked entries.", maxLinks, maxLinks))
	}
	if len(bad) > 0 {
		return bad
	}
	var raw [3]string
	for i, v := range [][]string{tags, refs, links} {
		b, err := json.Marshal(v)
		if err != nil {
			return err
		}
		raw[i] = string(b)
	}
	return t.exec("UPDATE inputs SET feature_id = ?, tags = ?, refs = ?, links = ? WHERE project_id = ? AND num = ?", feature, raw[0], raw[1], raw[2], t.project.ID, n)
}

func (t *tx) addInput(by Actor, kind, feature, words, source string, trusted bool) (string, error) {
	words = strings.TrimSpace(words)
	if words == "" || len(words) > 50_000 {
		return "", problem("Write something, up to 50,000 characters.")
	}
	if kind != "idea" && kind != "feedback" {
		return "", problem("An input is an idea or feedback.")
	}
	var id any
	if feature != "" {
		f, err := t.feature(feature)
		if err != nil {
			return "", problem("There is no feature %q.", feature)
		}
		id = f
	}
	n, err := t.next()
	if err != nil {
		return "", err
	}
	ref := t.project.ref(n)
	if err := t.exec("INSERT INTO inputs (project_id, num, kind, feature_id, text, by, by_kind, created_at, source, trust) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		t.project.ID, n, kind, id, words, by.Name, by.Kind, t.now, source, trusted); err != nil {
		return "", err
	}
	return ref, t.note("said", ref, short(words), kind)
}

// input finds an input to work on. An agent does not touch what is held.
func (t *tx) input(ref string) (id int64, words string, err error) {
	n, err := ParseRef(t.project, ref)
	if err != nil {
		return 0, "", problem("%s is no input here.", ref)
	}
	known := false
	err = t.QueryRowContext(t.ctx, "SELECT id, text, trust FROM inputs WHERE project_id = ? AND num = ?", t.project.ID, n).Scan(&id, &words, &known)
	if noRows(err) {
		return 0, "", problem("%s is no input here.", ref)
	} else if err == nil && !known && t.who.Kind == Agent && t.project.AgentsAccept {
		return 0, "", problem("%s is held: someone the project does not know wrote it, and a person has to let it in first.", ref)
	}
	return id, words, err
}

func short(s string) string {
	s, _, _ = strings.Cut(strings.TrimSpace(s), "\n")
	if r := []rune(s); len(r) > 100 {
		return string(r[:99]) + "…"
	}
	return s
}

func (t *tx) closeInput(ref, state, outcome string, changes ...int64) error {
	id, words, err := t.input(ref)
	if err != nil {
		return err
	}
	closed := t.now
	if state == "new" {
		closed = 0
	}
	if err := t.exec("UPDATE inputs SET state = ?, outcome = CASE WHEN ? = '' AND ? <> 'new' THEN outcome ELSE ? END, closed_at = ? WHERE id = ?", state, outcome, state, outcome, closed, id); err != nil {
		return err
	}
	if t.who.Kind == Agent && state != "new" { // what it became is the answer
		if err := t.exec("UPDATE messages SET waits = 0 WHERE waits = 1 AND project_id = ? AND num = (SELECT num FROM inputs WHERE id = ?)", t.project.ID, id); err != nil {
			return err
		}
	}
	for _, c := range changes {
		if err := t.exec("INSERT OR IGNORE INTO input_changes VALUES (?, ?)", id, c); err != nil {
			return err
		}
		// The issue it was is the issue of the change: no second one is made, and the pull request closes it.
		if err := t.exec("INSERT OR IGNORE INTO links (change_id, kind, url, title, state) SELECT ?, CASE WHEN source LIKE '%/pull/%' THEN 'pr' ELSE 'issue' END, source, '', 'open' FROM inputs WHERE id = ? AND source <> ''", c, id); err != nil {
			return err
		}
	}
	return t.note(map[string]string{"new": "reopened", "done": "answered", "dismissed": "dismissed"}[state], strings.ToUpper(ref), short(words), outcome)
}

// CloseInput says what became of an input, or opens it again with the state new.
func (s *Store) CloseInput(ctx context.Context, who Actor, p *Project, ref, state, outcome string) error {
	if !slices.Contains([]string{"new", "done", "dismissed"}, state) {
		return problem("An input is new, done or dismissed.")
	}
	return s.write(ctx, who, p, func(t *tx) error { return t.closeInput(ref, state, outcome) })
}

// Finding is something wrong, missing or possible in what the project says.
type Finding struct {
	Ref      string   `json:"ref"`
	Kind     string   `json:"kind"`
	Severity string   `json:"severity"`
	Title    string   `json:"title"`
	Detail   string   `json:"detail"`
	Refs     []string `json:"refs"` // slugs of features and refs of changes
	State    string   `json:"state"`
	Outcome  string   `json:"outcome"`
	By       string   `json:"by"`
	ByKind   string   `json:"byKind"`
	Created  int64    `json:"created"`
}

// What a finding can be, and how much it matters.
var (
	FindingKinds = []string{"duplicate", "inconsistency", "gap", "opportunity", "question"}
	Severities   = []string{"high", "medium", "low"}
)

// Findings are a project's in a state, what matters most first.
func (s *Store) Findings(ctx context.Context, project int64, state string) ([]Finding, error) {
	return list(ctx, s.rd, func(r scanner) (Finding, error) {
		var f Finding
		var refs string
		if err := r.Scan(&f.Ref, &f.Kind, &f.Severity, &f.Title, &f.Detail, &refs, &f.State, &f.Outcome, &f.By, &f.ByKind, &f.Created); err != nil {
			return f, err
		}
		return f, json.Unmarshal([]byte(refs), &f.Refs)
	}, `SELECT p.key || '-' || i.num, i.kind, i.severity, i.title, i.detail, i.refs, i.state, i.outcome, i.by, i.by_kind, i.created_at FROM findings i JOIN projects p ON p.id = i.project_id
	  WHERE i.project_id = ? AND (? = '' OR i.state = ?) ORDER BY CASE i.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, i.id DESC LIMIT 1000`, project, state, state)
}

func (t *tx) addFinding(f Finding, print string) error {
	if !slices.Contains(FindingKinds, f.Kind) {
		return problem("The kind of a finding is one of %s, not “%s”.", strings.Join(FindingKinds, ", "), f.Kind)
	}
	if f.Severity == "" {
		f.Severity = "medium"
	}
	if !slices.Contains(Severities, f.Severity) {
		return problem("The severity is one of %s.", strings.Join(Severities, ", "))
	}
	if strings.TrimSpace(f.Title) == "" {
		return problem("A finding needs a title.")
	}
	if f.Refs == nil {
		f.Refs = []string{}
	}
	raw, err := json.Marshal(f.Refs)
	if err != nil {
		return err
	}
	n, err := t.next()
	if err != nil {
		return err
	}
	if err := t.exec("INSERT INTO findings (project_id, num, kind, severity, title, detail, refs, print, by, by_kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		t.project.ID, n, f.Kind, f.Severity, f.Title, f.Detail, string(raw), print, t.who.Name, t.who.Kind, t.now); err != nil {
		return err
	}
	if t.who.Kind == System {
		return nil // hundreds at once after an import; the list has them
	}
	return t.note("found", t.project.ref(n), f.Title, f.Kind)
}

// SettleFinding closes a finding, or opens it again.
func (s *Store) SettleFinding(ctx context.Context, who Actor, p *Project, ref, state, outcome string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		n, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		if state != "open" && state != "resolved" && state != "dismissed" {
			return problem("A finding is open, resolved or dismissed.")
		}
		title, err := one(text(t.QueryRowContext(ctx, "UPDATE findings SET state = ?, outcome = ?, closed_at = ? WHERE project_id = ? AND num = ? RETURNING title", state, outcome, t.now, p.ID, n)))
		if err != nil {
			return err
		}
		return t.note(state, p.ref(n), title, outcome)
	})
}

// Doc is a page of the project's documentation. Those about features are shown with them.
type Doc struct {
	Slug     string   `json:"slug"`
	Title    string   `json:"title"`
	Section  string   `json:"section"`
	Body     string   `json:"body,omitempty"`
	Features []string `json:"features"`
	Origin   string   `json:"origin,omitempty"`
	Updated  int64    `json:"updated"`
}

// Docs are the pages of a project, with their text or without.
func (s *Store) Docs(ctx context.Context, project int64, whole bool) ([]Doc, error) {
	return list(ctx, s.rd, scanDoc, "SELECT slug, title, section, CASE WHEN ? THEN body ELSE '' END, features, origin, updated_at FROM docs WHERE project_id = ? ORDER BY section = '', section COLLATE NOCASE, title COLLATE NOCASE", whole, project)
}

func scanDoc(r scanner) (Doc, error) {
	var d Doc
	var features string
	if err := r.Scan(&d.Slug, &d.Title, &d.Section, &d.Body, &features, &d.Origin, &d.Updated); err != nil {
		return d, err
	}
	return d, json.Unmarshal([]byte(features), &d.Features)
}

// Doc is one page.
func (s *Store) Doc(ctx context.Context, project int64, slug string) (Doc, error) {
	return one(scanDoc(s.rd.QueryRowContext(ctx, "SELECT slug, title, section, body, features, origin, updated_at FROM docs WHERE project_id = ? AND slug = ?", project, slug)))
}

func (t *tx) writeDoc(d Doc) error {
	if d.Title = strings.TrimSpace(d.Title); d.Title == "" {
		return problem("A page needs a title.")
	}
	if d.Slug == "" {
		d.Slug = Slug(d.Title)
	}
	if d.Slug == "" || d.Slug != Slug(d.Slug) {
		return problem("%q is not a slug: use lower-case letters, digits and dashes.", d.Slug)
	}
	if d.Features == nil {
		d.Features = []string{}
	}
	raw, err := json.Marshal(d.Features)
	if err != nil {
		return err
	}
	if err := t.exec(`INSERT INTO docs (project_id, slug, title, section, body, features, origin, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	  ON CONFLICT (project_id, slug) DO UPDATE SET title = excluded.title, section = excluded.section, body = excluded.body, features = excluded.features, origin = excluded.origin, updated_at = excluded.updated_at`,
		t.project.ID, d.Slug, d.Title, d.Section, d.Body, string(raw), d.Origin, t.now); err != nil {
		return err
	}
	return t.index("doc", d.Slug, []found{{"", d.Title, d.Body}})
}

// WriteDoc makes a page or replaces it.
func (s *Store) WriteDoc(ctx context.Context, who Actor, p *Project, d Doc) error {
	return s.write(ctx, who, p, func(t *tx) error {
		if err := t.writeDoc(d); err != nil {
			return err
		}
		return t.note("wrote", d.Slug, d.Title, "doc")
	})
}

// DeleteDoc removes a page.
func (s *Store) DeleteDoc(ctx context.Context, who Actor, p *Project, slug string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		if err := t.unindex("doc", slug); err != nil {
			return err
		}
		if err := t.exec("DELETE FROM docs WHERE project_id = ? AND slug = ?", p.ID, slug); err != nil {
			return err
		}
		return t.note("deleted", slug, slug, "doc")
	})
}
