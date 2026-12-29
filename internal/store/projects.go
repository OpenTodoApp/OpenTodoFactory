package store

import (
	"context"
	"database/sql"
	"errors"
	"regexp"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Project is a product: its features, the changes to come, and what people say about it.
type Project struct {
	ID      int64  `json:"-"`
	Slug    string `json:"slug"`
	Key     string `json:"key"` // starts every number: OT-12
	Name    string `json:"name"`
	Purpose string `json:"purpose"`
	// Guide is what every agent is told before it works here.
	Guide string `json:"guide"`
	Hue   string `json:"hue"`
	Repo  string `json:"repo"` // owner/name on GitHub
	// AgentsAccept lets agents put changes in the pipeline without a person's yes.
	AgentsAccept bool `json:"agentsAccept"`
	// AfterMerge is where a change goes when all its pull requests are merged: stay, release or shipped.
	AfterMerge string `json:"afterMerge"`
	// Issues is which issues of the repository come in, and Trusted whose besides those who may write to it.
	Issues  string `json:"issues"`
	Trusted string `json:"trusted"`
	// Auto is what agents, and the server's own model, do with what comes in without being asked.
	Auto string `json:"auto"`
	// Starts lets agents that look for something to do begin what is accepted, without being asked for it; AtOnce is how
	// many changes they build at the same time, 0 for no limit.
	Starts bool `json:"starts"`
	AtOnce int  `json:"atOnce"`
	// AgentsMerge lets agents merge the pull request of an accepted change once its checks pass; otherwise a person does. New projects begin with it.
	AgentsMerge bool  `json:"agentsMerge"`
	Synced      int64 `json:"synced"`
	// Closed is why nothing goes to the main branch now, empty while it is open; ClosedBy said so at ClosedAt.
	Closed   string `json:"closed"`
	ClosedBy string `json:"closedBy"`
	ClosedAt int64  `json:"closedAt"`
	// Role is what the person who asks may do.
	Role string `json:"role"`
}

const projectColumns = `SELECT p.id, p.slug, p.key, p.name, p.purpose, p.guide, p.hue, p.repo, p.agents_accept, p.after_merge, p.issues, p.trusted, p.auto, p.starts, p.at_once, p.agents_merge, p.synced_at, p.closed_why, p.closed_by, p.closed_at,
  CASE WHEN u.role = 'owner' THEN 'admin' ELSE m.role END
  FROM projects p JOIN users u ON u.id = ? LEFT JOIN members m ON m.project_id = p.id AND m.user_id = u.id
  WHERE (u.role = 'owner' OR m.role IS NOT NULL) `

func scanProject(r scanner) (Project, error) {
	var p Project
	err := r.Scan(&p.ID, &p.Slug, &p.Key, &p.Name, &p.Purpose, &p.Guide, &p.Hue, &p.Repo, &p.AgentsAccept, &p.AfterMerge, &p.Issues, &p.Trusted, &p.Auto, &p.Starts, &p.AtOnce, &p.AgentsMerge, &p.Synced, &p.Closed, &p.ClosedBy, &p.ClosedAt, &p.Role)
	return p, err
}

// Projects are those a person can see.
func (s *Store) Projects(ctx context.Context, user int64) ([]Project, error) {
	return list(ctx, s.rd, scanProject, projectColumns+"ORDER BY p.name COLLATE NOCASE", user)
}

// Project is one a person can see, by its slug or its key.
func (s *Store) Project(ctx context.Context, user int64, name string) (*Project, error) {
	p, err := one(scanProject(s.rd.QueryRowContext(ctx, projectColumns+"AND (p.slug = ? OR p.key = ?)", user, name, strings.ToUpper(name))))
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// AllProjects are every project, for the server's own work.
func (s *Store) AllProjects(ctx context.Context) ([]Project, error) {
	return list(ctx, s.rd, scanProject, `SELECT id, slug, key, name, purpose, guide, hue, repo, agents_accept, after_merge, issues, trusted, auto, starts, at_once, agents_merge, synced_at, closed_why, closed_by, closed_at, 'admin' FROM projects`)
}

var (
	keyFits  = regexp.MustCompile(`^[A-Z][A-Z0-9]{1,5}$`)
	repoFits = regexp.MustCompile(`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`)
)

func (p *Project) check() error {
	var all Problems
	p.Name, p.Repo = strings.TrimSpace(p.Name), strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(p.Repo), "https://github.com/"), ".git")
	p.Key = strings.ToUpper(strings.TrimSpace(p.Key))
	if p.Name == "" || len(p.Name) > 100 {
		all = append(all, "A project needs a name of up to 100 characters.")
	}
	if !keyFits.MatchString(p.Key) {
		all = append(all, "The key is 2 to 6 letters or digits, starting with a letter, such as OT.")
	}
	if p.Issues == "" {
		p.Issues = IssuesOff
	}
	if p.Auto == "" {
		p.Auto = AutoOff
	}
	if p.AfterMerge == "" {
		p.AfterMerge = Shipped
	}
	if !slices.Contains([]string{"stay", Release, Shipped}, p.AfterMerge) {
		all = append(all, "After the merge a change stays, goes to release or is shipped.")
	}
	if !slices.Contains([]string{IssuesOff, IssuesTrusted, IssuesAll}, p.Issues) || !slices.Contains([]string{AutoOff, AutoDiscuss, AutoPropose}, p.Auto) {
		all = append(all, "The issues to take are off, trusted or all; what the AI does by itself is off, discuss or propose.")
	}
	if p.Repo != "" && !repoFits.MatchString(p.Repo) {
		all = append(all, "The repository is written owner/name.")
	}
	if all != nil {
		return all
	}
	return nil
}

