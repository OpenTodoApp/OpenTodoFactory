package store

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// The stages of a change, in the order of the pipeline. A shipped change is part of its features; a dropped one is not.
const (
	Proposed = "proposed" // an agent wrote it; a person has not said yes
	Backlog  = "backlog"
	Next     = "next"
	Building = "building"
	Review   = "review"
	Release  = "release" // merged, and waits to go out
	Shipped  = "shipped"
	Dropped  = "dropped"
)

// Stages are all of them.
var Stages = []string{Proposed, Backlog, Next, Building, Review, Release, Shipped, Dropped}

// Priorities by number, as people write them.
var Priorities = []string{"none", "low", "medium", "high", "urgent"}

// QuietAfter is how long someone at work may say nothing before the change is shown as quiet.
const QuietAfter = 45 * time.Minute

// Change is a piece of work: why, and exactly what it adds, alters or removes in the features.
type Change struct {
	ID       int64  `json:"-"`
	Ref      string `json:"ref"`
	Slug     string `json:"slug"`
	Title    string `json:"title"`
	Stage    string `json:"stage"`
	Priority string `json:"priority"`
	By       string `json:"by"`
	ByKind   string `json:"byKind"`
	Origin   string `json:"origin,omitempty"`
	Created  int64  `json:"created"`
	Updated  int64  `json:"updated"`
	Shipped  int64  `json:"shipped"`
	// Features are those it touches, Waits the open changes that must ship first.
	Features []string `json:"features"`
	Waits    []string `json:"waits"`
	Deltas   int      `json:"deltas"`
	Done     int      `json:"done"`
	Tasks    int      `json:"tasks"`
	Links    []Link   `json:"links"`
	// Inputs are what people said that it answers, Quality how it is tested.
	Inputs  []string `json:"inputs"`
	Quality Quality  `json:"quality"`
	// Work is who is on it now.
	Work *Work `json:"work,omitempty"`
	// Left is a change that was begun and that nobody is on: no one reports, and no pull request is open.
	Left bool `json:"left"`
	// Trial is what a person still has to try, now that it is out: "reminders on an iPhone".
	Trial string `json:"trial"`
	// Asks are its open tasks that only a person can do.
	Asks []spec.Ask `json:"asks,omitempty"`
	// Waiting is since when a person's message waits for an agent.
	Waiting int64 `json:"waiting,omitempty"`
	// Unclear are those that seem to be a person's, but do not tell them what to do. Nobody is asked them.
	Unclear []spec.Ask `json:"unclear,omitempty"`
	// Summary is what changes for who uses the product, in a sentence or two of plain words.
	Summary string `json:"summary"`
	// WordsOnly is a correction of how built requirements read: the product stays as it is, and a person's yes is all it needs.
	WordsOnly bool `json:"wordsOnly"`
	// CheckCode says that a person wants to look at its code before it is merged, also where agents merge.
	CheckCode bool `json:"checkCode"`
	// Gist is the first words of why, for whoever has to say yes without reading it all.
	Gist string `json:"gist"`
	// Steps are, while someone is on it, the tasks around where they are: the last that are done, then the next.
	Steps []spec.Task `json:"steps,omitempty"`
	// Before and After are its pictures, 0 when it has none; without an after, any other of them.
	Before int64 `json:"before"`
	After  int64 `json:"after"`
}

// Link is where a change is elsewhere: an issue, a pull request, a commit.
type Link struct {
	Kind  string `json:"kind"`
	URL   string `json:"url"`
	Title string `json:"title"`
	State string `json:"state"`
}

// Work is someone at work on a change.
type Work struct {
	Who     string `json:"who"`
	Note    string `json:"note"`
	Started int64  `json:"started"`
	Beat    int64  `json:"beat"`
	Quiet   bool   `json:"quiet"`
	// Hold is there when it is built and waits.
	Hold *Hold `json:"hold,omitempty"`
}

// FeatureDelta is a delta with the feature it is of.
type FeatureDelta struct {
	Feature string `json:"feature"`
	spec.Delta
	// Before is the requirement as it is built, for what alters one.
	Before    string     `json:"before,omitempty"`
	Scenarios []Scenario `json:"scenarios"`
}

// FullChange is a change with everything in it.
type FullChange struct {
	Change
	Why          string         `json:"why"`
	Design       string         `json:"design"`
	TaskList     string         `json:"taskList"`
	Requirements []FeatureDelta `json:"requirements"`
	FullInputs   []Input        `json:"said"`
	Decisions    []Decision     `json:"decisions"`
	Images       []Image        `json:"images"`
	Talk         []Note         `json:"talk"`
	// Tried is the last a person said of a try.
	Tried *TriedBy `json:"tried,omitempty"`
	// Repo is what the repository says of its tasks, when it is something else.
	Repo *RepoTasks `json:"repo,omitempty"`
	// Amiss is what does not fit between the last note of whoever is on it, the tasks and the links.
	Amiss []Amiss `json:"amiss,omitempty"`
}

// TriedBy is who tried a change, and how it went.
type TriedBy struct {
	By    string `json:"by"`
	At    int64  `json:"at"`
	Works bool   `json:"works"`
}

// RepoTasks is the checklist of a change in its repository, beside the one here.
type RepoTasks struct {
	Done  int `json:"done"`
	Tasks int `json:"tasks"`
	// Here are the tasks done here and open there, There the other way round.
	Here  []string `json:"here"`
	There []string `json:"there"`
}

// ParseRef reads OT-12, or 12.
func ParseRef(p *Project, ref string) (int64, error) {
	ref = strings.ToUpper(strings.TrimSpace(ref))
	n, err := strconv.ParseInt(strings.TrimPrefix(strings.TrimPrefix(ref, p.Key+"-"), "#"), 10, 64)
	if err != nil {
		return 0, ErrNotFound
	}
	return n, nil
}

// NoChange says what a ref is that names no change: something else, or nothing that is here.
func (s *Store) NoChange(ctx context.Context, p *Project, ref string) (string, error) {
	return noChange(ctx, s.rd, p, ref)
}

