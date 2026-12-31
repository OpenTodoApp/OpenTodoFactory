package store

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

// Marks are what a person pointed at on a picture, or an agent's answers to that. The picture itself never changes.
type Marks struct {
	// Image is the picture that was marked; of an answer the new one, 0 without one.
	Image  int64   `json:"image,omitempty"`
	Points []Point `json:"points,omitempty"`
	// Strokes are drawn by hand: x, y, x, y and so on.
	Strokes [][]float64 `json:"strokes,omitempty"`
	// To is the message an answer is to, and Answers one for each of its points, in their order.
	To      int64    `json:"to,omitempty"`
	Answers []string `json:"answers,omitempty"`
}

// Point is a place on a picture with words. Places are parts of its size: 0, 0 is the top left, 1, 1 the bottom right.
type Point struct {
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Text string  `json:"text"`
}

// PointAnswer is what an agent says to one point, by its number from 1.
type PointAnswer struct {
	Point int    `json:"point"`
	Text  string `json:"text"`
}

const (
	maxPoints  = 20
	maxStrokes = 100
	maxDrawn   = 20_000 // numbers in all strokes
	maxWords   = 2000
)

func (m *Marks) check() error {
	var bad Problems
	if len(m.Points) == 0 || len(m.Points) > maxPoints {
		bad = append(bad, fmt.Sprintf("Put 1 to %d points on the picture.", maxPoints))
	}
	on := func(v float64) bool { return v >= 0 && v <= 1 }
	for i := range m.Points {
		p := &m.Points[i]
		p.Text = strings.Join(strings.Fields(p.Text), " ")
		if !on(p.X) || !on(p.Y) {
			bad = append(bad, fmt.Sprintf("Point %d is not on the picture.", i+1))
		}
		if p.Text == "" || len(p.Text) > maxWords {
			bad = append(bad, fmt.Sprintf("Say something at point %d, up to %d characters.", i+1, maxWords))
		}
	}
	drawn := 0
	for _, s := range m.Strokes {
		drawn += len(s)
		if len(s) < 4 || len(s)%2 != 0 || slices.ContainsFunc(s, func(v float64) bool { return !on(v) }) {
			bad = append(bad, "A line that was drawn is not on the picture.")
			break
		}
	}
	if len(m.Strokes) > maxStrokes || drawn > maxDrawn {
		bad = append(bad, "Too much is drawn on the picture.")
	}
	if len(bad) > 0 {
		return bad
	}
	return nil
}

func numbered(all []string) string {
	var b strings.Builder
	for i, s := range all {
		fmt.Fprintf(&b, "%d. %s\n", i+1, s)
	}
	return strings.TrimSpace(b.String())
}

// Mark sends the points and lines a person put on a picture of an idea, feedback or a change. It waits for an agent like
// any message. It answers with what the picture belongs to.
func (s *Store) Mark(ctx context.Context, who Actor, p *Project, m Marks) (ref string, err error) {
	if who.Kind != Human {
		return "", problem("Only a person marks a picture.")
	}
	m.To, m.Answers = 0, nil
	if err := m.check(); err != nil {
		return "", err
	}
	var words []string
	for _, x := range m.Points {
		words = append(words, x.Text)
	}
	err = s.write(ctx, who, p, func(t *tx) error {
		if _, err := one(m.Image, t.QueryRowContext(ctx, "SELECT ref FROM images WHERE project_id = ? AND id = ?", p.ID, m.Image).Scan(&ref)); err != nil {
			return err
		}
		if _, err := ParseRef(p, ref); err != nil {
			return problem("Only a picture of an idea, feedback or a change can be marked.")
		}
		return t.discuss([]string{ref}, numbered(words), "", &m)
	})
	return ref, err
}

// Marks are those of one message of a person.
func (s *Store) Marks(ctx context.Context, project, message int64) (*Marks, error) {
	var raw string
	var m *Marks
	if _, err := one(message, s.rd.QueryRowContext(ctx, "SELECT marks FROM messages WHERE project_id = ? AND id = ? AND by_kind = 'human' AND marks <> 'null'", project, message).Scan(&raw)); err != nil {
		return nil, err
	}
	err := json.Unmarshal([]byte(raw), &m)
	return m, err
}