func taken(err error) error {
	if err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed") {
		return ErrTaken
	}
	return err
}

// AddProject makes a project; whoever makes it is its admin.
func (s *Store) AddProject(ctx context.Context, who Actor, p Project) (*Project, error) {
	if err := p.check(); err != nil {
		return nil, err
	}
	if p.Slug = Slug(p.Name); p.Slug == "" {
		p.Slug = strings.ToLower(p.Key)
	}
	if p.Hue == "" {
		p.Hue = "teal"
	}
	r, err := s.db.ExecContext(ctx, "INSERT INTO projects (slug, key, name, purpose, guide, hue, repo, agents_merge, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
		p.Slug, p.Key, p.Name, p.Purpose, p.Guide, p.Hue, p.Repo, s.Now().Unix())
	if err != nil {
		return nil, taken(err)
	}
	if p.ID, err = r.LastInsertId(); err != nil {
		return nil, err
	}
	if _, err := s.db.ExecContext(ctx, "INSERT INTO members VALUES (?, ?, 'admin')", p.ID, who.UserID); err != nil {
		return nil, err
	}
	return s.Project(ctx, who.UserID, p.Slug)
}

// SetProject changes what a project says of itself.
func (s *Store) SetProject(ctx context.Context, who Actor, p Project) error {
	if err := p.check(); err != nil {
		return err
	}
	return s.write(ctx, who, &p, func(t *tx) error {
		if err := t.exec("UPDATE projects SET key = ?, name = ?, purpose = ?, guide = ?, hue = ?, repo = ?, agents_accept = ?, after_merge = ?, issues = ?, trusted = ?, auto = ?, starts = ?, at_once = ?, agents_merge = ? WHERE id = ?",
			p.Key, p.Name, p.Purpose, p.Guide, p.Hue, p.Repo, p.AgentsAccept, p.AfterMerge, p.Issues, p.Trusted, p.Auto, p.Starts, max(p.AtOnce, 0), p.AgentsMerge, p.ID); err != nil {
			return taken(err)
		}
		return t.note("project", "", p.Name, "")
	})
}

// DeleteProject removes a project and everything in it.
func (s *Store) DeleteProject(ctx context.Context, id int64) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM projects WHERE id = ?", id)
	return err
}

// Person is someone in a project.
type Person struct {
	User
	In string `json:"in"` // their role in the project
}

// Members are the people of a project.
func (s *Store) Members(ctx context.Context, project int64) ([]Person, error) {
	return list(ctx, s.rd, func(r scanner) (Person, error) {
		var p Person
		err := r.Scan(&p.ID, &p.Email, &p.Name, &p.Role, &p.In)
		return p, err
	}, `SELECT u.id, u.email, u.name, u.role, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY u.name COLLATE NOCASE`, project)
}

// SetMember changes what someone may do in a project; an empty role takes them out. The last admin stays.
func (s *Store) SetMember(ctx context.Context, who Actor, p *Project, user int64, role string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		var admins int
		if err := t.QueryRowContext(ctx, "SELECT count(*) FROM members WHERE project_id = ? AND role = 'admin' AND user_id <> ?", p.ID, user).Scan(&admins); err != nil {
			return err
		}
		if admins == 0 && role != Admin {
			return problem("The project needs at least one admin.")
		}
		if role == "" {
			return t.exec("DELETE FROM members WHERE project_id = ? AND user_id = ?", p.ID, user)
		}
		return t.exec("INSERT INTO members VALUES (?, ?, ?) ON CONFLICT (project_id, user_id) DO UPDATE SET role = excluded.role", p.ID, user, role)
	})
}