func noChange(ctx context.Context, q querier, p *Project, ref string) (string, error) {
	ref = strings.TrimSpace(ref)
	num, err := ParseRef(p, ref)
	if err != nil {
		num = -1
	}
	what, err := text(q.QueryRowContext(ctx, `SELECT coalesce(
	  (SELECT iif(kind = 'idea', 'an idea', 'feedback') FROM inputs WHERE project_id = ?1 AND num = ?2),
	  (SELECT 'a finding' FROM findings WHERE project_id = ?1 AND num = ?2),
	  (SELECT 'a decision' FROM decisions WHERE project_id = ?1 AND num = ?2),
	  (SELECT 'a feature' FROM features WHERE project_id = ?1 AND slug = ?3), '')`, p.ID, num, ref))
	if err != nil {
		return "", err
	}
	if what == "" {
		return fmt.Sprintf("There is no %s here.", ref), nil
	}
	return fmt.Sprintf("%s is %s, no change: read it.", ref, what), nil
}

func (p *Project) ref(num int64) string { return p.Key + "-" + strconv.FormatInt(num, 10) }

func (s *Store) changes(ctx context.Context, p *Project, where, order string, args ...any) ([]Change, error) {
	quiet := s.Now().Add(-QuietAfter).Unix()
	all, err := list(ctx, s.rd, func(r scanner) (Change, error) {
		var c Change
		var num, started, beat int64
		var priority int
		var tasks, features, waits, who, note, hold string
		var over int64
		err := r.Scan(&c.ID, &num, &c.Slug, &c.Title, &c.Stage, &priority, &c.By, &c.ByKind, &c.Origin, &c.Created, &c.Updated, &c.Shipped, &c.Trial, &c.Summary, &c.WordsOnly, &c.CheckCode, &c.Gist,
			&tasks, &features, &waits, &c.Deltas, &c.Before, &c.After, &c.Waiting, &who, &note, &started, &beat, &hold, &over)
		c.Ref, c.Priority, c.Links = p.ref(num), Priorities[priority], []Link{}
		c.Done, c.Tasks = spec.Tasks(tasks)
		for _, a := range spec.Asks(tasks) {
			if a.Lacks == "" {
				c.Asks = append(c.Asks, a)
			} else if c.Stage != Shipped && c.Stage != Dropped { // what is over is not guessed at
				c.Unclear = append(c.Unclear, a)
			}
		}
		c.Gist = gist(c.Gist)
		c.Features, c.Waits = split(features), split(waits)
		if started > 0 {
			c.Work = &Work{who, note, started, beat, beat < quiet, held(hold, over)}
			if c.Work.Hold != nil {
				c.Work.Quiet = over > 0 // nobody is on it any more, and until then nobody has to say anything
			}
			c.Steps = spec.Around(tasks, 2, 2)
		}
		return c, err
	}, `SELECT c.id, c.num, c.slug, c.title, c.stage, c.priority, c.by, c.by_kind, c.origin, c.created_at, c.updated_at, c.shipped_at, c.trial, c.summary, c.words_only, c.check_code, substr(c.why, 1, 1200), c.tasks,
	  coalesce((SELECT group_concat(DISTINCT f.slug) FROM deltas d JOIN features f ON f.id = d.feature_id WHERE d.change_id = c.id), ''),
	  coalesce((SELECT group_concat('`+p.Key+`-' || o.num) FROM waits w JOIN changes o ON o.id = w.on_id WHERE w.change_id = c.id AND o.stage IN `+open+`), ''),
	  (SELECT count(*) FROM deltas WHERE change_id = c.id),
	  coalesce((SELECT max(id) FROM images i WHERE i.project_id = c.project_id AND i.ref = '`+p.Key+`-' || c.num AND kind = 'before'), 0),
	  coalesce((SELECT id FROM images i WHERE i.project_id = c.project_id AND i.ref = '`+p.Key+`-' || c.num AND kind <> 'before' ORDER BY kind = 'after' DESC, id DESC LIMIT 1), 0),
	  coalesce((SELECT min(at) FROM messages m WHERE m.project_id = c.project_id AND m.num = c.num AND m.waits = 1), 0),
	  coalesce(w.who, ''), coalesce(w.note, ''), coalesce(w.started_at, 0), coalesce(w.beat_at, 0), coalesce(w.hold, ''), coalesce(w.over_at, 0)
	  FROM changes c LEFT JOIN runs w ON w.id = (SELECT max(id) FROM runs WHERE change_id = c.id AND ended_at = 0)
	  WHERE c.project_id = ? `+where+` ORDER BY `+order, append([]any{p.ID}, args...)...)
	if err != nil || len(all) == 0 {
		return all, err
	}
	at := map[int64]int{}
	for i, c := range all {
		at[c.ID] = i
	}
	type linked struct {
		change int64
		Link
	}
	links, err := list(ctx, s.rd, func(r scanner) (l linked, err error) {
		err = r.Scan(&l.change, &l.Kind, &l.URL, &l.Title, &l.State)
		return
	}, "SELECT l.change_id, l.kind, l.url, l.title, l.state FROM links l JOIN changes c ON c.id = l.change_id WHERE c.project_id = ? ORDER BY l.id", p.ID)
	for _, l := range links {
		if i, ok := at[l.change]; ok {
			all[i].Links = append(all[i].Links, l.Link)
		}
	}
	if err != nil {
		return nil, err
	}
	for i, c := range all {
		all[i].Left = c.Stage == Building && c.Work == nil && !slices.ContainsFunc(c.Links, func(l Link) bool { return l.Kind == "pr" && l.State == "open" })
	}
	return all, s.measure(ctx, p.ID, all)
}

// gist is the first paragraph of a text in up to 280 characters, ended at a sentence where there is one.
func gist(s string) string {
	for _, part := range strings.Split(s, "\n\n") {
		part = strings.Join(strings.Fields(part), " ")
		if part == "" || strings.HasPrefix(part, "#") {
			continue
		}
		r := []rune(part)
		if len(r) <= 280 {
			return part
		}
		part = string(r[:279])
		if at := strings.LastIndex(part, ". "); at > 80 {
			return part[:at+1]
		}
		return part + "…"
	}
	return ""
}

func split(s string) []string {
	if s == "" {
		return []string{}
	}
	return strings.Split(s, ",")
}

// mayTry finds quickly what is out and a person may still have something to do for. Whether they do, toTry reads from the
// tasks as the page of the change does, so that no list holds an entry whose page asks nothing.
const mayTry = "c.stage = 'shipped' AND (c.trial <> '' OR c.tasks LIKE '%[ ]%')"

