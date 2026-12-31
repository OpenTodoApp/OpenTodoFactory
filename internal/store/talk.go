package store

import (
	"context"
	"encoding/json"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Note is a message of the talk under an input or a change.
type Note struct {
	ID     int64  `json:"id"`
	By     string `json:"by"`
	ByKind string `json:"byKind"`
	At     int64  `json:"at"`
	Text   string `json:"text"`
	// Wish is what a person pressed: go (build it), look (look into it first) or note (no agent is needed).
	Wish string `json:"wish"`
	// Waits says that a person wrote it and no agent answered yet; Read and ReadBy when and by whom it was seen.
	Waits  bool   `json:"waits"`
	Read   int64  `json:"read"`
	ReadBy string `json:"readBy"`
	// Marks are the places on a picture it is about, or the answers to them; nil for most.
	Marks *Marks `json:"marks"`
	// Points are what an agent understood, one by one.
	Points []Understood `json:"points"`
	// Calm says that an agent needs nothing from the person: it does not wait for them.
	Calm bool `json:"calm"`
}

// calm is how an agent begins when a person has nothing to do.
const calm = "nothing needed from you"

func isCalm(words string) bool {
	return len(words) >= len(calm) && strings.EqualFold(words[:len(calm)], calm)
}

// outcome is what became of an entry, from the answer that closes it.
func outcome(words string) string {
	if isCalm(words) {
		if rest := strings.TrimLeft(words[len(calm):], " .:,;!\n"); rest != "" {
			words = rest
		}
	}
	return short(words)
}

// talkOf is the talk under the number of a table's row, as JSON.
func talkOf(row string) string {
	return `(SELECT json_group_array(json_object('id', n.id, 'by', n.by, 'byKind', n.by_kind, 'at', n.at, 'text', n.text, 'wish', n.wish, 'waits', json(iif(n.waits, 'true', 'false')), 'read', n.read_at, 'readBy', n.read_by, 'marks', json(n.marks), 'points', json(iif(n.points = '', '[]', n.points)), 'calm', json(iif(n.calm, 'true', 'false'))) ORDER BY n.id)
	  FROM messages n WHERE n.project_id = ` + row + `.project_id AND n.num = ` + row + `.num)`
}

// Discuss adds to the talk about inputs or changes. What a person writes waits for an agent; what an agent writes answers
// what waited. A person may also hand them over: go is their yes to building it, and puts it first in line; look asks for
// a look before that. Those need no words. An agent may say what comes of its answer: close, when what was asked is done, or
// nothing, when the person has nothing to do. What a person writes under a closed input opens it again.
func (s *Store) Discuss(ctx context.Context, who Actor, p *Project, refs []string, words, wish string) error {
	return s.write(ctx, who, p, func(t *tx) error { return t.discuss(refs, words, wish, nil) })
}

func (t *tx) discuss(refs []string, words, wish string, marks *Marks) error {
	ctx, who, p := t.ctx, t.who, t.project
	then := ""
	if who.Kind == Agent && (wish == "close" || wish == "nothing") {
		then, wish = wish, ""
	}
	if !slices.Contains([]string{"", "go", "look", "note"}, wish) || wish != "" && who.Kind != Human {
		return problem("Say go, look, note or nothing.")
	}
	handed := wish == "go" || wish == "look"
	if words = strings.TrimSpace(words); words == "" && !handed || len(words) > 50_000 {
		return problem("Write something, up to 50,000 characters.")
	}
	if at := spec.Unlinked(words); at != "" && who.Kind == Agent {
		return problem("%s", spec.WholeAddress(at))
	}
	var going []row
	for _, ref := range refs {
		num, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		if wish == "go" {
			if err := t.understood(num); err != nil {
				return err
			}
		}
		if handed { // once is enough
			if err := t.exec("DELETE FROM messages WHERE project_id = ? AND num = ? AND by_kind = 'human' AND by = ? AND waits = 1 AND wish IN ('go','look') AND text = ''", p.ID, num, who.Name); err != nil {
				return err
			}
		}
		title, was := "", ""
		c, err := t.change(ref)
		if err == nil {
			title = c.title
			if then == "close" {
				return problem("%s is a change: move it with set_pipeline or report_work. Only an idea or feedback closes with an answer.", ref)
			}
			if handed && (c.stage == Shipped || c.stage == Dropped) {
				return problem("%s is %s: there is nothing to build.", ref, c.stage)
			}
			if wish == "go" && (c.stage == Proposed || c.stage == Backlog) {
				was = c.stage
				if err := t.moveTo(&c, Next, ""); err != nil {
					return err
				}
			}
			if wish == "go" && c.stage == Next {
				going = append(going, c)
			}
		} else if err != ErrNotFound {
			return err
		} else {
			id, said, err := t.input(ref)
			if err != nil {
				return err
			}
			title = short(said)
			if who.Kind == Human {
				var state string
				if err := t.QueryRowContext(ctx, "SELECT state FROM inputs WHERE id = ?", id).Scan(&state); err != nil {
					return err
				}
				if handed && state != "new" {
					return problem("%s is closed. Open it again first.", ref)
				}
				if state != "new" && wish != "note" {
					if err := t.closeInput(ref, "new", ""); err != nil {
						return err
					}
				}
				// The model may go on from here, and what a person of the project hands over is let in.
				if err := t.exec("UPDATE inputs SET tended = 0, trust = CASE WHEN ? THEN 1 ELSE trust END WHERE id = ?", handed, id); err != nil {
					return err
				}
			}
		}
		if who.Kind == Agent && marks == nil {
			if err := t.unanswered(num); err != nil {
				return err
			}
		}
		id, err := t.sayAt(num, words, wish, was, marks)
		if err != nil {
			return err
		}
		if who.Kind == Agent && (then != "" || isCalm(words)) {
			if err := t.exec("UPDATE messages SET calm = 1 WHERE id = ?", id); err != nil {
				return err
			}
		}
		if then == "close" {
			if err := t.open(num, ref); err != nil {
				return err
			}
			if err := t.closeInput(ref, "done", outcome(words)); err != nil {
				return err
			}
			continue
		}
		if c.words && c.stage == Shipped && was != "" && words == "" { // done with the yes
			if err := t.answered(num); err != nil {
				return err
			}
		}
		verb := "discussed"
		if handed {
			verb = "handed over"
		}
		if err := t.note(verb, p.ref(num), title, short(words)); err != nil {
			return err
		}
	}
	return t.order(going, "start")
}

// open says why an input cannot be closed by an agent: something in it still waits for a person.
func (t *tx) open(num int64, ref string) error {
	var asked bool
	if err := t.QueryRowContext(t.ctx, "SELECT EXISTS (SELECT 1 FROM decisions d, json_each(d.refs) r WHERE d.project_id = ? AND d.state = 'open' AND r.value = ?)", t.project.ID, t.project.ref(num)).Scan(&asked); err != nil {
		return err
	}
	if asked {
		return problem("A question under %s waits for a person. Leave it open until they answered.", ref)
	}
	all, err := t.marked(num, true)
	if err != nil {
		return err
	}
	if len(all) > 0 {
		return problem("Points on a picture of %s still wait for an answer. Answer them first.", ref)
	}
	return nil
}

func (t *tx) say(num int64, words, wish, was string) error {
	_, err := t.sayAt(num, words, wish, was, nil)
	return err
}

// sayAt says something about places on a picture.
func (t *tx) sayAt(num int64, words, wish, was string, marks *Marks) (int64, error) {
	if t.who.Kind == Agent {
		to := int64(0)
		if marks != nil {
			to = marks.To
		}
		// Points wait for their own answer.
		if err := t.exec("UPDATE messages SET waits = 0 WHERE project_id = ? AND num = ? AND waits = 1 AND (marks = 'null' OR id = ?)", t.project.ID, num, to); err != nil {
			return 0, err
		}
	}
	if t.who.Kind == Human && wish != "note" {
		if err := t.goOn(num, HoldPerson, words); err != nil {
			return 0, err
		}
	}
	raw, err := json.Marshal(marks)
	if err != nil {
		return 0, err
	}
	return t.insert("INSERT INTO messages (project_id, num, by, by_kind, at, text, wish, was, waits, marks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", t.project.ID, num, t.who.Name, t.who.Kind, t.now, words, wish, was, t.who.Kind == Human && wish != "note", string(raw))
}

func (t *tx) answered(num int64) error {
	return t.exec("UPDATE messages SET waits = 0 WHERE project_id = ? AND num = ? AND waits = 1", t.project.ID, num)
}

// Unsay takes back a message of one's own that no agent has answered. A change it put in line goes back where it was.
func (s *Store) Unsay(ctx context.Context, who Actor, p *Project, id int64) error {
	return s.write(ctx, who, p, func(t *tx) error {
		var num int64
		var was string
		err := t.QueryRowContext(ctx, "DELETE FROM messages WHERE id = ? AND project_id = ? AND by = ? AND by_kind = ? AND waits = 1 RETURNING num, was", id, p.ID, who.Name, who.Kind).Scan(&num, &was)
		if noRows(err) {
			return problem("An agent has taken it up already. Write what is different now.")
		} else if err != nil {
			return err
		}
		last, points, err := t.points(num)
		if err != nil {
			return err
		}
		if at := slices.IndexFunc(points, func(x Understood) bool { return x.Said == id }); at >= 0 { // it is as the agent said, then
			points[at].Wrong, points[at].Said = "", 0
			if err := t.setPoints(last, points); err != nil {
				return err
			}
		}
		if was == "" {
			return nil
		}
		c, err := t.change(p.ref(num))
		if err != nil || c.stage != Next {
			return err
		}
		return t.moveTo(&c, was, "")
	})
}

// Talk is an entry with messages that wait for an agent, and the whole talk under it.
type Talk struct {
	Ref   string
	Title string
	Input bool
	Stage string // of a change; the state of an input
	Notes []Note
}

// talks are those that wait for an agent, the longest first.
func (s *Store) talks(ctx context.Context, p *Project) ([]Talk, error) {
	return list(ctx, s.rd, func(r scanner) (Talk, error) {
		var v Talk
		var num int64
		var raw string
		if err := r.Scan(&num, &v.Title, &v.Input, &v.Stage, &raw); err != nil {
			return v, err
		}
		v.Ref, v.Title = p.ref(num), short(v.Title)
		return v, json.Unmarshal([]byte(raw), &v.Notes)
	}, `SELECT e.num, e.title, e.input, e.stage, `+talkOf("e")+` FROM (
	    SELECT project_id, num, title, 0 AS input, stage FROM changes UNION ALL
	    SELECT project_id, num, text, 1, state FROM inputs) e
	  JOIN (SELECT num, min(id) AS first FROM messages WHERE project_id = ?1 AND waits = 1 GROUP BY num) w ON w.num = e.num
	  WHERE e.project_id = ?1 ORDER BY w.first`, p.ID)
}

// AcceptFor takes proposed changes into the pipeline on the word of a person: their message under the change, or under the
// input it was made of. Which message it was stays on record.
func (s *Store) AcceptFor(ctx context.Context, who Actor, p *Project, refs []string, message int64) error {
	return s.write(ctx, who, p, func(t *tx) error {
		all, err := t.changesOf(refs)
		if err != nil {
			return err
		}
		for _, c := range all {
			ref := p.ref(c.num)
			var by, words string
			err = t.QueryRowContext(ctx, `SELECT by, text FROM messages WHERE id = ?1 AND project_id = ?2 AND by_kind = 'human' AND wish NOT IN ('look','note')
			  AND (num = ?3 OR num IN (SELECT i.num FROM inputs i JOIN input_changes x ON x.input_id = i.id WHERE x.change_id = ?4))`, message, p.ID, c.num, c.id).Scan(&by, &words)
			if noRows(err) {
				return problem("Message %d is not a person's, or not about %s: it has to stand under the change, or under the idea or feedback it was made of.", message, ref)
			} else if err != nil {
				return err
			}
			if c.stage != Proposed {
				continue
			}
			if c.words {
				var here bool
				if err := t.QueryRowContext(ctx, "SELECT num = ? FROM messages WHERE id = ?", c.num, message).Scan(&here); err != nil {
					return err
				} else if !here {
					return problem("%s corrects words only, and is done with the yes: it has to stand under %s itself, where the new words can be read.", ref, ref)
				}
				if err := t.correct(&c, by, short(words)); err != nil {
					return err
				}
				continue
			}
			if err := t.exec("UPDATE changes SET stage = ?, updated_at = ? WHERE id = ?", Next, t.now, c.id); err != nil {
				return err
			}
			if err := t.saidYes(by, p.ref(c.num), c.title, short(words)); err != nil {
				return err
			}
		}
		return nil
	})
}

// saidYes keeps on record that a person accepted something, though an agent carried it out.
func (t *tx) saidYes(by, ref, title, words string) error {
	agent := t.who
	t.who = Actor{UserID: agent.UserID, Name: by, Kind: Human}
	defer func() { t.who = agent }()
	return t.note("accepted", ref, title, words)
}