// Event is one thing that was done.
type Event struct {
	ID     int64  `json:"id"`
	At     int64  `json:"at"`
	By     string `json:"by"`
	ByKind string `json:"byKind"`
	Verb   string `json:"verb"`
	Ref    string `json:"ref"`
	Title  string `json:"title"`
	Note   string `json:"note"`
}

// Events are the history of a project, or of one thing in it, newest first, before an id when it is not 0.
func (s *Store) Events(ctx context.Context, project int64, ref string, before int64, limit int) ([]Event, error) {
	return list(ctx, s.rd, func(r scanner) (Event, error) {
		var e Event
		err := r.Scan(&e.ID, &e.At, &e.By, &e.ByKind, &e.Verb, &e.Ref, &e.Title, &e.Note)
		return e, err
	}, `SELECT id, at, by, by_kind, verb, ref, title, note FROM events WHERE project_id = ? AND (? = '' OR ref = ?) AND (? = 0 OR id < ?) ORDER BY id DESC LIMIT ?`,
		project, ref, ref, before, before, limit)
}

// Counts are the project in numbers.
type Counts struct {
	Features     int            `json:"features"`
	Requirements int            `json:"requirements"`
	Scenarios    int            `json:"-"`
	Tests        map[string]int `json:"tests"`
	Stages       map[string]int `json:"stages"`
	Inputs       int            `json:"inputs"`
	Findings     int            `json:"findings"`
	Decisions    int            `json:"decisions"` // that wait for a person
	Trials       int            `json:"trials"`    // shipped, and somebody has to try it
	Feedback     int            `json:"feedback"`  // of the inputs
	Working      int            `json:"working"`   // changes somebody is on
}

// Counts counts a project.
func (s *Store) Counts(ctx context.Context, project int64) (Counts, error) {
	c := Counts{Tests: map[string]int{}, Stages: map[string]int{}}
	err := s.rd.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM features WHERE project_id = ?1),
	  (SELECT count(*) FROM requirements r JOIN features f ON f.id = r.feature_id WHERE f.project_id = ?1),
	  (SELECT count(*) FROM inputs WHERE project_id = ?1 AND state = 'new'),
	  (SELECT count(*) FROM findings WHERE project_id = ?1 AND state = 'open'),
	  (SELECT count(*) FROM decisions WHERE project_id = ?1 AND state IN ('open','heard')),
	  (SELECT count(*) FROM inputs WHERE project_id = ?1 AND state = 'new' AND kind = 'feedback'),
	  (SELECT count(DISTINCT r.change_id) FROM runs r JOIN changes c ON c.id = r.change_id WHERE c.project_id = ?1 AND r.ended_at = 0 AND r.hold = '')`, project).Scan(&c.Features, &c.Requirements, &c.Inputs, &c.Findings, &c.Decisions, &c.Feedback, &c.Working)
	if err != nil {
		return c, err
	}
	tries, err := list(ctx, s.rd, func(r scanner) (n int, err error) {
		var trial, tasks string
		if err = r.Scan(&trial, &tasks); err == nil && toTry(trial, spec.Asks(tasks)) {
			n = 1
		}
		return n, err
	}, "SELECT trial, tasks FROM changes c WHERE project_id = ? AND "+mayTry, project)
	if err != nil {
		return c, err
	}
	for _, n := range tries {
		c.Trials += n
	}
	for q, into := range map[string]map[string]int{
		"SELECT stage, count(*) FROM changes WHERE project_id = ? GROUP BY stage": c.Stages,
		"SELECT t.state, count(DISTINCT f.id || ' ' || CASE t.ref WHEN '' THEN t.id ELSE t.ref END) FROM tests t JOIN features f ON f.id = t.feature_id WHERE f.project_id = ? GROUP BY t.state": c.Tests,
	} {
		type pair struct {
			name string
			n    int
		}
		all, err := list(ctx, s.rd, func(r scanner) (p pair, err error) { err = r.Scan(&p.name, &p.n); return }, q, project)
		if err != nil {
			return c, err
		}
		for _, p := range all {
			into[p.name] = p.n
		}
	}
	return c, nil
}

func noRows(err error) bool { return errors.Is(err, sql.ErrNoRows) }