// marked are the messages under a number that point at a picture, the oldest first; only those that wait, or all.
func (t *tx) marked(num int64, waits bool) ([]Note, error) {
	return list(t.ctx, t, func(r scanner) (n Note, err error) {
		var raw string
		if err = r.Scan(&n.ID, &n.Waits, &raw); err == nil {
			err = json.Unmarshal([]byte(raw), &n.Marks)
		}
		return
	}, "SELECT id, waits, marks FROM messages WHERE project_id = ? AND num = ? AND by_kind = 'human' AND marks <> 'null' AND (waits = 1 OR NOT ?) ORDER BY id", t.project.ID, num, waits)
}

// unanswered refuses an answer that leaves points of a person without one.
func (t *tx) unanswered(num int64) error {
	all, err := t.marked(num, true)
	if err != nil || len(all) == 0 {
		return err
	}
	var bad Problems
	for _, n := range all {
		bad = append(bad, fmt.Sprintf("Message %d has %d points on image %d. Answer each by its number: “to” %d, and “answers” with point and text. What you do not understand is answered with a question.", n.ID, len(n.Marks.Points), n.Marks.Image, n.ID))
	}
	return bad
}

// AnswerMarks answers each point a person put on a picture, with a new picture when there is one. Without to it is the
// message that waits. It says everything that is wrong at once.
func (s *Store) AnswerMarks(ctx context.Context, who Actor, p *Project, ref, words, then string, to, picture int64, answers []PointAnswer) error {
	return s.write(ctx, who, p, func(t *tx) error {
		num, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		all, err := t.marked(num, false)
		if err != nil {
			return err
		}
		if len(all) == 0 {
			return problem("Nobody pointed at a picture of %s: leave out “answers”, “image” and “to”.", ref)
		}
		waiting := slices.DeleteFunc(slices.Clone(all), func(n Note) bool { return !n.Waits })
		at := all[len(all)-1]
		switch {
		case to != 0:
			i := slices.IndexFunc(all, func(n Note) bool { return n.ID == to })
			if i < 0 {
				return problem("Message %d under %s does not point at a picture.", to, ref)
			}
			at = all[i]
		case len(waiting) > 1:
			return t.unanswered(num)
		case len(waiting) == 1:
			at = waiting[0]
		}
		var bad Problems
		said := make([]string, len(at.Marks.Points))
		for _, a := range answers {
			text := strings.Join(strings.Fields(a.Text), " ")
			switch {
			case a.Point < 1 || a.Point > len(said):
				bad = append(bad, fmt.Sprintf("Message %d has no point %d.", at.ID, a.Point))
			case text == "" || len(text) > maxWords:
				bad = append(bad, fmt.Sprintf("The answer to point %d has 1 to %d characters.", a.Point, maxWords))
			case said[a.Point-1] != "":
				bad = append(bad, fmt.Sprintf("Point %d has two answers.", a.Point))
			default:
				said[a.Point-1] = text
			}
		}
		for i, x := range said {
			if x == "" && !slices.ContainsFunc(answers, func(a PointAnswer) bool { return a.Point == i+1 }) {
				bad = append(bad, fmt.Sprintf("Point %d has no answer: “%s”", i+1, at.Marks.Points[i].Text))
			}
		}
		if picture != 0 {
			var there bool
			if err := t.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM images WHERE project_id = ? AND id = ? AND ref = ?)", p.ID, picture, p.ref(num)).Scan(&there); err != nil {
				return err
			}
			if !there {
				bad = append(bad, fmt.Sprintf("Image %d is no picture of %s. Add the new one with add_image.", picture, ref))
			} else if picture == at.Marks.Image {
				bad = append(bad, fmt.Sprintf("Image %d is the one that was marked. Add the new one with add_image, or leave out “image”.", picture))
			}
		}
		if len(bad) > 0 {
			return bad
		}
		words = strings.TrimSpace(strings.TrimSpace(words) + "\n\n" + numbered(said))
		return t.discuss([]string{ref}, words, then, &Marks{Image: picture, To: at.ID, Answers: said})
	})
}
