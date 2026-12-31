package store

import (
	"context"
	"regexp"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// What people said of tries is read from the record. An answer that was taken back is followed by this verb, and both stay.
const untried = "untried"

// saidOfTry is one answer to a try: note is the task it was about, or empty when it was about the whole change.
type saidOfTry struct {
	TriedBy
	id   int64
	note string
}

// Worked is a task that a person tried and found working.
type Worked struct {
	TriedBy
	Number, Text string
}

// triesOf are the answers of people to the tries of a change that count still, the oldest first.
func triesOf(ctx context.Context, q querier, project int64, ref string) ([]saidOfTry, error) {
	verb := ""
	all, err := list(ctx, q, func(r scanner) (x struct {
		saidOfTry
		verb string
	}, err error) {
		err = r.Scan(&x.id, &x.By, &x.At, &x.note, &verb)
		x.verb, x.Works = verb, verb == "tried"
		return x, err
	}, "SELECT id, by, at, note, verb FROM events WHERE project_id = ? AND ref = ? AND by_kind = 'human' AND verb IN ('tried','found wrong','untried') ORDER BY id", project, ref)
	var count []saidOfTry
	for _, x := range all {
		if x.verb != untried {
			count = append(count, x.saidOfTry)
		} else if len(count) > 0 {
			count = count[:len(count)-1]
		}
	}
	return count, err
}

// about says whether an answer was about this task: it was kept with its number, or with its words when it has none.
func (x saidOfTry) about(a spec.Ask) bool {
	if a.Number == "" {
		return x.note == a.Text
	}
	return x.note == a.Number || strings.HasPrefix(x.note, a.Number+" ")
}

func worked(tasks string, said []saidOfTry) (all []Worked) {
	for _, a := range spec.Answered(tasks) {
		for _, x := range slices.Backward(said) {
			if x.about(a) {
				if x.Works {
					all = append(all, Worked{x.TriedBy, a.Number, a.Text})
				}
				break
			}
		}
	}
	return all
}

// Untry takes back the last “It works” of a change. What was tried waits for a person again, and a released change stays
// released.
func (s *Store) Untry(ctx context.Context, who Actor, p *Project, ref string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		said, err := triesOf(ctx, t, p.ID, p.ref(c.num))
		if err != nil {
			return err
		}
		if len(said) == 0 || !said[len(said)-1].Works || c.stage == Dropped {
			return problem("There is no “It works” to take back here any more.")
		}
		last, before := said[len(said)-1], int64(0)
		if len(said) > 1 {
			before = said[len(said)-2].id
		}
		tasks, err := text(t.QueryRowContext(ctx, "SELECT tasks FROM changes WHERE id = ?", c.id))
		if err != nil {
			return err
		}
		if all := spec.Answered(tasks); slices.ContainsFunc(all, last.about) {
			a := all[slices.IndexFunc(all, last.about)]
			lines := strings.Split(tasks, "\n")
			lines[slices.Index(lines, a.Line)] = spec.Reopen(a.Line)
			if err := t.exec("UPDATE changes SET tasks = ?, updated_at = ? WHERE id = ?", strings.Join(lines, "\n"), t.now, c.id); err != nil {
				return err
			}
		} else {
			// It was about what is out: what was asked then is asked again.
			trial, err := text(t.QueryRowContext(ctx, "SELECT note FROM events WHERE project_id = ? AND ref = ? AND verb = 'to try' AND id > ? AND id < ? ORDER BY id DESC LIMIT 1", p.ID, p.ref(c.num), before, last.id))
			if err != nil && !noRows(err) {
				return err
			}
			if err := t.exec("UPDATE changes SET trial = iif(trial = '', ?, trial), updated_at = ? WHERE id = ?", strings.TrimSpace(trial), t.now, c.id); err != nil {
				return err
			}
		}
		return t.note(untried, p.ref(c.num), c.title, last.note)
	})
}

var (
	// asksPerson is a part of a note that wants something of a person.
	asksPerson = regexp.MustCompile(`\b(?:needed|needs?|has to|have to|must|please|still|left|remains?|open|waits?|waiting|to try|serve|devi|deve|manca|resta|da provare)\b`)
	sentences  = regexp.MustCompile(`[;!?\n]+|\.(?:\s|$)`)
	anyNumber  = regexp.MustCompile(`\d\.\d`)
	wantsTry   = regexp.MustCompile(`\bneeded from you\b.*\b(?:try|test)\b`)
)

// StillAsked are the tries that a note asks a person for, though one answered them already. A note that names no task means
// the last one, when none is open.
func (c *FullChange) StillAsked(note string) (all []Worked) {
	for _, part := range sentences.Split(strings.ToLower(note), -1) {
		for _, w := range c.Works {
			if w.Number == "" || !regexp.MustCompile(`(?:^|[^\d.])`+regexp.QuoteMeta(w.Number)+`(?:$|[^\d.])`).MatchString(part) {
				continue
			}
			if asksPerson.MatchString(part) && !strings.Contains(part, "nothing") && !slices.Contains(all, w) {
				all = append(all, w)
			}
		}
	}
	whole := strings.ToLower(note)
	if !anyNumber.MatchString(whole) && len(c.Works) > 0 && len(c.Asks) == 0 && wantsTry.MatchString(whole) && !strings.Contains(whole, "nothing needed") {
		all = append(all, slices.MaxFunc(c.Works, func(a, b Worked) int { return int(a.At - b.At) }))
	}
	return all
}
