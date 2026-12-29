package store

import (
	"context"
	"slices"
	"strings"
)

// Which issues of the repository come into the inbox.
const (
	IssuesOff     = "off"
	IssuesTrusted = "trusted" // of people who may write to the repository, or are named in the project
	IssuesAll     = "all"
)

// What the server's own model does by itself with what comes in.
const (
	AutoOff     = "off"     // nothing: a person asks for it
	AutoDiscuss = "discuss" // it thinks along and waits for an answer
	AutoPropose = "propose" // it turns it into changes
)

// Issue is one of the repository's, with who wrote it.
type Issue struct {
	URL, Text, By string
	Feedback      bool
	Trusted       bool // the writer may write to the repository
	Closed        bool
	// Pull says that it is a pull request, Merged that it was taken in, Files what it does in the specs.
	Pull, Merged bool
	Files        map[string]string
}

// Trusts says whether a project counts someone on GitHub among its own.
func (p *Project) Trusts(login string) bool {
	return slices.ContainsFunc(strings.FieldsFunc(p.Trusted, func(r rune) bool { return r == ',' || r == ' ' || r == '\n' }),
		func(one string) bool { return strings.EqualFold(strings.TrimPrefix(one, "@"), login) })
}

// TakeIssues brings issues into the inbox, each once and as it was then: its writer can change it later, and a person may
// have let it in by what it said. One that is closed on GitHub before anybody dealt with it is dismissed.
func (s *Store) TakeIssues(ctx context.Context, who Actor, p *Project, all []Issue) error {
	if p.Issues == IssuesOff {
		return nil
	}
	at, err := s.Sources(ctx, p)
	if err != nil {
		return err
	}
	return s.takeIssues(ctx, who, p, all, at)
}

// TakePulls brings pull requests of people from outside into the inbox while they are open. One that brings a change in
// the specs becomes that change, proposed, before anybody merges it.
func (s *Store) TakePulls(ctx context.Context, who Actor, p *Project, all []Issue, at map[string]string) error {
	q := *p
	q.Issues = IssuesAll
	return s.takeIssues(ctx, who, &q, all, at)
}

// Sources are the issues and pull requests a project knows already, each with its input while that waits.
func (s *Store) Sources(ctx context.Context, p *Project) (map[string]string, error) {
	known, err := list(ctx, s.rd, func(r scanner) (k [2]string, err error) { err = r.Scan(&k[0], &k[1]); return },
		`SELECT source, CASE state WHEN 'new' THEN ?2 || '-' || num ELSE '' END FROM inputs WHERE project_id = ?1 AND source <> ''
		 UNION ALL SELECT l.url, '' FROM links l JOIN changes c ON c.id = l.change_id WHERE c.project_id = ?1 AND l.kind IN ('issue','pr')`, p.ID, p.Key)
	if err != nil {
		return nil, err
	}
	at := map[string]string{}
	for _, k := range known {
		at[k[0]] = at[k[0]] + k[1]
	}
	return at, nil
}

func (s *Store) takeIssues(ctx context.Context, who Actor, p *Project, all []Issue, at map[string]string) error {
	var fresh []Issue
	gone := map[string]string{}
	for _, i := range all {
		ref, have := at[i.URL]
		trusted := i.Trusted || p.Trusts(i.By)
		switch {
		case have && i.Closed && ref != "":
			gone[ref] = "Closed on GitHub."
			if i.Merged {
				gone[ref] = "Merged on GitHub."
			}
		case !have && !i.Closed && (trusted || p.Issues == IssuesAll):
			i.Trusted = trusted
			fresh = append(fresh, i)
		}
	}
	if len(fresh)+len(gone) == 0 {
		return nil
	}
	return s.write(ctx, who, p, func(t *tx) error {
		for _, i := range slices.Backward(fresh) { // the oldest first
			kind := "idea"
			if i.Feedback {
				kind = "feedback"
			}
			if len(i.Text) > 50_000 {
				i.Text = strings.ToValidUTF8(i.Text[:50_000], "")
			}
			by := Actor{Name: "@" + i.By, Kind: Human}
			ref, err := t.addInput(by, kind, "", i.Text, i.URL, i.Trusted)
			if err != nil {
				return err
			}
			if err := t.takeChanges(by, ref, i); err != nil {
				return err
			}
		}
		for ref, why := range gone {
			if err := t.closeInput(ref, "dismissed", why); err != nil {
				return err
			}
		}
		return nil
	})
}

