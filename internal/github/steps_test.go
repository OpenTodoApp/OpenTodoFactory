package github

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"log/slog"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// An approval on GitHub closes the entry; before it was seen waiting, nothing GitHub says does.
func TestAStepEndsAsGitHubSays(t *testing.T) {
	ctx := context.Background()
	s, err := store.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	u, _ := s.AddOwner(ctx, "a@example.org", "Ada", "x")
	p, err := s.AddProject(ctx, store.Actor{UserID: u.ID, Name: "Ada", Kind: store.Human}, store.Project{Name: "P", Key: "PX", Repo: "a/b"})
	if err != nil {
		t.Fatal(err)
	}
	run, reviews, asked := "", "[]", 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked++
		switch {
		case strings.HasSuffix(r.URL.Path, "/repos/a/b/actions/runs/7"):
			_, _ = w.Write([]byte(run))
		case strings.HasSuffix(r.URL.Path, "/repos/a/b/actions/runs/7/approvals"):
			_, _ = w.Write([]byte(reviews))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()
	c := New(func() string { return "secret" })
	c.Base = srv.URL
	f := &Follower{Client: c, Store: s, Log: slog.New(slog.DiscardHandler)}
	put := func(page string) store.Decision {
		t.Helper()
		d, there, err := s.RequestStep(ctx, store.Actor{UserID: u.ID, Name: "Claude", Kind: store.Agent}, p, store.Decision{Question: "Approve it", Context: "It is ready.", Step: &store.Step{Pages: []store.Page{{Label: "Approve", URL: page}}}}, "It stays.")
		if err != nil || there {
			t.Fatal(there, err)
		}
		return d
	}
	const waits, goes, failed, cancelled = `{"status":"waiting"}`, `{"status":"in_progress"}`, `{"status":"completed","conclusion":"failure"}`, `{"status":"completed","conclusion":"cancelled"}`
	for name, v := range map[string]struct {
		all                     []string
		reviews, state, how, by string
	}{
		"approved":            {[]string{waits, goes}, `[{"state":"approved","user":{"login":"ada"}}]`, store.Decided, store.StepDone, "ada"},
		"rejected":            {[]string{waits, failed}, `[{"state":"rejected","user":{"login":"ada"}}]`, store.Decided, store.StepRejected, "ada"},
		"rejected before":     {[]string{waits, goes}, `[{"state":"rejected","user":{"login":"bob"}},{"state":"approved","user":{"login":"ada"}}]`, store.Decided, store.StepDone, "ada"},
		"by one of two":       {[]string{waits, goes}, `[{"state":"approved","user":{"login":"bob"}},{"state":"approved","user":{"login":"ada"}}]`, store.Decided, store.StepDone, "GitHub"},
		"failed later":        {[]string{waits, failed}, `[{"state":"approved","user":{"login":"ada"}}]`, store.Decided, store.StepDone, "ada"},
		"cancelled":           {[]string{waits, cancelled}, `[]`, store.Withdrawn, "", "GitHub"},
		"not there yet":       {[]string{goes}, `[{"state":"approved","user":{"login":"ada"}}]`, store.Asked, "", ""},
		"still waits":         {[]string{waits, waits}, `[]`, store.Asked, "", ""},
		"GitHub says nothing": {[]string{waits, `no`}, `[]`, store.Asked, "", ""},
	} {
		d := put("https://github.com/A/b/actions/runs/7")
		reviews = v.reviews
		for _, run = range v.all {
			if err := f.steps(ctx, p); err != nil {
				t.Fatal(name, err)
			}
		}
		all, err := s.Decisions(ctx, p, "")
		if err != nil {
			t.Fatal(err)
		}
		if got := all[0]; got.Ref != d.Ref || got.State != v.state || got.Answer != v.how || got.DecidedBy != v.by || got.Step.Seen != (v.state != store.Asked) {
			t.Errorf("%s: %+v %+v", name, got, got.Step)
		}
		_, _ = s.Withdraw(ctx, bot, p, d.Ref)
	}
	// Another repository is none of this project's business.
	asked = 0
	put("https://github.com/a/other/actions/runs/7")
	if err := f.steps(ctx, p); err != nil || asked != 0 {
		t.Errorf("it asked for another repository: %d %v", asked, err)
	}
}
