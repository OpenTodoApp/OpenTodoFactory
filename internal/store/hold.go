package store

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Why something that is built waits.
const (
	HoldBranch = "branch" // the branch it goes to is closed
	HoldPull   = "pull"   // another pull request has to be merged first
	HoldPerson = "person" // a person has to try or to answer something
	HoldOther  = "other"
)

// Holds are the reasons to wait.
var Holds = []string{HoldBranch, HoldPull, HoldPerson, HoldOther}

// Hold is why a change that is built waits, and where the work is meanwhile. It is no stage: the change is still being
// built, but nobody has to do anything, so nobody is silent.
type Hold struct {
	Why   string `json:"why"`
	Note  string `json:"note"`
	At    string `json:"at"`   // a branch, a commit, or a place in words
	Pull  string `json:"pull"` // the pull request it waits for
	Since int64  `json:"since"`
	// Over is when what it waited for was there; 0 while it waits. Then any agent may go on with it.
	Over int64 `json:"over"`
}

// Waits says whether it still does.
func (h *Hold) Waits() bool { return h != nil && h.Over == 0 }

// Says is why, in a sentence.
func (h *Hold) Says() string {
	return map[string]string{HoldBranch: "the branch it goes to is closed. ", HoldPull: "for " + h.Pull + ". ", HoldPerson: "for a person. "}[h.Why] + h.Note
}

func held(raw string, over int64) *Hold {
	h := &Hold{}
	if raw == "" || json.Unmarshal([]byte(raw), h) != nil {
		return nil
	}
	h.Over = over
	return h
}

var aPull = regexp.MustCompile(`^https://github\.com/[^/\s]+/[^/\s]+/pull/\d+`)

// hold keeps that a change is built and waits.
func (t *tx) hold(c *row, agent string, h Hold, links []Link) error {
	ref := t.project.ref(c.num)
	if c.stage != Building {
		return problem("%s is in the stage %s. Only what is being built can be built and waiting: start_work first, or say it in the note.", ref, c.stage)
	}
	h.Note, h.At, h.Pull = strings.TrimSpace(h.Note), strings.TrimSpace(h.At), aPull.FindString(strings.TrimSpace(h.Pull))
	if i := slices.IndexFunc(links, func(l Link) bool { return l.URL != h.Pull }); h.At == "" && i >= 0 {
		h.At = links[i].URL
	}
	switch {
	case !slices.Contains(Holds, h.Why):
		return problem("Say in “why” what it waits for: %s.", strings.Join(Holds, ", "))
	case h.Note == "":
		return problem("Say in “note” why it waits, in a sentence that a person understands.")
	case h.At == "":
		return problem("Say in “at” where the work is: its branch, its commit, or in words when nothing is pushed.")
	case h.Why == HoldPull && h.Pull == "":
		return problem("Give in “pull” the whole address of the pull request it waits for: when that is merged, the wait is over.")
	case h.Why == HoldPerson:
		tasks, err := text(t.QueryRowContext(t.ctx, "SELECT tasks FROM changes WHERE id = ?", c.id))
		if err != nil {
			return err
		}
		var asked bool
		if err := t.QueryRowContext(t.ctx, "SELECT EXISTS (SELECT 1 FROM decisions WHERE project_id = ? AND state IN ('open','heard') AND EXISTS (SELECT 1 FROM json_each(refs) WHERE value = ?))", t.project.ID, ref).Scan(&asked); err != nil {
			return err
		}
		if !asked && !slices.ContainsFunc(spec.Asks(tasks), func(a spec.Ask) bool { return a.Lacks == "" }) {
			return problem("Nobody is asked anything about %s, so it would wait for ever. Send the checklist in “tasks” with what they have to try, marked @person, with its steps and “Expect: …”, or put the question with ask.", ref)
		}
	}
	if h.Why != HoldPull {
		h.Pull = ""
	}
	h.Since, h.Over = t.now, 0
	var id int64
	var was string
	err := t.QueryRowContext(t.ctx, "SELECT id, hold FROM runs WHERE change_id = ? AND ended_at = 0 ORDER BY id DESC LIMIT 1", c.id).Scan(&id, &was)
	if noRows(err) { // it was built before anybody said so here
		id, err = t.insert("INSERT INTO runs (change_id, user_id, who, started_at, beat_at) VALUES (?, ?, ?, ?, ?)", c.id, t.who.UserID, agent, t.now, t.now)
	}
	if err != nil {
		return err
	}
	old := held(was, 0)
	if old != nil {
		h.Since = old.Since
	}
	raw, _ := json.Marshal(h)
	if err := t.exec("UPDATE runs SET hold = ?, over_at = 0 WHERE id = ?", string(raw), id); err != nil {
		return err
	}
	if old != nil && old.Why == h.Why && old.Note == h.Note {
		return nil
	}
	return t.note("holds", ref, c.title, h.Note)
}

// goOn ends the wait of a change when it is for that reason: it is in the line again.
func (t *tx) goOn(num int64, why, said string) error {
	var title string
	err := t.QueryRowContext(t.ctx, `UPDATE runs SET over_at = ?1 WHERE ended_at = 0 AND over_at = 0 AND hold <> '' AND json_extract(hold, '$.why') = ?2
	  AND change_id = (SELECT id FROM changes WHERE project_id = ?3 AND num = ?4) RETURNING (SELECT title FROM changes WHERE project_id = ?3 AND num = ?4)`, t.now, why, t.project.ID, num).Scan(&title)
	if noRows(err) {
		return nil
	} else if err != nil {
		return err
	}
	return t.note("goes on", t.project.ref(num), title, said)
}

// Settled ends the wait of what waits for a pull request that is merged, or closed.
func (s *Store) Settled(ctx context.Context, who Actor, p *Project, ref, pull string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		return t.goOn(c.num, HoldPull, pull)
	})
}
