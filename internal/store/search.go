package store

import (
	"context"
	"strings"
	"unicode"
)

// found is a part the search can find: a requirement of a feature, or the whole thing when part is "".
type found struct{ part, title, body string }

func (t *tx) unindex(kind, ref string) error {
	return t.exec("DELETE FROM found WHERE project_id = ? AND kind = ? AND ref = ?", t.project.ID, kind, ref)
}

func (t *tx) index(kind, ref string, all []found) error {
	if err := t.unindex(kind, ref); err != nil {
		return err
	}
	for _, f := range all {
		id, err := t.insert("INSERT INTO found (project_id, kind, ref, part) VALUES (?, ?, ?, ?)", t.project.ID, kind, ref, f.part)
		if err != nil {
			return err
		}
		if err := t.exec("INSERT INTO words (rowid, title, body) VALUES (?, ?, ?)", id, f.title, f.body); err != nil {
			return err
		}
	}
	return nil
}

func (t *tx) indexFeature(id int64) error {
	var slug string
	if err := t.QueryRowContext(t.ctx, "SELECT slug FROM features WHERE id = ?", id).Scan(&slug); err != nil {
		if noRows(err) {
			return nil // deleted in the same write
		}
		return err
	}
	k, err := t.keep(id)
	if err != nil {
		return err
	}
	all := []found{{"", k.Title + " " + strings.ReplaceAll(slug, "-", " "), k.Purpose + "\n" + k.Doc}}
	for _, r := range k.Requirements {
		all = append(all, found{r.Name, r.Name, r.Text})
	}
	return t.index("feature", slug, all)
}

func (t *tx) indexChange(id int64) error {
	var num int64
	var title, why, design, stage string
	if err := t.QueryRowContext(t.ctx, "SELECT num, title, why, design, stage FROM changes WHERE id = ?", id).Scan(&num, &title, &why, &design, &stage); err != nil {
		return err
	}
	if stage == Shipped { // its requirements are found in the features
		return t.index("change", t.project.ref(num), []found{{"", title, why}})
	}
	all, err := list(t.ctx, t, func(r scanner) (f found, err error) { err = r.Scan(&f.part, &f.body); f.title = f.part; return },
		"SELECT name, text FROM deltas WHERE change_id = ? ORDER BY pos", id)
	if err != nil {
		return err
	}
	return t.index("change", t.project.ref(num), append([]found{{"", title, why + "\n" + design}}, all...))
}

// Hit is something the search found.
type Hit struct {
	Kind  string `json:"kind"` // feature, change or doc
	Ref   string `json:"ref"`
	Part  string `json:"part"` // the requirement, or ""
	Title string `json:"title"`
	Piece string `json:"piece"`
}

// Search finds features, requirements, changes and pages by their words, the best first. With any, one word is enough,
// which finds what is near a whole text rather than what a person typed.
func (s *Store) Search(ctx context.Context, project int64, words string, any bool, limit int) ([]Hit, error) {
	terms := strings.FieldsFunc(words, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	seen := map[string]bool{}
	var q []string
	for _, w := range terms {
		w = strings.ToLower(w)
		if seen[w] || (any && len([]rune(w)) < 4) || len(q) >= 60 {
			continue
		}
		seen[w] = true
		q = append(q, `"`+w+`"*`)
	}
	if len(q) == 0 {
		return []Hit{}, nil
	}
	glue := " AND "
	if any {
		glue = " OR "
	}
	return list(ctx, s.rd, func(r scanner) (h Hit, err error) {
		err = r.Scan(&h.Kind, &h.Ref, &h.Part, &h.Title, &h.Piece)
		return
	}, `SELECT f.kind, f.ref, f.part, words.title, snippet(words, 1, '', '', '…', 24) FROM words JOIN found f ON f.id = words.rowid
	  WHERE words MATCH ? AND f.project_id = ? ORDER BY bm25(words, 6, 1) LIMIT ?`, strings.Join(q, glue), project, limit)
}