// takeChanges makes proposed changes of what a pull request does in the specs. What is there already is left alone.
func (t *tx) takeChanges(by Actor, ref string, i Issue) error {
	_, _, changes := sortFiles(i.Files)
	for _, c := range changes {
		if c.shipped > 0 {
			continue
		}
		if _, err := t.change(c.slug); err != ErrNotFound {
			if err != nil {
				return err
			}
			continue
		}
		made, err := t.addChange(c.slug, titleOf(c), Proposed, "openspec")
		if err != nil {
			return err
		}
		if err := t.exec("UPDATE changes SET by = ?, by_kind = ? WHERE id = ?", by.Name, by.Kind, made.id); err != nil {
			return err
		}
		if err := t.importChange(c, &Imported{}); err != nil {
			return err
		}
		if err := t.closeInput(ref, "done", "", made.id); err != nil {
			return err
		}
		if err := t.note("proposed", t.project.ref(made.num), made.title, by.Name); err != nil {
			return err
		}
	}
	return nil
}

// LetIn is a person's yes to an input of someone the project does not know: agents may work with it from then on.
func (s *Store) LetIn(ctx context.Context, who Actor, p *Project, ref string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		n, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		words, err := one(text(t.QueryRowContext(ctx, "UPDATE inputs SET trust = 1 WHERE project_id = ? AND num = ? RETURNING text", p.ID, n)))
		if err != nil {
			return err
		}
		return t.note("let in", p.ref(n), short(words), "")
	})
}

// Note is a turn of the talk about an input, before it becomes work.
type Note struct {
	By     string `json:"by"`
	ByKind string `json:"byKind"`
	At     int64  `json:"at"`
	Text   string `json:"text"`
}

// Discuss adds to the talk about an input.
func (s *Store) Discuss(ctx context.Context, who Actor, p *Project, ref, words string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		if words = strings.TrimSpace(words); words == "" || len(words) > 50_000 {
			return problem("Write something, up to 50,000 characters.")
		}
		id, said, err := t.input(ref)
		if err != nil {
			return err
		}
		if err := t.exec("INSERT INTO notes (input_id, by, by_kind, at, text) VALUES (?, ?, ?, ?, ?)", id, who.Name, who.Kind, t.now, words); err != nil {
			return err
		}
		if who.Kind == Human { // the model may go on from here
			if err := t.exec("UPDATE inputs SET tended = 0 WHERE id = ?", id); err != nil {
				return err
			}
		}
		return t.note("discussed", strings.ToUpper(ref), short(said), short(words))
	})
}

// How much the model does by itself: what a day may cost has an end.
const (
	TendsADay   = 24
	tendAtOnce  = 10
	tendSettles = 60 // seconds an input is left alone: its writer may write a second one
)

// Tend picks the inputs that the model should deal with by itself now, and notes that it did. It returns none when the
// project does not want it, or had its share of the day. Only what trusted people said is among them.
func (s *Store) Tend(ctx context.Context, who Actor, p *Project) (refs []string, err error) {
	if p.Auto != AutoDiscuss && p.Auto != AutoPropose {
		return nil, nil
	}
	refs, err = list(ctx, s.rd, text, `SELECT ?2 || '-' || num FROM inputs WHERE project_id = ?1 AND state = 'new' AND trust = 1 AND tended = 0 AND created_at < ?3
	  AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.input_id = inputs.id AND n.at >= ?3)
	  AND (SELECT count(*) FROM events WHERE project_id = ?1 AND verb = 'tended' AND at > ?4) < ?5 ORDER BY id LIMIT ?6`,
		p.ID, p.Key, s.Now().Unix()-tendSettles, s.Now().Unix()-86400, TendsADay, tendAtOnce)
	if err != nil || len(refs) == 0 {
		return nil, err
	}
	return refs, s.write(ctx, who, p, func(t *tx) error {
		for _, ref := range refs {
			id, _, err := t.input(ref)
			if err != nil {
				return err
			}
			if err := t.exec("UPDATE inputs SET tended = 1 WHERE id = ?", id); err != nil {
				return err
			}
		}
		return t.note("tended", refs[0], strings.Join(refs, ", "), p.Auto)
	})
}

// Admin is a person in whose name the server works in a project.
func (s *Store) Admin(ctx context.Context, project int64) (int64, error) {
	var id int64
	return one(id, s.rd.QueryRowContext(ctx, "SELECT user_id FROM members WHERE project_id = ? AND role = 'admin' ORDER BY user_id LIMIT 1", project).Scan(&id))
}
