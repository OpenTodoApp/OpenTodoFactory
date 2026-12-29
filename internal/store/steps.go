package store

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Step is something only a person can do, on a page outside Factory. It waits as a decision does.
type Step struct {
	Pages []Page `json:"pages"` // where it is done, the first page first
	// Watched says that GitHub was seen to wait for it, so that Factory sees by itself when it is over.
	Watched bool `json:"watched"`
	// Seen says that GitHub, and not only the person, said how it ended.
	Seen bool `json:"seen"`
}

// Page is a place outside Factory, and what the button to it says.
type Page struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

// How a step ends. The app has these words in the person's language.
const (
	StepDone     = "Done"
	StepNotNow   = "Not now"
	StepRejected = "Rejected"
	maxPages     = 3
	maxPage      = 40
)

var aRun = regexp.MustCompile(`(?i)^https://github\.com/([^/\s]+/[^/\s]+)/actions/runs/(\d+)(?:[/?#]|$)`)

// Run is the run on GitHub in the project's own repository that a page is about, "" for any other page. Runs of other
// repositories are not looked at: the token of the server may see more than whoever asks.
func (p *Project) Run(page string) string {
	m := aRun.FindStringSubmatch(page)
	if m == nil || p.Repo == "" || !strings.EqualFold(m[1], p.Repo) {
		return ""
	}
	return m[2]
}

// place is what two addresses of the same page have in common.
func place(page string) string {
	if m := aRun.FindStringSubmatch(page); m != nil {
		return strings.ToLower(m[1]) + "/" + m[2] // its attempts and jobs are the same step
	}
	u, err := url.Parse(page)
	if err != nil {
		return page
	}
	u.Host = strings.ToLower(u.Host)
	return strings.TrimRight(u.String(), "/")
}

// RequestStep puts a step before the people of a project. Otherwise is what happens when nobody does it. When one waits for
// the same page already, that one is the answer, and nothing is made.
func (s *Store) RequestStep(ctx context.Context, who Actor, p *Project, d Decision, otherwise string) (out Decision, there bool, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		var bad Problems
		otherwise = strings.TrimSpace(otherwise)
		for _, v := range []struct {
			name string
			s    *string
			max  int
		}{{"title", &d.Question, maxQuestion}, {"why", &d.Context, maxContext}, {"otherwise", &otherwise, maxEffect}} {
			*v.s = strings.TrimSpace(*v.s)
			if n := len([]rune(*v.s)); n == 0 {
				bad = append(bad, "“"+v.name+"” is missing: a person decides from what is written here, without looking anything up.")
			} else if n > v.max {
				bad = append(bad, fmt.Sprintf("“%s” has %d characters; the most is %d.", v.name, n, v.max))
			}
		}
		if d.Step == nil || len(d.Step.Pages) == 0 || len(d.Step.Pages) > maxPages {
			bad = append(bad, fmt.Sprintf("Give in “pages” one to %d pages where it is done, each with the whole address of that exact page.", maxPages))
			d.Step = &Step{}
		}
		for i := range d.Step.Pages {
			page := &d.Step.Pages[i]
			page.Label, page.URL = strings.TrimSpace(page.Label), strings.TrimSpace(page.URL)
			if u, err := url.Parse(page.URL); err != nil || u.Scheme != "https" || !strings.Contains(u.Host, ".") || u.User != nil || strings.ContainsAny(page.URL, " \n\t") {
				bad = append(bad, fmt.Sprintf("Page %d: “%s” is no whole address. Give that exact page, with https://.", i, page.URL))
			}
			if n := len([]rune(page.Label)); n == 0 || n > maxPage {
				bad = append(bad, fmt.Sprintf("Page %d needs a label of up to %d characters that says what one does there, such as “Approve on GitHub”.", i, maxPage))
			}
		}
		if d.Takes != "" && !slices.Contains(Takes, d.Takes) {
			bad = append(bad, "“takes” is one of "+strings.Join(Takes, ", ")+".")
		}
		if at := spec.Unlinked(d.Context + "\n" + otherwise); at != "" {
			bad = append(bad, spec.WholeAddress(at))
		}
		refs, err := t.refs(d.Refs)
		if some, ok := err.(Problems); ok {
			bad = append(bad, some...)
		} else if err != nil {
			return err
		}
		if bad != nil {
			return bad
		}
		waiting, err := s.steps(ctx, t, p)
		if err != nil {
			return err
		}
		for _, w := range waiting {
			if place(w.Step.Pages[0].URL) == place(d.Step.Pages[0].URL) {
				out, there = w, true
				return nil
			}
		}
		d.Refs, d.State, d.Kind, d.Recommended = refs, Asked, "", 0
		d.Options = []Option{{Label: StepDone, Effect: ""}, {Label: StepNotNow, Effect: otherwise}}
		if d.Ref, err = t.addDecision(d); err != nil {
			return err
		}
		out = d
		return t.note("needs you", d.Ref, d.Question, "")
	})
	return out, there, err
}

// Steps are those of a project that wait for a person.
func (s *Store) Steps(ctx context.Context, p *Project) ([]Decision, error) {
	return s.steps(ctx, s.rd, p)
}

func (s *Store) steps(ctx context.Context, q querier, p *Project) ([]Decision, error) {
	return list(ctx, q, func(r scanner) (d Decision, err error) {
		var num int64
		var step string
		if err := r.Scan(&num, &d.Question, &step); err != nil {
			return d, err
		}
		d.Ref = p.ref(num)
		return d, json.Unmarshal([]byte(step), &d.Step)
	}, "SELECT num, question, step FROM decisions WHERE project_id = ? AND state = 'open' AND step <> '' ORDER BY id", p.ID)
}

// Watch keeps that GitHub waits for a step.
func (s *Store) Watch(ctx context.Context, who Actor, p *Project, ref string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		n, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		return t.exec("UPDATE decisions SET step = json_set(step, '$.watched', json('true')) WHERE project_id = ? AND num = ? AND step <> ''", p.ID, n)
	})
}

// EndStep closes a step as GitHub says it ended: StepDone, StepRejected, or "" when it is not needed any more. By is who did it
// there, "" when that is not known. A step that is over already stays as it is.
func (s *Store) EndStep(ctx context.Context, who Actor, p *Project, ref, how, by string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		n, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		state := Decided
		if how == "" {
			state = Withdrawn
		}
		if by == "" {
			by = who.Name
		}
		var question, raw, page string
		err = t.QueryRowContext(ctx, `UPDATE decisions SET state = ?, answer = ?, decided_by = ?, place = json_extract(step, '$.pages[0].url'), decided_at = ?, step = json_set(step, '$.seen', json('true'))
		  WHERE project_id = ? AND num = ? AND state = 'open' AND step <> '' RETURNING question, refs, place`, state, how, by, t.now, p.ID, n).Scan(&question, &raw, &page)
		if noRows(err) {
			return nil
		} else if err != nil {
			return err
		}
		var refs []string
		if err := json.Unmarshal([]byte(raw), &refs); err != nil {
			return err
		}
		for _, r := range refs { // what waited for it is in the line again
			if num, err := ParseRef(p, r); err == nil {
				if err := t.goOn(num, HoldPerson, question); err != nil {
					return err
				}
			}
		}
		if how == "" {
			return t.note("withdrew", p.ref(n), question, page)
		}
		return t.note("decided", p.ref(n), question, how+" ("+by+")")
	})
}