func toTry(trial string, asks []spec.Ask) bool {
	return trial != "" || slices.ContainsFunc(asks, func(a spec.Ask) bool { return a.Lacks == "" })
}

// Changes are the open ones in the order of the pipeline or, with a stage, those in it; what is over comes last first.
func (s *Store) Changes(ctx context.Context, p *Project, stage string, limit int) ([]Change, error) {
	const byStage = "CASE c.stage WHEN 'proposed' THEN 0 WHEN 'backlog' THEN 1 WHEN 'next' THEN 2 WHEN 'building' THEN 3 WHEN 'review' THEN 4 WHEN 'release' THEN 5 END, c.rank"
	switch stage {
	case "":
		return s.changes(ctx, p, "AND c.stage IN "+open, byStage)
	case "trial": // not a stage: what is out and somebody has to try
		all, err := s.changes(ctx, p, "AND "+mayTry, "c.shipped_at DESC")
		return slices.DeleteFunc(all, func(c Change) bool { return !toTry(c.Trial, c.Asks) }), err
	case Shipped, Dropped:
		return s.changes(ctx, p, "AND c.stage = ?", fmt.Sprintf("max(c.shipped_at, c.updated_at) DESC LIMIT %d", limit), stage)
	}
	return s.changes(ctx, p, "AND c.stage = ?", "c.rank", stage)
}

// Change is one change, whole, by its number or its slug.
func (s *Store) Change(ctx context.Context, p *Project, ref string) (*FullChange, error) {
	num, err := ParseRef(p, ref)
	where, arg := "AND c.num = ?", any(num)
	if err != nil {
		where, arg = "AND c.slug = ?", ref
	}
	found, err := s.changes(ctx, p, where, "c.id", arg)
	if err != nil {
		return nil, err
	}
	if len(found) == 0 {
		return nil, ErrNotFound
	}
	c := &FullChange{Change: found[0]}
	if err := s.rd.QueryRowContext(ctx, "SELECT why, design, tasks FROM changes WHERE id = ?", c.ID).Scan(&c.Why, &c.Design, &c.TaskList); err != nil {
		return nil, err
	}
	note := ""
	if c.Work != nil {
		note = c.Work.Note
	}
	c.Amiss = amiss(&c.Change, c.TaskList, note)
	tests := map[string][]Test{}
	c.Requirements, err = list(ctx, s.rd, func(r scanner) (FeatureDelta, error) {
		var d FeatureDelta
		err := r.Scan(&d.Feature, &d.Op, &d.Name, &d.NewName, &d.Text, &d.Before)
		return d, err
	}, `SELECT f.slug, d.op, d.name, d.new_name, d.text, coalesce(r.text, '') FROM deltas d JOIN features f ON f.id = d.feature_id
	  LEFT JOIN requirements r ON r.feature_id = f.id AND r.name = d.name AND d.op <> 'add' WHERE d.change_id = ? ORDER BY f.slug, d.pos, d.id`, c.ID)
	if err != nil {
		return nil, err
	}
	for i := range c.Requirements {
		d := &c.Requirements[i]
		if _, ok := tests[d.Feature]; !ok {
			tests[d.Feature], err = list(ctx, s.rd, scanTest, testColumns+"WHERE f.project_id = ? AND f.slug = ?", p.ID, d.Feature)
			if err != nil {
				return nil, err
			}
		}
		d.Scenarios = []Scenario{}
		if d.Op == spec.Add || d.Op == spec.Modify {
			d.Scenarios = cover(d.Name, d.Text, tests[d.Feature])
		}
	}
	var talk string
	if err := s.rd.QueryRowContext(ctx, "SELECT "+talkOf("c")+" FROM changes c WHERE id = ?", c.ID).Scan(&talk); err != nil {
		return nil, err
	} else if err := json.Unmarshal([]byte(talk), &c.Talk); err != nil {
		return nil, err
	}
	if c.FullInputs, err = s.Inputs(ctx, p.ID, InputFilter{change: c.ID}); err != nil {
		return nil, err
	}
	if c.Decisions, err = s.Decisions(ctx, p, "", append([]string{c.Ref}, c.Inputs...)...); err != nil {
		return nil, err
	}
	var tried TriedBy
	err = s.rd.QueryRowContext(ctx, `SELECT by, at, verb = 'tried' FROM events WHERE project_id = ? AND ref = ? AND by_kind = 'human' AND verb IN ('tried','found wrong')
	  ORDER BY id DESC LIMIT 1`, p.ID, c.Ref).Scan(&tried.By, &tried.At, &tried.Works)
	if err == nil {
		c.Tried = &tried
	} else if !noRows(err) {
		return nil, err
	}
	if c.Stage != Shipped && c.Stage != Dropped {
		theirs, err := text(s.rd.QueryRowContext(ctx, "SELECT repo_tasks FROM changes WHERE id = ?", c.ID))
		if err != nil {
			return nil, err
		}
		if here, there := spec.Apart(c.TaskList, theirs); len(here)+len(there) > 0 {
			c.Repo = &RepoTasks{Here: append([]string{}, here...), There: append([]string{}, there...)}
			c.Repo.Done, c.Repo.Tasks = spec.Tasks(theirs)
		}
	}
	c.Images, err = s.Images(ctx, p.ID, c.Ref)
	return c, err
}

// ChangeEdit is what to alter of a change; nil leaves as it is.
type ChangeEdit struct {
	Title   *string `json:"title,omitempty"`
	Summary *string `json:"summary,omitempty"`
	Why     *string `json:"why,omitempty"`
	Design  *string `json:"design,omitempty"`
	Tasks   *string `json:"tasks,omitempty"`
	// TasksWere is the checklist as a person saw it before they altered it: what was done since stays done.
	TasksWere string `json:"tasksWere,omitempty"`
	// Ticked and Unticked are tasks, by number or by their whole words.
	Ticked       []string        `json:"ticked,omitempty"`
	Unticked     []string        `json:"unticked,omitempty"`
	Priority     *string         `json:"priority,omitempty"`
	Waits        *[]string       `json:"waits,omitempty"`
	Requirements *[]FeatureDelta `json:"requirements,omitempty"`
	WordsOnly    *bool           `json:"wordsOnly,omitempty"`
	CheckCode    *bool           `json:"checkCode,omitempty"`
}

