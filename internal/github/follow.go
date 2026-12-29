package github

import (
	"context"
	"fmt"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// Follower keeps projects and their repositories in step: it links pull requests to the changes they name, moves those
// on, and reads the specs again when they changed.
type Follower struct {
	Client *Client
	Store  *store.Store
	Log    *slog.Logger

	mu    sync.Mutex // one sync at a time: a repository is large
	last  map[string]string
	next  map[int64]time.Time
	heard map[int64]time.Time // until when the replies under issues were read
	took  map[int64]string    // the repository whose open issues were all taken in
}

// Every is how often GitHub is asked: up to three requests for each repository.
const Every = time.Minute

var bot = store.Actor{Name: "GitHub", Kind: store.System}

// Ready says whether there is a token.
func (f *Follower) Ready() bool { return f.Client.Token() != "" }

// CreateIssue makes an issue.
func (f *Follower) CreateIssue(ctx context.Context, repo, title, body string) (string, error) {
	return f.Client.CreateIssue(ctx, repo, title, body)
}

// Sync reads the project's repository again.
func (f *Follower) Sync(ctx context.Context, who store.Actor, p *store.Project) (store.Imported, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	files, err := f.Client.Files(ctx, p.Repo, func(name string) bool { return store.ImportName(name) != "" })
	if err != nil {
		return store.Imported{}, store.Problems{err.Error()}
	}
	got, err := f.Store.Import(ctx, who, p, files)
	if err != nil {
		return got, err
	}
	_, _, err = f.Store.Check(ctx, p)
	return got, err
}

// Run follows until it is told to stop.
func (f *Follower) Run(ctx context.Context) {
	f.last, f.next, f.heard, f.took = map[string]string{}, map[int64]time.Time{}, map[int64]time.Time{}, map[int64]string{}
	for tick := time.NewTicker(Every); ; {
		select {
		case <-ctx.Done():
			tick.Stop()
			return
		case <-tick.C:
		}
		if !f.Ready() {
			continue
		}
		all, err := f.Store.AllProjects(ctx)
		if err != nil {
			f.Log.Warn("cannot list the projects", "error", err)
			continue
		}
		for _, p := range all {
			if p.Repo == "" || time.Now().Before(f.next[p.ID]) {
				continue
			}
			f.next[p.ID] = time.Time{}
			if err := f.pass(ctx, &p); err != nil && ctx.Err() == nil {
				f.Log.Warn("cannot follow a repository", "project", p.Slug, "error", err)
				f.next[p.ID] = time.Now().Add(10 * time.Minute)
			}
		}
	}
}

func (f *Follower) pass(ctx context.Context, p *store.Project) error {
	if err := f.steps(ctx, p); err != nil {
		return err
	}
	pulls, err := f.Client.Pulls(ctx, p.Repo)
	if err != nil {
		return err
	}
	if err := Follow(ctx, f.Store, p, pulls); err != nil {
		return err
	}
	if err := f.contributed(ctx, p, pulls); err != nil {
		return err
	}
	if p.Issues != store.IssuesOff {
		at := p.Repo + " " + p.Issues + " " + p.Trusted // all are looked at again when who may come in changed
		all, err := f.Client.Issues(ctx, p.Repo, f.took[p.ID] != at)
		if err == nil {
			err = f.Store.TakeIssues(ctx, bot, p, all)
		}
		if err != nil {
			return err
		}
		f.took[p.ID] = at
	}
	if err := f.replies(ctx, p); err != nil {
		return err
	}
	if p.Synced == 0 {
		return nil // nobody asked to read its specs
	}
	at, err := f.Client.Last(ctx, p.Repo, "openspec")
	if err != nil || at == "" || at == f.last[p.Slug] {
		return err
	}
	if f.last[p.Slug] != "" || time.Since(time.Unix(p.Synced, 0)) > time.Hour { // right after a start, only if it is long ago
		got, err := f.Sync(ctx, bot, p)
		if err != nil {
			return err
		}
		f.Log.Info("read a repository again", "project", p.Slug, "got", got.String())
	}
	f.last[p.Slug] = at
	return nil
}

// replies asks what people wrote under issues, only while a rule has answered one lately.
func (f *Follower) replies(ctx context.Context, p *store.Project) error {
	at, err := f.Store.Awaited(ctx, p)
	if err != nil || at == 0 {
		return err
	}
	since, now := time.Unix(at, 0), time.Now()
	if last := f.heard[p.ID]; last.After(since) {
		since = last
	}
	all, err := f.Client.Replies(ctx, p.Repo, since)
	if err == nil {
		err = f.Store.TakeReplies(ctx, bot, p, all)
	}
	if err == nil {
		f.heard[p.ID] = now.Add(-10 * time.Minute) // their clock is not ours
	}
	return err
}

// contributed brings in the pull requests of people from outside that no change knows, so that they are seen before
// somebody merges them.
func (f *Follower) contributed(ctx context.Context, p *store.Project, pulls []Pull) error {
	known, err := f.Store.Sources(ctx, p)
	if err != nil {
		return err
	}
	var all []store.Issue
	for _, pull := range pulls {
		ref, have := known[pull.URL]
		if !pull.outside() || (have && (ref == "" || pull.State == "open")) || (!have && pull.State != "open") {
			continue
		}
		i := store.Issue{URL: pull.URL, Text: strings.TrimSpace(pull.Title + "\n\n" + pull.Body), By: pull.User.Login, Pull: true, Closed: pull.State != "open", Merged: pull.Merged != nil}
		if !have {
			if i.Files, err = f.Client.PullFiles(ctx, p.Repo, pull.Number, func(name string) bool {
				return strings.HasPrefix(store.ImportName(name), "changes/")
			}); err != nil {
				return err
			}
		}
		all = append(all, i)
	}
	return f.Store.TakePulls(ctx, bot, p, all, known)
}

// Follow links pull requests to the changes they name and moves these: to review with an open one, to shipped when all
// of them are merged and no task is open.
func Follow(ctx context.Context, s *store.Store, p *store.Project, pulls []Pull) error {
	names := regexp.MustCompile(`(?i)\b` + p.Key + `-(\d+)\b`)
	changes, err := s.Changes(ctx, p, "", 0)
	if err != nil {
		return err
	}
	for i := range changes {
		c := &changes[i]
		if c.WordsOnly {
			continue // no pull request builds it, and none says yes to it
		}
		moved := false
		for _, pull := range pulls {
			if c.Work != nil && c.Work.Hold.Waits() && strings.EqualFold(c.Work.Hold.Pull, pull.URL) && pull.State != "open" {
				if err := s.Settled(ctx, bot, p, c.Ref, pull.URL); err != nil {
					return err
				}
			}
			link := slices.IndexFunc(c.Links, func(l store.Link) bool { return l.URL == pull.URL })
			if link < 0 && !named(names, pull, c.Ref) || link >= 0 && c.Links[link].State == pull.Now() {
				continue
			}
			if link < 0 && p.AgentsMerge && pull.outside() {
				continue // anyone can write a number in a title, and agents merge what is linked here
			}
			if link < 0 && pull.Merged != nil {
				if at, err := time.Parse(time.RFC3339, *pull.Merged); err == nil && at.Unix() < c.Created {
					continue // it names the number of something older
				}
			}
			l := store.Link{Kind: "pr", URL: pull.URL, Title: pull.Title, State: pull.Now()}
			if err := s.SetLinks(ctx, bot, p, c.Ref, []store.Link{l}); err != nil {
				return err
			}
			if link < 0 {
				c.Links = append(c.Links, l)
			} else {
				c.Links[link] = l
			}
			moved = true
		}
		if !moved {
			continue
		}
		open, merged := 0, ""
		for _, l := range c.Links {
			if l.Kind == "pr" && l.State == "open" {
				open++
			} else if l.Kind == "pr" && l.State == "merged" {
				merged = l.URL
			}
		}
		if c.Stage == store.Proposed && (open > 0 || merged == "") {
			continue // merged, whoever keeps the repository said yes
		}
		stage := ""
		switch {
		case open > 0 && c.Stage != store.Review:
			stage = store.Review
		case open == 0 && merged != "" && p.AfterMerge != "stay" && c.Stage != store.Release && c.Done == c.Tasks: // what is left to do, or to try, keeps it where it is
			stage = p.AfterMerge
		case c.Stage == store.Proposed:
			stage = store.Building
		}
		if stage != "" {
			if err := s.Move(ctx, bot, p, []string{c.Ref}, stage, ""); err != nil {
				return fmt.Errorf("%s: %w", c.Ref, err)
			}
		}
	}
	return nil
}

func named(names *regexp.Regexp, p Pull, ref string) bool {
	for _, m := range names.FindAllString(p.Title+"\n"+p.Head.Ref+"\n"+p.Body, -1) {
		if strings.EqualFold(m, ref) {
			return true
		}
	}
	return false
}
