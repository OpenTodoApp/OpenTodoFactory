package tools

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/gif" // so that their sizes can be read
	_ "image/jpeg"
	_ "image/png"
	"slices"
	"strings"

	_ "golang.org/x/image/webp"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// What one answer holds of pictures: more, larger or wider ones are refused by clients or by the model, and one that is
// refused can end the whole conversation.
const (
	maxPictures = 4
	maxBytes    = 3 << 20
	maxSide     = 8000
)

// Picture is one that comes with an answer.
type Picture struct {
	// Name says which it is and what it belongs to.
	Name string
	Type string
	Body []byte
}

// shot is a picture an answer speaks of.
type shot struct {
	id   int64
	name string
	// marks is the message whose points and lines are drawn in, 0 for the picture as it is.
	marks int64
}

// speaks notes the pictures of something that is read: of a change also those of what people asked for.
func (c *call) speaks(ref string, own []store.Image, said ...store.Input) {
	add := func(id int64, name string) {
		if !slices.ContainsFunc(c.shots, func(s shot) bool { return s.id == id }) {
			c.shots = append(c.shots, shot{id: id, name: name})
		}
	}
	for _, i := range own {
		name := fmt.Sprintf("image %d, of %s", i.ID, ref)
		for _, more := range []string{i.Kind, i.Label} {
			if more != "" {
				name += ", " + more
			}
		}
		add(i.ID, name)
	}
	for _, i := range said {
		if i.Held {
			continue
		}
		c.points(i.Ref, i.Notes)
		for _, id := range i.Images {
			add(id, fmt.Sprintf("image %d, of %s", id, i.Ref))
		}
	}
}

// points notes the pictures on which a person pointed at something and waits, before any other.
func (c *call) points(ref string, talk []store.Note) {
	n := 0
	for _, v := range talk {
		if v.Waits && v.Marks != nil && !slices.ContainsFunc(c.shots, func(s shot) bool { return s.marks == v.ID }) {
			c.shots = slices.Insert(c.shots, n, shot{v.Marks.Image, fmt.Sprintf("image %d, of %s, with what message %d points at drawn in", v.Marks.Image, ref, v.ID), v.ID})
			n++
		}
	}
}

// pictures are those the answer speaks of, as many as fit, and what to say about them.
func (c *call) pictures(ctx context.Context) (all []Picture, note string, err error) {
	if !c.Pictures || len(c.shots) == 0 {
		return nil, "", nil
	}
	size := 0
	var missing []string
	for _, s := range c.shots {
		if len(all) == maxPictures {
			missing = append(missing, s.name)
			continue
		}
		var kind string
		var body []byte
		if s.marks != 0 {
			_, kind, body, err = c.Marked(ctx, c.project.ID, s.marks)
			if errors.Is(err, errDraw) {
				s.name = fmt.Sprintf("image %d", s.id)
				s.marks = 0
			}
		}
		if s.marks == 0 {
			kind, body, err = c.Store.ImageBody(ctx, c.project.ID, s.id)
		}
		if errors.Is(err, store.ErrNotFound) {
			continue // removed meanwhile
		} else if err != nil {
			return nil, "", err
		}
		if size+len(body) > maxBytes || !sound(body) {
			missing = append(missing, s.name)
			continue
		}
		size += len(body)
		all = append(all, Picture{s.name, kind, body})
	}
	if len(missing) > 0 {
		note = "\n\n(Not in this answer: " + strings.Join(missing, "; ") + ". Get each with see_image, or read its entry alone.)"
	}
	return all, note, nil
}

// sound says that a model can take a picture: its size can be read and is not too large.
func sound(body []byte) bool {
	at, _, err := image.DecodeConfig(bytes.NewReader(body))
	return err == nil && at.Width <= maxSide && at.Height <= maxSide
}