type row struct {
	id, num            int64
	slug, title, stage string
	words              bool // corrects words only
}

func (t *tx) change(ref string) (row, error) {
	var c row
	num, err := ParseRef(t.project, ref)
	if err != nil {
		num = -1
	}
	return one(c, t.QueryRowContext(t.ctx, "SELECT id, num, slug, title, stage, words_only FROM changes WHERE project_id = ? AND (num = ? OR slug = ?)", t.project.ID, num, ref).
		Scan(&c.id, &c.num, &c.slug, &c.title, &c.stage, &c.words))
}

// changesOf finds changes by their refs, or names every one that is none.
func (t *tx) changesOf(refs []string) ([]row, error) {
	out := make([]row, 0, len(refs))
	var bad Problems
	for _, ref := range refs {
		c, err := t.change(ref)
		if err == ErrNotFound {
			says, err := noChange(t.ctx, t, t.project, ref)
			if err != nil {
				return nil, err
			}
			bad = append(bad, says)
			continue
		} else if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	if bad != nil {
		return nil, bad
	}
	return out, nil
}

// maxSummary keeps what a person decides from to a glance.
const maxSummary = 280

func (t *tx) editChange(c *row, e ChangeEdit) error {
	if e.Tasks != nil || len(e.Ticked)+len(e.Unticked) > 0 {
		was, err := text(t.QueryRowContext(t.ctx, "SELECT tasks FROM changes WHERE id = ?", c.id))
		if err != nil {
			return err
		}
		list := was
		if e.Tasks != nil {
			seen := e.TasksWere
			if seen == "" && t.who.Kind == Human { // they saw the whole list as it was
				seen = was
			}
			list = spec.Keep(*e.Tasks, was, seen)
		}
		for _, n := range e.Unticked {
			if slices.Contains(e.Ticked, n) {
				return problem("Task %s is both ticked and unticked. Nothing was saved.", n)
			}
		}
		list, missing := spec.Mark(list, e.Ticked, true)
		list, more := spec.Mark(list, e.Unticked, false)
		if missing = append(missing, more...); len(missing) > 0 {
			return problem("There is no task %s. Nothing was saved. The checklist is:\n\n%s", strings.Join(missing, ", "), was)
		}
		e.Tasks = &list
	}
	for column, v := range map[string]*string{"title": e.Title, "summary": e.Summary, "why": e.Why, "design": e.Design, "tasks": e.Tasks} {
		if v == nil {
			continue
		}
		value := strings.TrimSpace(*v)
		if column == "title" {
			if value == "" {
				return problem("A change needs a title.")
			}
			c.title = value
		}
		if n := len([]rune(value)); column == "summary" && n > maxSummary {
			return problem("The summary has %d characters; the most is %d. Say only what changes for the person who uses the product.", n, maxSummary)
		}
		if err := t.exec("UPDATE changes SET "+column+" = ? WHERE id = ?", value, c.id); err != nil {
			return err
		}
	}
	if e.Priority != nil {
		n := slices.Index(Priorities, *e.Priority)
		if n < 0 {
			return problem("The priority is one of %s, not “%s”.", strings.Join(Priorities, ", "), *e.Priority)
		}
		if err := t.exec("UPDATE changes SET priority = ? WHERE id = ?", n, c.id); err != nil {
			return err
		}
	}
	if e.Waits != nil {
		if err := t.exec("DELETE FROM waits WHERE change_id = ?", c.id); err != nil {
			return err
		}
		for _, ref := range *e.Waits {
			on, err := t.change(ref)
			if err != nil {
				return problem("%s waits for %s, which is no change here.", c.title, ref)
			}
			var loop bool
			if err := t.QueryRowContext(t.ctx, `WITH RECURSIVE up(id) AS (SELECT ?1 UNION SELECT w.on_id FROM waits w JOIN up ON w.change_id = up.id) SELECT EXISTS (SELECT 1 FROM up WHERE id = ?2)`, on.id, c.id).Scan(&loop); err != nil {
				return err
			}
			if loop {
				return problem("%s and %s would wait for each other.", c.title, on.title)
			}
			if err := t.exec("INSERT OR IGNORE INTO waits VALUES (?, ?)", c.id, on.id); err != nil {
				return err
			}
		}
	}
	if e.Requirements != nil {
		if c.stage == Shipped {
			return problem("%s is shipped: what it did is in the features. Make a new change.", t.project.ref(c.num))
		}
		if err := t.setDeltas(c.id, *e.Requirements); err != nil {
			return err
		}
	}
	if e.CheckCode != nil {
		if !*e.CheckCode && t.who.Kind != Human {
			return problem("A person wants to look at the code of %s before it is merged. Only they can say that it may be: with the button in the app.", t.project.ref(c.num))
		}
		if err := t.exec("UPDATE changes SET check_code = ? WHERE id = ?", *e.CheckCode, c.id); err != nil {
			return err
		}
	}
	if e.WordsOnly != nil && *e.WordsOnly != c.words {
		if c.stage != Proposed {
			return problem("%s is %s: only a change that is still proposed can become a correction of words, or stop being one.", t.project.ref(c.num), c.stage)
		}
		c.words = *e.WordsOnly
		if err := t.exec("UPDATE changes SET words_only = ? WHERE id = ?", c.words, c.id); err != nil {
			return err
		}
	}
	if c.words {
		var more bool
		if err := t.QueryRowContext(t.ctx, "SELECT tasks <> '' OR EXISTS (SELECT 1 FROM deltas WHERE change_id = c.id AND op NOT IN ('modify','rename')) FROM changes c WHERE id = ?", c.id).Scan(&more); err != nil {
			return err
		}
		if more {
			return problem("A change with “wordsOnly” may only modify or rename requirements that are built, and has no tasks. This is an ordinary change: leave “wordsOnly” out.")
		}
	}
	if err := t.exec("UPDATE changes SET updated_at = ? WHERE id = ?", t.now, c.id); err != nil {
		return err
	}
	return t.indexChange(c.id)
}

// setDeltas checks and replaces what a change does. Everything wrong is said at once.
func (t *tx) setDeltas(change int64, all []FeatureDelta) error {
	var bad Problems
	if err := t.exec("DELETE FROM deltas WHERE change_id = ?", change); err != nil {
		return err
	}
	seen := map[string]bool{}
	for i, d := range all {
		d.Name, d.NewName, d.Text = strings.TrimSpace(d.Name), strings.TrimSpace(d.NewName), strings.TrimSpace(d.Text)
		at := fmt.Sprintf("%s › %s", d.Feature, quote(d.Name))
		id, err := t.feature(d.Feature)
		if err == ErrNotFound {
			bad = append(bad, fmt.Sprintf("%s: there is no feature %q. Name an existing one, or make it in “features”.", at, d.Feature))
			continue
		} else if err != nil {
			return err
		}
		if d.Name == "" {
			bad = append(bad, d.Feature+": a requirement has no name.")
			continue
		}
		if seen[d.Feature+"\n"+d.Name+"\n"+d.Op] {
			bad = append(bad, at+" is there twice.")
			continue
		}
		seen[d.Feature+"\n"+d.Name+"\n"+d.Op] = true
		names, err := list(t.ctx, t, text, "SELECT name FROM requirements WHERE feature_id = ? ORDER BY pos", id)
		if err != nil {
			return err
		}
		built := slices.Contains(names, d.Name)
		switch d.Op {
		case spec.Add:
			if built {
				bad = append(bad, at+" is built already: use op “modify”, with the whole new text.")
			}
		case spec.Modify, spec.Remove, spec.Rename:
			if !built {
				bad = append(bad, fmt.Sprintf("%s is not built, so it cannot be changed: use op “add”, or one of its names: %s.", at, strings.Join(names, "; ")))
			}
			if d.Op == spec.Rename && d.NewName == "" {
				bad = append(bad, at+" is renamed without a newName.")
			}
		default:
			bad = append(bad, fmt.Sprintf("%s: op is add, modify, remove or rename, not “%s”.", at, d.Op))
			continue
		}
		if d.Op == spec.Add || d.Op == spec.Modify {
			for _, p := range spec.Problems(d.Text) {
				bad = append(bad, at+" "+p+".")
			}
		}
		if err := t.exec("INSERT INTO deltas (change_id, feature_id, pos, op, name, new_name, text) VALUES (?, ?, ?, ?, ?, ?, ?)", change, id, i, d.Op, d.Name, d.NewName, d.Text); err != nil {
			return err
		}
	}
	if bad != nil {
		return bad
	}
	return nil
}

// addChange makes a change at the end of a stage.
func (t *tx) addChange(slug, title, stage, origin string) (row, error) {
	if title = strings.TrimSpace(title); title == "" {
		return row{}, problem("A change needs a title.")
	}
	if slug = Slug(slug); slug == "" {
		slug = Slug(title)
	}
	if slug == "" {
		return row{}, problem("%s needs a slug of letters, digits and dashes.", title)
	}
	n, err := t.next()
	if err != nil {
		return row{}, err
	}
	id, err := t.insert(`INSERT INTO changes (project_id, num, slug, title, stage, rank, origin, by, by_kind, created_at, updated_at)
	  VALUES (?1, ?, ?, ?, ?, (SELECT coalesce(max(rank), 0) + 1 FROM changes WHERE project_id = ?1), ?, ?, ?, ?, ?)`,
		t.project.ID, n, slug, title, stage, origin, t.who.Name, t.who.Kind, t.now, t.now)
	if taken(err) == ErrTaken {
		return row{}, problem("There is a change with the slug %q already: revise it by its ref, or choose another slug.", slug)
	}
	return row{id, n, slug, title, stage, false}, err
}

// EditChange alters a change.
func (s *Store) EditChange(ctx context.Context, who Actor, p *Project, ref string, e ChangeEdit) error {
	return s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		if err := t.editChange(&c, e); err != nil {
			return err
		}
		if e.CheckCode != nil {
			return t.note(map[bool]string{true: "to check", false: "checked"}[*e.CheckCode], p.ref(c.num), c.title, "")
		}
		return t.note("edited", p.ref(c.num), c.title, "")
	})
}

