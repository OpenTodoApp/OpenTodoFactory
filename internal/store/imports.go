package store

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Imported says what an import did.
type Imported struct {
	Features int      `json:"features"` // new or altered
	Changes  int      `json:"changes"`  // new
	Shipped  int      `json:"shipped"`  // found archived in the repository
	Docs     int      `json:"docs"`
	Notes    []string `json:"notes"`
	// Empty says that there was nothing to read.
	Empty bool `json:"empty,omitempty"`
}

func (i Imported) String() string {
	s := fmt.Sprintf("%d features new or altered, %d new changes, %d shipped, %d pages", i.Features, i.Changes, i.Shipped, i.Docs)
	for _, n := range i.Notes {
		s += "\n- " + n
	}
	return s
}

var archived = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2})-(.+)$`)

// theirs is a change as the repository has it.
type theirs struct {
	slug, proposal, design, tasks string
	deltas                        map[string][]spec.Delta
	shipped                       int64
}

// ImportName says what a file of a repository is to an import: its path below openspec/ or docs/, or "" for nothing.
func ImportName(name string) string {
	name = strings.TrimPrefix(path.Clean("/"+strings.ReplaceAll(name, "\\", "/")), "/")
	if !strings.HasSuffix(name, ".md") {
		return ""
	}
	if _, below, ok := strings.Cut("/"+name, "/openspec/"); ok {
		name = below
	}
	parts := strings.Split(name, "/")
	last := parts[len(parts)-1]
	switch parts[0] {
	case "specs":
		if len(parts) == 3 && last == "spec.md" {
			return name
		}
	case "changes":
		at := 1
		if len(parts) > 2 && parts[1] == "archive" {
			at = 2
		}
		switch rest := parts[min(at+1, len(parts)):]; {
		case len(rest) == 1 && (last == "proposal.md" || last == "design.md" || last == "tasks.md"):
			return name
		case len(rest) == 3 && rest[0] == "specs" && last == "spec.md":
			return name
		}
	case "docs":
		return name
	}
	return ""
}

// sortFiles tells the features, the pages and the changes of a repository apart.
func sortFiles(files map[string]string) (specs, docs map[string]string, changes map[string]*theirs) {
	specs, docs, changes = map[string]string{}, map[string]string{}, map[string]*theirs{}
	for name, body := range files {
		name = ImportName(name)
		parts := strings.Split(name, "/")
		switch parts[0] {
		case "specs":
			specs[parts[1]] = body
		case "docs":
			docs[name] = body
		case "changes":
			dir, rest := parts[1], parts[2:]
			var at int64
			if dir == "archive" {
				dir, rest = parts[2], parts[3:]
				at = 1
				if m := archived.FindStringSubmatch(dir); m != nil {
					if day, err := time.Parse(time.DateOnly, m[1]); err == nil {
						at, dir = day.Unix(), m[2]
					}
				}
			}
			key := fmt.Sprint(at > 0, dir)
			c := changes[key]
			if c == nil {
				c = &theirs{slug: dir, deltas: map[string][]spec.Delta{}}
				changes[key] = c
			}
			c.shipped = max(c.shipped, at)
			switch rest[0] {
			case "proposal.md":
				c.proposal = body
			case "design.md":
				c.design = body
			case "tasks.md":
				c.tasks = body
			case "specs":
				c.deltas[rest[1]] = spec.ParseDelta(body)
			}
		}
	}
	return specs, docs, changes
}

// Import takes in what a repository says: its OpenSpec folder and the pages of docs/ that name features. What the
// repository has under specs/ is what is built. Changes it archived are shipped; those Factory made and that are not
// there stay as they are.
func (s *Store) Import(ctx context.Context, who Actor, p *Project, files map[string]string) (out Imported, err error) {
	specs, docs, changes := sortFiles(files)
	if len(specs)+len(changes)+len(docs) == 0 {
		out.Empty = true
		return out, problem("There is nothing of OpenSpec here: no openspec/specs, openspec/changes or docs with Markdown files.")
	}
	order := slices.SortedFunc(maps.Values(changes), func(a, b *theirs) int {
		if (a.shipped > 0) != (b.shipped > 0) {
			if a.shipped > 0 {
				return -1
			}
			return 1
		}
		if a.shipped != b.shipped {
			return int(a.shipped - b.shipped)
		}
		return strings.Compare(a.slug, b.slug)
	})
	err = s.write(ctx, who, p, func(t *tx) error {
		// The features come first, for the changes to refer to, and what is built last, for it looks at what shipped.
		fresh := map[string]bool{}
		for _, slug := range slices.Sorted(maps.Keys(specs)) {
			if _, err := t.feature(slug); err != ErrNotFound {
				if err != nil {
					return err
				}
				if err := t.exec("UPDATE features SET title = ? WHERE project_id = ? AND slug = ? AND title = ?", titled(slug), p.ID, slug, plainly(slug)); err != nil {
					return err
				}
				continue
			}
			title := spec.ParseSpec(specs[slug]).Title
			if title == "" || title == slug {
				title = titled(slug)
			}
			if _, err := t.addFeature(slug, title, "openspec"); err != nil {
				return fmt.Errorf("specs/%s: %w", slug, err)
			}
			fresh[slug] = true
		}
		openThere := map[string]bool{}
		for _, c := range order {
			if c.shipped == 0 {
				openThere[c.slug] = true
			}
			if err := t.importChange(c, &out); err != nil {
				return fmt.Errorf("changes/%s: %w", c.slug, err)
			}
		}
		for _, slug := range slices.Sorted(maps.Keys(specs)) {
			did, err := t.importSpec(slug, spec.ParseSpec(specs[slug]))
			if err != nil {
				return fmt.Errorf("specs/%s: %w", slug, err)
			}
			if did || fresh[slug] {
				out.Features++
			}
		}
		if out.Features+out.Shipped > 0 {
			if err := t.prove(); err != nil {
				return err
			}
		}
		if len(specs) > 0 {
			if err := t.gone(specs, openThere, &out); err != nil {
				return err
			}
		}
		for _, name := range slices.Sorted(maps.Keys(docs)) {
			did, err := t.importDoc(name, docs[name])
			if err != nil {
				return err
			}
			if did {
				out.Docs++
			}
		}
		if err := t.exec("UPDATE projects SET synced_at = ? WHERE id = ?", t.now, p.ID); err != nil {
			return err
		}
		if out.Features+out.Changes+out.Shipped+out.Docs == 0 {
			return nil
		}
		return t.note("imported", "", p.Name, fmt.Sprintf("%d features, %d changes, %d shipped, %d docs", out.Features, out.Changes, out.Shipped, out.Docs))
	})
	return out, err
}

// titled makes a title of a slug: "time-sectors" is "Time sectors".
func titled(slug string) string {
	s := strings.ReplaceAll(slug, "-", " ")
	if s == "" {
		return s
	}
	words := strings.Fields(plainly(slug))
	for i, w := range words {
		if as, ok := spelled[strings.ToLower(w)]; ok {
			words[i] = as
		}
	}
	return strings.Join(words, " ")
}

// plainly is a slug as words, as titles were made before spelled.
func plainly(slug string) string {
	s := strings.ReplaceAll(slug, "-", " ")
	return strings.ToUpper(s[:1]) + s[1:]
}

// spelled are words that a slug cannot write as people do.
var spelled = map[string]string{"a2a": "A2A", "ai": "AI", "android": "Android", "api": "API", "apple": "Apple", "caldav": "CalDAV", "ci": "CI", "claude": "Claude", "cli": "CLI", "css": "CSS",
	"e2ee": "E2EE", "github": "GitHub", "html": "HTML", "http": "HTTP", "ical": "iCal", "ios": "iOS", "ip": "IP", "json": "JSON", "mcp": "MCP", "mfa": "MFA", "obsidian": "Obsidian", "oidc": "OIDC", "pdf": "PDF",
	"pwa": "PWA", "qr": "QR", "sql": "SQL", "sso": "SSO", "todoist": "Todoist", "ui": "UI", "url": "URL", "ux": "UX"}

// importSpec makes a feature what the repository says it is, except for the requirements a change made here shipped last:
// the repository does not know those until it archives the change.
func (t *tx) importSpec(slug string, in spec.Spec) (bool, error) {
	id, err := t.feature(slug)
	if err != nil {
		return false, err
	}
	ours, err := list(t.ctx, t, text, `SELECT name FROM (SELECT CASE d.op WHEN 'rename' THEN d.new_name ELSE d.name END AS name, c.origin, max(c.shipped_at * 1000000 + c.num)
	  FROM deltas d JOIN changes c ON c.id = d.change_id WHERE d.feature_id = ? AND c.stage = 'shipped' GROUP BY 1) WHERE origin = ''`, id)
	if err != nil {
		return false, err
	}
	want := []spec.Requirement{}
	for _, r := range in.Requirements {
		if !slices.Contains(ours, r.Name) {
			want = append(want, r)
		}
	}
	if len(ours) > 0 {
		k, err := t.keep(id)
		if err != nil {
			return false, err
		}
		for i, r := range k.Requirements {
			if slices.Contains(ours, r.Name) {
				want = slices.Insert(want, min(i, len(want)), r)
			}
		}
	}
	edit := FeatureEdit{Requirements: &want}
	if !strings.HasPrefix(in.Purpose, "TBD") && in.Purpose != "" {
		edit.Purpose = &in.Purpose
	}
	before := t.touched[id]
	err = t.editFeature(id, edit, "the repository changed")
	return t.touched[id] != before, err
}

// prove marks each built requirement with the change that shipped it last, by its pull request when it has one.
func (t *tx) prove() error {
	return t.exec(`UPDATE requirements SET evidence = coalesce((SELECT coalesce((SELECT url FROM links WHERE change_id = c.id AND kind IN ('pr','commit') ORDER BY kind = 'pr' DESC, id DESC LIMIT 1), ?1 || '-' || c.num)
	  FROM deltas d JOIN changes c ON c.id = d.change_id WHERE d.feature_id = requirements.feature_id AND c.stage = 'shipped'
	  AND ((d.op IN ('add','modify') AND d.name = requirements.name) OR (d.op = 'rename' AND d.new_name = requirements.name)) ORDER BY c.shipped_at DESC, c.num DESC LIMIT 1), evidence)
	  WHERE feature_id IN (SELECT id FROM features WHERE project_id = ?2)`, t.project.Key, t.project.ID)
}

// titleOf is what a proposal calls its change.
func titleOf(c *theirs) string {
	first, _, _ := strings.Cut(c.proposal, "\n")
	if _, name, ok := strings.Cut(first, ":"); ok && strings.HasPrefix(first, "# ") {
		if name = strings.TrimSpace(name); name != "" {
			return strings.ToUpper(name[:1]) + name[1:]
		}
	}
	return titled(c.slug)
}

func (t *tx) importChange(c *theirs, out *Imported) error {
	have, err := t.change(c.slug)
	fresh := err == ErrNotFound
	if err != nil && !fresh {
		return err
	}
	if !fresh && have.stage == Shipped {
		if c.shipped > 0 { // it shipped here first, and now the repository knows it too
			return t.exec("UPDATE changes SET origin = 'openspec' WHERE id = ? AND origin = ''", have.id)
		}
		return nil // history does not change
	}
	done, all := spec.Tasks(c.tasks)
	stage := Backlog
	switch {
	case c.shipped > 0:
		stage = Shipped
	case all > 0 && done == all:
		stage = Review
	case done > 0:
		stage = Building
	}
	if fresh {
		if have, err = t.addChange(c.slug, titleOf(c), stage, "openspec"); err != nil {
			return err
		}
	}
	if !fresh {
		if err := t.exec("UPDATE changes SET title = ? WHERE id = ? AND title = ?", titled(c.slug), have.id, plainly(c.slug)); err != nil {
			return err
		}
	}
	// A part that was altered here stays, and one the repository did not alter since it was last read is left alone.
	base := map[string]string{}
	if raw, err := text(t.QueryRowContext(t.ctx, "SELECT base FROM changes WHERE id = ?", have.id)); err != nil {
		return err
	} else if err := json.Unmarshal([]byte(raw), &base); err != nil {
		return err
	}
	takes := func(part, theirs, ours string) (take, moved bool) {
		was, now := base[part], fingerprint(theirs)
		base[part] = now
		return fresh || was != now && (ours == "" || was == fingerprint(ours)), was != "" && was != now
	}
	went := false // the work went on in the repository
	if c.proposal != "" || c.tasks != "" || len(c.deltas) > 0 {
		var ours struct{ why, design, tasks string }
		if err := t.QueryRowContext(t.ctx, "SELECT why, design, tasks FROM changes WHERE id = ?", have.id).Scan(&ours.why, &ours.design, &ours.tasks); err != nil {
			return err
		}
		why := strings.TrimSpace(spec.Section(c.proposal, "Why") + "\n\n" + prefixed("### What changes\n\n", spec.Section(c.proposal, "What Changes")))
		if why == "" {
			why = strings.TrimSpace(c.proposal)
		}
		set := func(column, value string) error {
			return t.exec("UPDATE changes SET "+column+" = ? WHERE id = ?", value, have.id)
		}
		if take, _ := takes("why", why, ours.why); take && why != "" {
			if err := set("why", why); err != nil {
				return err
			}
		}
		design, tasks := strings.TrimSpace(c.design), strings.TrimSpace(c.tasks)
		if take, _ := takes("design", design, ours.design); take && design != "" {
			if err := set("design", design); err != nil {
				return err
			}
		}
		take, moved := takes("tasks", tasks, ours.tasks)
		if err := set("repo_tasks", tasks); err != nil {
			return err
		}
		if !take && moved { // altered in both: ours, with what is done there
			tasks = spec.Tick(ours.tasks, tasks)
		} else if take { // the repository takes no tick away: the difference is shown
			tasks = spec.Keep(tasks, ours.tasks, "")
		}
		if went = moved; (take || moved) && tasks != "" {
			if err := set("tasks", tasks); err != nil {
				return err
			}
		}
	}
	replace := false
	if len(c.deltas) > 0 {
		theirs := ""
		for _, slug := range slices.Sorted(maps.Keys(c.deltas)) {
			for _, d := range c.deltas[slug] {
				theirs += strings.Join([]string{slug, d.Op, d.Name, d.NewName, d.Text}, "\x00") + "\x01"
			}
		}
		ours, err := list(t.ctx, t, text, "SELECT f.slug || char(0) || d.op || char(0) || d.name || char(0) || d.new_name || char(0) || d.text || char(1) FROM deltas d JOIN features f ON f.id = d.feature_id WHERE d.change_id = ? ORDER BY d.pos", have.id)
		if err != nil {
			return err
		}
		replace, _ = takes("requirements", theirs, strings.Join(ours, ""))
	}
	if raw, err := json.Marshal(base); err != nil {
		return err
	} else if err := t.exec("UPDATE changes SET base = ? WHERE id = ?", string(raw), have.id); err != nil {
		return err
	}
	if replace {
		if err := t.exec("DELETE FROM deltas WHERE change_id = ?", have.id); err != nil {
			return err
		}
		pos := 0
		for _, slug := range slices.Sorted(maps.Keys(c.deltas)) {
			id, err := t.feature(slug)
			if err == ErrNotFound {
				if c.shipped > 0 {
					continue // of a feature that is no more
				}
				if id, err = t.addFeature(slug, titled(slug), "openspec"); err == nil {
					err = t.exec("UPDATE features SET purpose = ? WHERE id = ?", purposeOf(slug, c.proposal), id)
				}
			}
			if err != nil {
				return err
			}
			for _, d := range c.deltas[slug] {
				if err := t.exec("INSERT INTO deltas (change_id, feature_id, pos, op, name, new_name, text) VALUES (?, ?, ?, ?, ?, ?, ?)", have.id, id, pos, d.Op, d.Name, d.NewName, d.Text); err != nil {
					return err
				}
				pos++
			}
		}
	}
	switch {
	case c.shipped > 0:
		if err := t.archivedNow(have, c.shipped); err != nil {
			return err
		}
		out.Shipped++
	case fresh:
		out.Changes++
	case went && slices.Index(Stages, stage) > slices.Index(Stages, have.stage) && have.stage != Proposed:
		// It never goes back by itself.
		if err := t.moveTo(&have, stage, ""); err != nil {
			return err
		}
	}
	return t.indexChange(have.id)
}

var capability = regexp.MustCompile("^\\s*[-*]\\s+`([a-z0-9-]+)`\\s*[:—-]\\s*(.+)$")

// purposeOf is what a proposal says of a capability it adds: "- `turns`: whose turn it is".
func purposeOf(slug, proposal string) string {
	for _, line := range strings.Split(proposal, "\n") {
		if m := capability.FindStringSubmatch(line); m != nil && m[1] == slug {
			return strings.ToUpper(m[2][:1]) + m[2][1:]
		}
	}
	return ""
}

func fingerprint(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:8])
}

func prefixed(before, s string) string {
	if s == "" {
		return ""
	}
	return before + s
}

// archivedNow ships a change the repository has archived. Its requirements are in specs/, so they are not applied.
func (t *tx) archivedNow(c row, at int64) error {
	if at <= 1 {
		at = t.now
	}
	if err := t.exec("UPDATE changes SET stage = 'shipped', origin = 'openspec', shipped_at = ?1, updated_at = ?1 WHERE id = ?2", at, c.id); err != nil {
		return err
	}
	return t.endWork(c.id)
}

// gone looks at what came from the repository and is not there any more.
func (t *tx) gone(specs map[string]string, openThere map[string]bool, out *Imported) error {
	have, err := list(t.ctx, t, text, "SELECT f.slug FROM features f WHERE f.project_id = ? AND f.origin = 'openspec' AND EXISTS (SELECT 1 FROM requirements WHERE feature_id = f.id)", t.project.ID)
	if err != nil {
		return err
	}
	for _, slug := range have {
		if _, ok := specs[slug]; !ok {
			out.Notes = append(out.Notes, "The feature "+slug+" is not in the repository's specs any more. It is still here: delete it, or bring it back there.")
		}
	}
	left, err := list(t.ctx, t, text, "SELECT slug FROM changes WHERE project_id = ? AND origin = 'openspec' AND stage IN "+open, t.project.ID)
	for _, slug := range left {
		if !openThere[slug] {
			out.Notes = append(out.Notes, "The change "+slug+" is neither open nor archived in the repository any more. It is still open here: drop it if it was given up.")
		}
	}
	return err
}

var frontLine = regexp.MustCompile(`^(title|section|specs):\s*(.*)$`)

// importDoc takes a page of docs/, with the title, the section and the features its front matter names.
func (t *tx) importDoc(name, md string) (bool, error) {
	d := Doc{Slug: Slug(strings.TrimSuffix(strings.TrimPrefix(name, "docs/"), ".md")), Origin: name, Features: []string{}}
	body := strings.ReplaceAll(md, "\r\n", "\n")
	if rest, ok := strings.CutPrefix(body, "---\n"); ok {
		if front, after, ok := strings.Cut(rest, "\n---\n"); ok {
			body = after
			for _, line := range strings.Split(front, "\n") {
				m := frontLine.FindStringSubmatch(line)
				if m == nil {
					continue
				}
				value := strings.Trim(strings.TrimSpace(m[2]), `"'`)
				switch m[1] {
				case "title":
					d.Title = value
				case "section":
					d.Section = value
				case "specs":
					for _, slug := range strings.Split(strings.Trim(value, "[]"), ",") {
						if slug = strings.Trim(strings.TrimSpace(slug), `"'`); slug != "" {
							d.Features = append(d.Features, slug)
						}
					}
				}
			}
		}
	}
	body = strings.TrimSpace(body)
	if first, rest, _ := strings.Cut(body, "\n"); strings.HasPrefix(first, "# ") {
		body = strings.TrimSpace(rest) // the title is shown above the page
		if d.Title == "" {
			d.Title = strings.TrimSpace(first[2:])
		}
	}
	if d.Title == "" {
		d.Title = titled(d.Slug)
	}
	if d.Body = body; d.Slug == "" {
		return false, nil
	}
	have, err := one(scanDoc(t.QueryRowContext(t.ctx, "SELECT slug, title, section, body, features, origin, updated_at FROM docs WHERE project_id = ? AND slug = ?", t.project.ID, d.Slug)))
	if err == nil && have.Title == d.Title && have.Body == d.Body && have.Section == d.Section && slices.Equal(have.Features, d.Features) {
		return false, nil
	}
	if err != nil && err != ErrNotFound {
		return false, err
	}
	return true, t.writeDoc(d)
}
