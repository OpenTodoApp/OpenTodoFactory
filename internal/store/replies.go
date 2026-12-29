package store

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"
)

// Reply is what whoever reported something wrote after a rule had answered. It is a stranger's text: people read it, and
// agents only get its address.
type Reply struct {
	Issue string `json:"-"`
	By    string `json:"by"`
	At    int64  `json:"at"`
	Text  string `json:"text"`
	URL   string `json:"url"`
	// Did is what the rule had answered, Rule the rule as it was, and Then when.
	Did  string `json:"did"`
	Rule string `json:"rule"`
	Then int64  `json:"then"`
}

// AwaitReplies is for so long that a reply brings a report back.
const AwaitReplies = 90 * 24 * time.Hour

const answeredReports = `FROM decisions d, json_each(d.refs) a JOIN inputs i ON i.project_id = d.project_id AND a.value = ?2 || '-' || i.num
	WHERE d.project_id = ?1 AND d.kind = 'solved' AND d.ruled = 1 AND d.undone_at = 0 AND d.state = 'decided' AND d.decided_at > ?3 AND i.source <> ''`

// Awaited is since when replies matter: when a rule first answered a report whose writer can still say that it was wrong. It
// is 0 when there is none.
func (s *Store) Awaited(ctx context.Context, p *Project) (int64, error) {
	var at int64
	return one(at, s.rd.QueryRowContext(ctx, "SELECT coalesce(min(d.decided_at), 0) "+answeredReports, p.ID, p.Key, s.Now().Add(-AwaitReplies).Unix()).Scan(&at))
}

// TakeReplies brings a report back to a person when its writer replied after a rule had answered.
func (s *Store) TakeReplies(ctx context.Context, who Actor, p *Project, all []Reply) error {
	if len(all) == 0 {
		return nil
	}
	type answered struct {
		num, at                         int64
		by, source, text, answer, place string
	}
	waits, err := list(ctx, s.rd, func(r scanner) (a answered, err error) {
		err = r.Scan(&a.num, &a.at, &a.by, &a.source, &a.text, &a.answer, &a.place)
		return
	}, "SELECT d.num, d.decided_at, i.by, i.source, i.text, d.answer, d.place "+answeredReports, p.ID, p.Key, s.Now().Add(-AwaitReplies).Unix())
	if err != nil {
		return err
	}
	for _, a := range waits {
		at := slices.IndexFunc(all, func(r Reply) bool { return r.Issue == a.source && "@"+r.By == a.by && r.At > a.at })
		if at < 0 {
			continue
		}
		r := all[at]
		if r.Did, r.Rule, r.Then = a.answer, a.place, a.at; len(r.Text) > 2000 {
			r.Text = strings.ToValidUTF8(r.Text[:2000], "") + "…"
		}
		title := short(a.text)
		reply, _ := json.Marshal(r)
		options, _ := json.Marshal([]Option{{Label: "Look into it again", Effect: "An agent opens the issue again if it is closed, and finds out what still happens.", Is: lookAgain},
			{Label: "Leave it as it is", Effect: "What the rule did stays.", Is: stay}})
		if err := s.write(ctx, who, p, func(t *tx) error {
			res, err := t.ExecContext(ctx, `UPDATE decisions SET state = 'open', question = ?, context = '', options = ?, recommended = 0, reason = '', answer = '', chosen = '', decided_by = '', place = '', decided_at = 0, undone_at = ?, reply = ?
			  WHERE project_id = ? AND num = ? AND state = 'decided' AND undone_at = 0`, "A rule answered “"+title+"”, and whoever reported it replied. Look into it again?", string(options), t.now, string(reply), p.ID, a.num)
			if err != nil {
				return err
			}
			if done, err := res.RowsAffected(); err != nil || done == 0 {
				return err
			}
			return t.note("came back", p.ref(a.num), title, "")
		}); err != nil {
			return err
		}
	}
	return nil
}

// waitsAgain opens an input again that was closed, because the issue was, for an agent to take it up.
func (t *tx) waitsAgain(num int64) error {
	return t.exec("UPDATE inputs SET state = 'new', outcome = '', closed_at = 0 WHERE project_id = ? AND num = ? AND state <> 'new'", t.project.ID, num)
}