// Move puts changes in a stage, in this order, before another change or, without one, at the end. An agent cannot take one
// out of proposed unless the project lets it.
func (s *Store) Move(ctx context.Context, who Actor, p *Project, refs []string, stage, before string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		if stage != "" && !slices.Contains(Stages, stage) {
			return problem("The stage is one of %s.", strings.Join(Stages, ", "))
		}
		found, err := t.changesOf(refs)
		if err != nil {
			return err
		}
		moved := make([]row, 0, len(found))
		for _, c := range found {
			to := stage
			if to == "" {
				to = c.stage
			}
			if (c.stage == Proposed || c.stage == Backlog) && (to == Next || to == Building) {
				if err := t.understood(c.num); err != nil {
					return err
				}
			}
			if err := t.moveTo(&c, to, ""); err != nil {
				return err
			}
			moved = append(moved, c)
		}
		if before == "" && stage == "" {
			before = "end"
		}
		return t.order(moved, before)
	})
}

// order ranks changes just before another, at the "start" of their stage, or at its "end" when before is empty.
func (t *tx) order(moved []row, before string) error {
	if len(moved) == 0 {
		return nil
	}
	ids, err := list(t.ctx, t, func(r scanner) (id int64, err error) { err = r.Scan(&id); return },
		"SELECT id FROM changes WHERE project_id = ? AND stage = ? ORDER BY rank", t.project.ID, moved[0].stage)
	if err != nil {
		return err
	}
	ids = slices.DeleteFunc(ids, func(id int64) bool { return slices.ContainsFunc(moved, func(c row) bool { return c.id == id }) })
	at := len(ids)
	switch before {
	case "", "end":
	case "start":
		at = 0
	default:
		c, err := t.change(before)
		if err != nil {
			return problem("%s is no change here.", before)
		}
		if at = slices.Index(ids, c.id); at < 0 {
			return problem("%s is not in the same stage.", before)
		}
	}
	for i, c := range moved {
		ids = slices.Insert(ids, at+i, c.id)
	}
	for i, id := range ids {
		if err := t.exec("UPDATE changes SET rank = ? WHERE id = ?", i+1, id); err != nil {
			return err
		}
	}
	return nil
}

