package store

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"time"
)

// Image is a picture of a change, an idea or a feature: how it was, how it is, or one way it could be.
type Image struct {
	ID      int64  `json:"id"`
	Ref     string `json:"ref"`
	Kind    string `json:"kind"` // before, after, variant or ""
	Label   string `json:"label"`
	By      string `json:"by"`
	ByKind  string `json:"byKind"`
	Created int64  `json:"created"`
}

// MaxImage is the largest picture, in bytes; maxImages how many one thing has.
const (
	MaxImage  = 8 << 20
	maxImages = 30
	// Pictures of a text that is not kept yet belong to nothing: so many may, and for so long.
	maxLoose   = 300
	looseLives = 30 * 24 * time.Hour
)

// ImageKinds are what a picture can show.
var ImageKinds = []string{"", "before", "after", "variant"}

// Images are the pictures of one thing.
func (s *Store) Images(ctx context.Context, project int64, ref string) ([]Image, error) {
	return list(ctx, s.rd, func(r scanner) (i Image, err error) {
		err = r.Scan(&i.ID, &i.Ref, &i.Kind, &i.Label, &i.By, &i.ByKind, &i.Created)
		return
	}, "SELECT id, ref, kind, label, by, by_kind, created_at FROM images WHERE project_id = ? AND ref = ? ORDER BY CASE kind WHEN 'before' THEN 0 WHEN 'after' THEN 1 ELSE 2 END, id", project, ref)
}

// ImageBody is a picture itself, and its type.
func (s *Store) ImageBody(ctx context.Context, project, id int64) (kind string, body []byte, err error) {
	_, err = one(id, s.rd.QueryRowContext(ctx, "SELECT type, body FROM images WHERE project_id = ? AND id = ?", project, id).Scan(&kind, &body))
	return kind, body, err
}

// CheckImage says whether a picture could be added, before its bytes are there.
func (s *Store) CheckImage(ctx context.Context, who Actor, p *Project, i Image) error {
	err := s.write(ctx, who, p, func(t *tx) error {
		if _, err := t.imageOf(i); err != nil {
			return err
		}
		return errDry
	})
	if err == errDry {
		return nil
	}
	return err
}

type dry struct{}

func (dry) Error() string { return "nothing was to be written" }

var errDry error = dry{}

func (t *tx) imageOf(i Image) (string, error) {
	if !slices.Contains(ImageKinds, i.Kind) {
		return "", problem("The kind of a picture is before, after, variant or nothing.")
	}
	if i.Ref == "" && t.who.Kind == Human { // shown in a text that is still being written
		if err := t.exec("DELETE FROM images WHERE project_id = ? AND ref = '' AND created_at < ?", t.project.ID, t.now-int64(looseLives.Seconds())); err != nil {
			return "", err
		}
		var n int
		if err := t.QueryRowContext(t.ctx, "SELECT count(*) FROM images WHERE project_id = ? AND ref = ''", t.project.ID).Scan(&n); err != nil {
			return "", err
		} else if n >= maxLoose {
			return "", problem("Too many pictures belong to texts that were never added.")
		}
		return "", nil
	}
	refs, err := t.refs([]string{i.Ref})
	if err != nil {
		return "", err
	}
	var n int
	if err := t.QueryRowContext(t.ctx, "SELECT count(*) FROM images WHERE project_id = ? AND ref = ?", t.project.ID, refs[0]).Scan(&n); err != nil {
		return "", err
	} else if n >= maxImages {
		return "", problem("%s has %d pictures already.", refs[0], n)
	}
	return refs[0], nil
}

// AddImage keeps a picture. What it is, is read from its bytes; an SVG can hold a script and is refused.
func (s *Store) AddImage(ctx context.Context, who Actor, p *Project, i Image, body []byte) (id int64, err error) {
	kind := http.DetectContentType(body)
	if !slices.Contains([]string{"image/png", "image/jpeg", "image/webp", "image/gif"}, kind) {
		return 0, problem("That is no PNG, JPEG, WebP or GIF.")
	}
	if len(body) > MaxImage {
		return 0, problem("A picture is up to 8 MB.")
	}
	err = s.write(ctx, who, p, func(t *tx) error {
		ref, err := t.imageOf(i)
		if err != nil {
			return err
		}
		i.Label = short(strings.TrimSpace(i.Label))
		id, err = t.insert("INSERT INTO images (project_id, ref, kind, label, type, body, by, by_kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", p.ID, ref, i.Kind, i.Label, kind, body, who.Name, who.Kind, t.now)
		if err != nil {
			return err
		}
		if ref == "" {
			return nil
		}
		return t.note("pictured", ref, i.Label, i.Kind)
	})
	return id, err
}

// DeleteImage removes a picture.
func (s *Store) DeleteImage(ctx context.Context, who Actor, p *Project, id int64) error {
	return s.write(ctx, who, p, func(t *tx) error {
		return t.exec("DELETE FROM images WHERE project_id = ? AND id = ?", p.ID, id)
	})
}
