package store

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"unicode/utf8"
)

// Understood is one thing an agent understood of what a person wrote.
type Understood struct {
	Text string `json:"text"`
	// Answers are what a person can press where it is unclear; none where the agent is sure.
	Answers []string `json:"answers,omitempty"`
	Answer  string   `json:"answer,omitempty"`
	// Wrong is what a person says it is instead, and Said the message that tells it to the agents.
	Wrong string `json:"wrong,omitempty"`
	Said  int64  `json:"said,omitempty"`
}

func (p Understood) unclear() bool { return len(p.Answers) > 0 && p.Answer == "" && p.Wrong == "" }

func pointProblems(points []Understood) (bad Problems) {
	if len(points) > 8 {
		bad = append(bad, "At most 8 points: say only what could be read in another way.")
	}
	for _, p := range points {
		if n := utf8.RuneCountInString(p.Text); n == 0 || n > 200 || strings.Contains(p.Text, "\n") {
			bad = append(bad, "Each point is one line of up to 200 characters, not “"+short(p.Text)+"”.")
		}
		if n := len(p.Answers); n == 1 || n > 4 {
			bad = append(bad, "“"+short(p.Text)+"” is unclear: give two to four answers, or none when you are sure.")
		}
		for i, a := range p.Answers {
			if n := utf8.RuneCountInString(a); n == 0 || n > 60 || slices.Contains(p.Answers[:i], a) {
				bad = append(bad, "The answers of “"+short(p.Text)+"” are different from each other, each with up to 60 characters.")
				break
			}
		}
	}
	return bad
}

// SayBack answers an entry with what the agent understood of it. A person sets it right before they say yes, so there is
// nothing to say back once they did.
func (s *Store) SayBack(ctx context.Context, who Actor, p *Project, ref, words string, points []Understood) error {
	for i := range points {
		points[i] = Understood{Text: strings.TrimSpace(points[i].Text), Answers: points[i].Answers}
		for j, a := range points[i].Answers {
			points[i].Answers[j] = strings.TrimSpace(a)
		}
	}
	bad := pointProblems(points)
	if words = strings.TrimSpace(words); words == "" || len(words) > 50_000 {
		bad = append(bad, "Write a sentence to go with the points, up to 50,000 characters.")
	}
	if len(bad) > 0 {
		return bad
	}
	return s.write(ctx, who, p, func(t *tx) error {
		num, title, err := t.undecided(ref)
		if err != nil {
			return err
		}
		var yes bool
		if err := t.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM messages WHERE project_id = ? AND num = ? AND wish = 'go' AND waits = 1)", p.ID, num).Scan(&yes); err != nil {
			return err
		} else if yes {
			return problem("A person pressed “Build it” for %s. That is their yes: build it, and say nothing back.", ref)
		}
		if err := t.unanswered(num); err != nil {
			return err
		}
		_, before, err := t.points(num)
		if err != nil {
			return err
		}
		for i, x := range points { // what was answered already is not asked again
			for _, b := range before {
				if b.Text == x.Text && slices.Contains(x.Answers, b.Answer) {
					points[i].Answer = b.Answer
				}
			}
		}
		id, err := t.sayAt(num, words, "", "", nil)
		if err != nil {
			return err
		}
		if err := t.setPoints(id, points); err != nil {
			return err
		}
		return t.note("discussed", p.ref(num), title, short(words))
	})
}

// SetRight answers a point of the last message of an agent that has some: with one of its answers, or with words that say
// what it is instead. Words wait for an agent; an answer needs none.
func (s *Store) SetRight(ctx context.Context, who Actor, p *Project, message int64, n int, answer, words string) (ref string, err error) {
	return ref, s.write(ctx, who, p, func(t *tx) error {
		if who.Kind != Human {
			return problem("Only a person says whether it was understood.")
		}
		var num int64
		if err := t.QueryRowContext(ctx, "SELECT num FROM messages WHERE id = ? AND project_id = ? AND points <> ''", message, p.ID).Scan(&num); noRows(err) {
			return ErrNotFound
		} else if err != nil {
			return err
		}
		ref = p.ref(num)
		_, title, err := t.undecided(ref)
		if err != nil {
			return err
		}
		last, points, err := t.points(num)
		if err != nil {
			return err
		}
		if last != message || n < 0 || n >= len(points) {
			return problem("An agent has written it anew. Look at what it says now.")
		}
		x := &points[n]
		words = strings.TrimSpace(words)
		switch {
		case words != "" && len(words) <= 50_000:
			if x.Said, err = t.sayAt(num, "> "+x.Text+"\n\n"+words, "", "", nil); err != nil {
				return err
			}
			x.Answer, x.Wrong = "", words
			if err := t.exec("UPDATE inputs SET tended = 0 WHERE project_id = ? AND num = ?", p.ID, num); err != nil {
				return err
			}
			if err := t.note("discussed", ref, title, short(words)); err != nil {
				return err
			}
		case words == "" && slices.Contains(x.Answers, answer) && x.Said == 0:
			x.Answer = answer
		default:
			return problem("Choose one of its answers, or write what it is instead.")
		}
		return t.setPoints(message, points)
	})
}

// undecided finds an entry that has no yes yet.
func (t *tx) undecided(ref string) (num int64, title string, err error) {
	if num, err = ParseRef(t.project, ref); err != nil {
		return 0, "", err
	}
	c, err := t.change(ref)
	if err == nil {
		if c.stage != Proposed && c.stage != Backlog {
			return 0, "", problem("%s is %s: there is no yes to wait for. Build it as it says, or ask.", ref, c.stage)
		}
		return num, c.title, nil
	} else if err != ErrNotFound {
		return 0, "", err
	}
	id, said, err := t.input(ref)
	if err != nil {
		return 0, "", err
	}
	state, err := text(t.QueryRowContext(t.ctx, "SELECT state FROM inputs WHERE id = ?", id))
	if err == nil && state != "new" {
		err = problem("%s is closed.", ref)
	}
	return num, short(said), err
}

// understood refuses a yes while something about an entry is unclear, or a correction waits for the agent.
func (t *tx) understood(num int64) error {
	_, points, err := t.points(num)
	if err != nil {
		return err
	}
	for _, x := range points {
		var waits bool
		if err := t.QueryRowContext(t.ctx, "SELECT EXISTS (SELECT 1 FROM messages WHERE id = ? AND waits = 1)", x.Said).Scan(&waits); err != nil {
			return err
		}
		if waits {
			return problem("%s: an agent has not answered your correction yet.", t.project.ref(num))
		} else if x.unclear() {
			return problem("%s: answer first what is unclear: %s", t.project.ref(num), x.Text)
		}
	}
	return nil
}

// points are those of the last message that has some.
func (t *tx) points(num int64) (message int64, all []Understood, err error) {
	var raw string
	err = t.QueryRowContext(t.ctx, "SELECT id, points FROM messages WHERE project_id = ? AND num = ? AND points <> '' ORDER BY id DESC LIMIT 1", t.project.ID, num).Scan(&message, &raw)
	if noRows(err) {
		return 0, nil, nil
	} else if err != nil {
		return 0, nil, err
	}
	return message, all, json.Unmarshal([]byte(raw), &all)
}

func (t *tx) setPoints(message int64, all []Understood) error {
	raw, err := json.Marshal(all)
	if err != nil {
		return err
	}
	return t.exec("UPDATE messages SET points = ? WHERE id = ?", string(raw), message)
}