func (t *tx) moveTo(c *row, stage, note string) error {
	if c.stage == stage {
		return nil
	}
	ref := t.project.ref(c.num)
	if c.words && stage != Dropped && stage != Proposed {
		switch {
		case c.stage == Shipped && stage == Next:
			return nil // the yes that would put it in line was all it needed
		case c.stage == Shipped: // said below
		case t.who.Kind != Human:
			return problem("%s corrects words only: there is nothing to build, and it is done as soon as a person says yes, which only they can.", ref)
		case stage != Next && stage != Shipped:
			return problem("%s corrects words only: there is nothing to plan or to build. Say yes, and the new words are in place, or no.", ref)
		default:
			return t.correct(c, t.who.Name, note)
		}
	}
	if c.stage == Shipped {
		return problem("%s is shipped: what it did is in the features. Make a new change, or restore an earlier revision of the feature.", ref)
	}
	if c.stage == Proposed && t.who.Kind == Agent && !t.project.AgentsAccept && stage != Dropped {
		return problem("%s is proposed and waits for a person's yes in the app. Ask them to accept it there, or to let agents accept in the project's settings.", ref)
	}
	if c.stage == Proposed && t.who.Kind == Agent && stage != Dropped {
		var held bool
		if err := t.QueryRowContext(t.ctx, "SELECT EXISTS (SELECT 1 FROM input_changes x JOIN inputs i ON i.id = x.input_id WHERE x.change_id = ? AND i.trust = 0)", c.id).Scan(&held); err != nil {
			return err
		} else if held {
			return problem("%s answers someone the project does not know, so a person has to accept it.", ref)
		}
	}
	if stage == Shipped {
		return t.ship(c, note)
	}
	if stage != Building && stage != Review {
		if err := t.endWork(c.id); err != nil {
			return err
		}
	}
	if err := t.exec("UPDATE runs SET hold = '', over_at = 0 WHERE change_id = ? AND ended_at = 0", c.id); err != nil {
		return err // it goes on
	}
	verb := "moved"
	if c.stage == Proposed && stage != Dropped {
		verb = "accepted"
	}
	c.stage = stage
	if err := t.exec("UPDATE changes SET stage = ?, updated_at = ? WHERE id = ?", stage, t.now, c.id); err != nil {
		return err
	}
	return t.note(verb, ref, c.title, stage)
}

func (t *tx) endWork(change int64) error {
	return t.exec("UPDATE runs SET ended_at = ? WHERE change_id = ? AND ended_at = 0", t.now, change)
}

// correct puts the new words of a change in place, on the yes of a person, though an agent may have carried it here.
func (t *tx) correct(c *row, by, said string) error {
	was := t.who
	t.who = Actor{UserID: was.UserID, Name: by, Kind: Human}
	defer func() { t.who = was }()
	if err := t.note("accepted", t.project.ref(c.num), c.title, said); err != nil {
		return err
	}
	return t.ship(c, "")
}

const corrected = "(words corrected with "

// ship makes a change true: its features now have what it added, altered and removed.
func (t *tx) ship(c *row, note string) error {
	ref := t.project.ref(c.num)
	evidence := note
	if link, err := text(t.QueryRowContext(t.ctx, "SELECT url FROM links WHERE change_id = ? AND kind IN ('pr','commit') ORDER BY kind = 'pr' DESC, id DESC LIMIT 1", c.id)); err == nil {
		evidence = link
	} else if !noRows(err) {
		return err
	}
	if evidence == "" && t.who.Kind == Agent {
		return problem("%s has no proof that it is built: report its pull request or commit first (report_work, with “links”).", ref)
	}
	if evidence == "" {
		evidence = ref
	}
	type delta struct {
		feature int64
		spec.Delta
	}
	all, err := list(t.ctx, t, func(r scanner) (d delta, err error) {
		err = r.Scan(&d.feature, &d.Op, &d.Name, &d.NewName, &d.Text)
		return
	}, `SELECT feature_id, op, name, new_name, text FROM deltas WHERE change_id = ? ORDER BY CASE op WHEN 'rename' THEN 0 WHEN 'remove' THEN 1 WHEN 'modify' THEN 2 ELSE 3 END, pos`, c.id)
	if err != nil {
		return err
	}
	renamed := map[string]string{}
	for _, d := range all {
		if err := t.revise(d.feature, ref+" "+c.title); err != nil {
			return err
		}
		if c.words { // what built it stays what built it
			had, err := text(t.QueryRowContext(t.ctx, "SELECT evidence FROM requirements WHERE feature_id = ? AND name IN (?, ?)", d.feature, d.Name, renamed[fmt.Sprint(d.feature, d.Name)]))
			if err != nil && !noRows(err) {
				return err
			}
			had, _, _ = strings.Cut(had, corrected)
			evidence = strings.TrimSpace(fmt.Sprintf("%s %s%s, yes from %s on %s)", strings.TrimSpace(had), corrected, ref, t.who.Name, time.Unix(t.now, 0).UTC().Format(time.DateOnly)))
		}
		name := d.Name
		if to := renamed[fmt.Sprint(d.feature, name)]; to != "" {
			name = to // renamed and altered in the same change
		}
		switch d.Op {
		case spec.Rename:
			renamed[fmt.Sprint(d.feature, d.Name)] = d.NewName
			if err = t.exec("UPDATE requirements SET name = ?, evidence = ? WHERE feature_id = ? AND name = ?", d.NewName, evidence, d.feature, d.Name); err == nil {
				err = t.exec("UPDATE tests SET requirement = ? WHERE feature_id = ? AND requirement = ?", d.NewName, d.feature, d.Name)
			}
			if taken(err) == ErrTaken {
				err = problem("%s cannot become %s, which exists.", quote(d.Name), quote(d.NewName))
			}
		case spec.Remove:
			if err = t.exec("DELETE FROM requirements WHERE feature_id = ? AND name = ?", d.feature, name); err == nil {
				err = t.exec("DELETE FROM tests WHERE feature_id = ? AND requirement = ?", d.feature, name)
			}
		default:
			err = t.exec(`INSERT INTO requirements (feature_id, pos, name, text, evidence) VALUES (?1, (SELECT coalesce(max(pos), -1) + 1 FROM requirements WHERE feature_id = ?1), ?, ?, ?)
			  ON CONFLICT (feature_id, name) DO UPDATE SET text = excluded.text, evidence = excluded.evidence`, d.feature, name, d.Text, evidence)
		}
		if err != nil {
			return err
		}
	}
	if err := t.endWork(c.id); err != nil {
		return err
	}
	c.stage = Shipped
	if err := t.exec("UPDATE changes SET stage = 'shipped', shipped_at = ?, updated_at = ? WHERE id = ?", t.now, t.now, c.id); err != nil {
		return err
	}
	if err := t.indexChange(c.id); err != nil {
		return err
	}
	return t.note("shipped", ref, c.title, note)
}

