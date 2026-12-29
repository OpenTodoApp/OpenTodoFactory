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
}

// speaks notes the pictures of something that is read: of a change also those of what people asked for.
func (c *call) speaks(ref string, own []store.Image, said ...store.Input) {
	add := func(id int64, name string) {
		if !slices.ContainsFunc(c.shots, func(s shot) bool { return s.id == id }) {
			c.shots = append(c.shots, shot{id, name})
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
		for _, id := range i.Images {
			add(id, fmt.Sprintf("image %d, of %s", id, i.Ref))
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
		kind, body, err := c.Store.ImageBody(ctx, c.project.ID, s.id)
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

// sound says that a model can take a picture: its size can be read and is not too large. That of a WebP cannot be read here.
func sound(body []byte) bool {
	at, _, err := image.DecodeConfig(bytes.NewReader(body))
	return err == nil && at.Width <= maxSide && at.Height <= maxSide
}