// Start says that someone begins to build changes. It fails whole when one is not ready or someone else is on it.
func (s *Store) Start(ctx context.Context, who Actor, p *Project, refs []string, agent string, takeOver bool) error {
	agent = cmp.Or(strings.TrimSpace(agent), who.Name)
	return s.write(ctx, who, p, func(t *tx) error {
		var bad Problems
		for _, ref := range refs {
			c, err := t.change(ref)
			if err == ErrNotFound {
				says, err := noChange(ctx, t, p, ref)
				if err != nil {
					return err
				}
				bad = append(bad, says)
				continue
			} else if err != nil {
				return err
			}
			if c.stage == Shipped || c.stage == Dropped {
				bad = append(bad, fmt.Sprintf("%s is %s.", ref, c.stage))
				continue
			}
			if c.words {
				bad = append(bad, ref+" corrects words only: there is nothing to build, and a person's yes puts the new words in place.")
				continue
			}
			var other, hold string
			var beat, over int64
			err = t.QueryRowContext(ctx, "SELECT who, beat_at, hold, over_at FROM runs WHERE change_id = ? AND ended_at = 0 ORDER BY id DESC LIMIT 1", c.id).Scan(&other, &beat, &hold, &over)
			if err != nil && !noRows(err) {
				return err
			}
			h := held(hold, over)
			if h.Waits() && other != agent && !takeOver {
				bad = append(bad, fmt.Sprintf("%s is built already, by %s, and waits: %s The work is at %s. Choose another, or take it over with takeOver when a person asks.", ref, other, h.Says(), h.At))
				continue
			}
			if until := h.kept(s.Now()); until > 0 && other != agent && !takeOver {
				bad = append(bad, fmt.Sprintf("%s was built by %s, who goes on with it first now that the main branch is open. Leave it until %s UTC, or take it over with takeOver when a person asks.", ref, other, time.Unix(until, 0).UTC().Format("15:04")))
				continue
			}
			if err == nil && h == nil && other != agent && !takeOver && beat > s.Now().Add(-QuietAfter).Unix() {
				bad = append(bad, fmt.Sprintf("%s is being built by %s. Choose another, or take it over with takeOver when a person asks.", ref, other))
				continue
			}
			if err := t.moveTo(&c, Building, ""); err != nil {
				if p, ok := err.(Problems); ok {
					bad = append(bad, p...)
					continue
				}
				return err
			}
			if err := t.endWork(c.id); err != nil {
				return err
			}
			if err := t.exec("INSERT INTO runs (change_id, user_id, who, started_at, beat_at) VALUES (?, ?, ?, ?, ?)", c.id, who.UserID, agent, t.now, t.now); err != nil {
				return err
			}
			// Whoever begins has the whole brief, with what people wrote: a yes to build it is answered by that.
			if err := t.exec("UPDATE messages SET waits = 0, read_at = iif(read_at = 0, ?, read_at), read_by = iif(read_by = '', ?, read_by) WHERE project_id = ? AND num = ? AND waits = 1 AND wish = 'go'", t.now, agent, p.ID, c.num); err != nil {
				return err
			}
			if err := t.note("started", p.ref(c.num), c.title, agent); err != nil {
				return err
			}
		}
		if bad != nil {
			return bad
		}
		if p.AtOnce > 0 && who.Kind == Agent {
			names, err := list(ctx, t, text, "SELECT ?2 || '-' || c.num || ' (' || r.who || ')' FROM runs r JOIN changes c ON c.id = r.change_id WHERE c.project_id = ?1 AND r.ended_at = 0 AND r.hold = '' AND r.beat_at > ?3 AND c.stage = 'building' ORDER BY c.num",
				p.ID, p.Key, s.Now().Add(-QuietAfter).Unix())
			if err != nil {
				return err
			}
			if len(names) > p.AtOnce {
				return problem("This project lets agents build %d at the same time, and with this it would be %s. Nothing was started: wait until one is in review, or take fewer.", p.AtOnce, strings.Join(names, ", "))
			}
		}
		return nil
	})
}

// Report is what someone at work says of a change.
type Report struct {
	Note  string  `json:"note"`
	Tasks *string `json:"tasks,omitempty"` // the whole checklist; what is done stays done
	// Ticked and Unticked are tasks done now, and not done after all, by number.
	Ticked   []string     `json:"ticked"`
	Unticked []string     `json:"unticked"`
	Links    []Link       `json:"links"`
	Tests    []TestReport `json:"tests"`
	// Waiting says that it is built and cannot go on yet.
	Waiting *Hold `json:"waiting,omitempty"`
	// Stage is review, release, shipped, or next to give it back; empty stays.
	Stage string `json:"stage"`
	// Try is what a person still has to try once it is out; "" says that it was tried and works.
	Try *string `json:"try,omitempty"`
}

// Report keeps the progress of a change.
func (s *Store) Report(ctx context.Context, who Actor, p *Project, ref, agent string, r Report) error {
	return s.write(ctx, who, p, func(t *tx) error {
		found, err := t.changesOf([]string{ref})
		if err != nil {
			return err
		}
		c := found[0]
		// Whoever reports after what it waited for was there goes on with it. While it waits, a word does not end that, but a stage does.
		if err := t.exec("UPDATE runs SET beat_at = ?1, note = CASE WHEN ?2 = '' THEN note ELSE ?2 END, hold = iif(over_at > 0 OR ?4, '', hold), over_at = 0 WHERE change_id = ?3 AND ended_at = 0", t.now, r.Note, c.id, r.Stage != ""); err != nil {
			return err
		}
		was, err := text(t.QueryRowContext(ctx, "SELECT tasks FROM changes WHERE id = ?", c.id))
		if err != nil {
			return err
		}
		if r.Tasks != nil || len(r.Ticked)+len(r.Unticked) > 0 {
			if err := t.editChange(&c, ChangeEdit{Tasks: r.Tasks, Ticked: r.Ticked, Unticked: r.Unticked}); err != nil {
				return err
			}
		}
		for _, l := range r.Links {
			if err := t.link(c.id, l); err != nil {
				return err
			}
		}
		if err := t.report(r.Tests); err != nil {
			return err
		}
		if r.Note != "" {
			if err := t.note("progress", p.ref(c.num), c.title, r.Note); err != nil {
				return err
			}
		}
		if r.Try != nil {
			if err := t.exec("UPDATE changes SET trial = ? WHERE id = ?", strings.TrimSpace(*r.Try), c.id); err != nil {
				return err
			}
			if err := t.note(map[bool]string{true: "tried", false: "to try"}[strings.TrimSpace(*r.Try) == ""], p.ref(c.num), c.title, *r.Try); err != nil {
				return err
			}
		}
		if r.Waiting != nil {
			if r.Stage != "" && r.Stage != Building {
				return problem("“waiting” is for what is built and cannot go on. Leave out the stage: with it the change would be in %s.", r.Stage)
			}
			return t.hold(&c, cmp.Or(strings.TrimSpace(agent), who.Name), *r.Waiting, r.Links)
		}
		if r.Stage != "" {
			if !slices.Contains(Stages, r.Stage) {
				return problem("The stage is one of %s.", strings.Join(Stages, ", "))
			}
			if r.Stage == Review || r.Stage == Release {
				if err := t.clear(c.id, p.ref(c.num)); err != nil {
					return err
				}
			}
			if err := t.moveTo(&c, r.Stage, r.Note); err != nil {
				return err
			}
			return t.merges(&c)
		}
		if err := t.finished(&c, was); err != nil {
			return err
		}
		return t.merges(&c)
	})
}

// finished moves a change on when its last task was done just now and its pull request is merged already: a merge alone
// does not, while there is something to do or to try.
func (t *tx) finished(c *row, was string) error {
	if t.project.AfterMerge == "stay" || c.stage != Building && c.stage != Review {
		return nil
	}
	var now string
	var open, merged int
	if err := t.QueryRowContext(t.ctx, `SELECT tasks, (SELECT count(*) FROM links WHERE change_id = c.id AND kind = 'pr' AND state = 'open'),
	  (SELECT count(*) FROM links WHERE change_id = c.id AND kind = 'pr' AND state = 'merged') FROM changes c WHERE id = ?`, c.id).Scan(&now, &open, &merged); err != nil {
		return err
	}
	before, all := spec.Tasks(was)
	done, tasks := spec.Tasks(now)
	if before == all || done < tasks || open > 0 || merged == 0 {
		return nil
	}
	return t.moveTo(c, t.project.AfterMerge, "")
}

// clear refuses a change whose tasks would ask a person for something they could not act on.
func (t *tx) clear(id int64, ref string) error {
	tasks, err := text(t.QueryRowContext(t.ctx, "SELECT tasks FROM changes WHERE id = ?", id))
	if err != nil {
		return err
	}
	bad := ""
	for _, a := range spec.Asks(tasks) {
		if a.Lacks != "" {
			bad += "\n\n" + strings.TrimSpace(a.Line) + "\nWhat is wrong: " + a.Lacks + "."
		} else if at := spec.Unlinked(a.Text + "\n" + a.Expect + "\n" + strings.Join(a.Steps, "\n")); at != "" {
			bad += "\n\n" + strings.TrimSpace(a.Line) + "\nWhat is wrong: " + spec.WholeAddress(at)
		}
	}
	if bad == "" {
		return nil
	}
	return problem("Nothing was saved. %s would ask a person for something they cannot act on:%s\n\nIf an agent can check it, do so, or put @agent after the number. Otherwise write it for someone who never saw the code, and send the whole checklist in “tasks”:\n\n- [ ] 2.3 @person Add a task by voice with the iPhone locked. Expect: the task is in the Inbox, due on Monday.\n  1. Lock the iPhone.\n  2. Say “Hey Siri, add a task in OpenTodo”, then “rotate tires on Monday”.\n  3. Open OpenTodo and look at the Inbox.", ref, bad)
}

var linkKinds = []string{"issue", "pr", "commit", "branch", "url"}

func (t *tx) link(change int64, l Link) error {
	if !strings.HasPrefix(l.URL, "https://") && !strings.HasPrefix(l.URL, "http://") {
		return problem("A link needs its whole address, not “%s”.", l.URL)
	}
	if l.Kind == "" {
		l.Kind = KindOf(l.URL)
	}
	if !slices.Contains(linkKinds, l.Kind) {
		return problem("The kind of a link is one of %s.", strings.Join(linkKinds, ", "))
	}
	return t.exec(`INSERT INTO links (change_id, kind, url, title, state) VALUES (?, ?, ?, ?, ?)
	  ON CONFLICT (change_id, url) DO UPDATE SET kind = excluded.kind, title = CASE WHEN excluded.title = '' THEN title ELSE excluded.title END, state = CASE WHEN excluded.state = '' THEN state ELSE excluded.state END`,
		change, l.Kind, l.URL, l.Title, l.State)
}

// KindOf says what a GitHub address is.
func KindOf(url string) string {
	for part, kind := range map[string]string{"/issues/": "issue", "/pull/": "pr", "/commit/": "commit", "/tree/": "branch"} {
		if strings.HasPrefix(url, "https://github.com/") && strings.Contains(url, part) {
			return kind
		}
	}
	return "url"
}

// SetLinks adds links to a change, or brings their state up to date.
func (s *Store) SetLinks(ctx context.Context, who Actor, p *Project, ref string, links []Link) error {
	return s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		for _, l := range links {
			if err := t.link(c.id, l); err != nil {
				return err
			}
			if err := t.note("linked", p.ref(c.num), c.title, l.URL); err != nil {
				return err
			}
		}
		return t.merges(&c)
	})
}

// DeleteChange removes a change that is not shipped.
func (s *Store) DeleteChange(ctx context.Context, who Actor, p *Project, ref string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		if c.stage == Shipped {
			return problem("%s is shipped and part of the history.", p.ref(c.num))
		}
		if err := t.unindex("change", p.ref(c.num)); err != nil {
			return err
		}
		if err := t.exec("DELETE FROM messages WHERE project_id = ? AND num = ?", p.ID, c.num); err != nil {
			return err
		}
		if err := t.exec("DELETE FROM changes WHERE id = ?", c.id); err != nil {
			return err
		}
		return t.note("deleted", p.ref(c.num), c.title, "")
	})
}
