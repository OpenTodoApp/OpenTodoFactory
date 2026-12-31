package github

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

func ptr[T any](v T) *T { return &v }

func TestAPullRequestMovesTheChangeItNames(t *testing.T) {
	ctx := context.Background()
	s, err := store.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	u, _ := s.AddOwner(ctx, "a@example.org", "Ada", "x")
	ada := store.Actor{UserID: u.ID, Name: "Ada", Kind: store.Human}
	p, err := s.AddProject(ctx, ada, store.Project{Name: "P", Key: "PX"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.Propose(ctx, ada, p, store.Proposal{Features: []store.ProposedFeature{{Slug: "f", FeatureEdit: store.FeatureEdit{Purpose: ptr("F")}}},
		Changes: []store.ProposedChange{{Slug: "one", ChangeEdit: store.ChangeEdit{Title: ptr("One"), Requirements: &[]store.FeatureDelta{{Feature: "f", Delta: spec.Delta{Op: spec.Add, Name: "R", Text: "It SHALL work.\n\n#### Scenario: S\n- **WHEN** a\n- **THEN** b"}}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	stage := func(want string, pulls ...Pull) {
		t.Helper()
		if err := Follow(ctx, s, p, pulls); err != nil {
			t.Fatal(err)
		}
		if c, err := s.Change(ctx, p, "one"); err != nil || c.Stage != want {
			t.Fatalf("%s, not %s (%v)", c.Stage, want, err)
		}
	}
	stage(store.Backlog, Pull{URL: "https://github.com/a/b/pull/1", Title: "px-12 something else", State: "open"})
	// Where agents merge, a stranger's number in a title links nothing.
	stranger := Pull{URL: "https://github.com/a/b/pull/3", Title: "px-1", State: "open", Association: "NONE"}
	stranger.User.Login = "eve"
	p.AgentsMerge = true
	stage(store.Backlog, stranger)
	p.AgentsMerge = false
	// What is built and waits for another pull request goes on when that is merged.
	if err := s.Start(ctx, ada, p, []string{"one"}, "Claude", false); err != nil {
		t.Fatal(err)
	}
	other := Pull{URL: "https://github.com/a/b/pull/9", Title: "First this", State: "open"}
	if err := s.Report(ctx, ada, p, "one", "Claude", store.Report{Waiting: &store.Hold{Why: store.HoldPull, Note: "It needs the other.", At: "branch one", Pull: other.URL}}); err != nil {
		t.Fatal(err)
	}
	for _, waits := range []bool{true, false} {
		stage(store.Building, other)
		if c, err := s.Change(ctx, p, "one"); err != nil || c.Work.Hold.Waits() != waits {
			t.Fatalf("it waits: not %v (%v)", waits, err)
		}
		other.State, other.Merged = "closed", ptr("2100-01-01T00:00:00Z")
	}
	stage(store.Review, Pull{URL: "https://github.com/a/b/pull/2", Title: "Do it (px-1)", State: "open"})
	stage(store.Shipped, Pull{URL: "https://github.com/a/b/pull/2", Title: "Do it", State: "closed", Merged: ptr("2100-01-01T00:00:00Z")})
	if f, _ := s.Feature(ctx, p.ID, "f"); f.Built != 1 {
		t.Fatal("it shipped and is not built")
	}
}

func TestFilesReadsOnlyWhatIsWanted(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		z := gzip.NewWriter(w)
		a := tar.NewWriter(z)
		for _, name := range []string{"a-b-123/openspec/specs/x/spec.md", "a-b-123/main.go"} {
			_ = a.WriteHeader(&tar.Header{Name: name, Mode: 0o600, Size: 2, Typeflag: tar.TypeReg})
			_, _ = a.Write([]byte("hi"))
		}
		_ = a.Close()
		_ = z.Close()
	}))
	defer srv.Close()
	c := New(func() string { return "secret" })
	c.Base = srv.URL
	got, err := c.Files(context.Background(), "a/b", func(n string) bool { return store.ImportName(n) != "" })
	if err != nil || len(got) != 1 || got["openspec/specs/x/spec.md"] != "hi" {
		t.Fatalf("%v %v", got, err)
	}
	c.Token = func() string { return "wrong" }
	if _, err := c.Files(context.Background(), "a/b", nil); err == nil {
		t.Fatal("a wrong token went unnoticed")
	}
}

func TestRepliesAreOnlyThoseOfPeople(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if q := r.URL.Query(); r.URL.Path != "/repos/a/b/issues/comments" || q.Get("since") != "2026-01-02T00:00:00Z" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = w.Write([]byte(`[{"html_url":"https://github.com/a/b/issues/7#issuecomment-1","body":"It still happens.","created_at":"2026-01-02T03:04:05Z","user":{"login":"eve","type":"User"}},
			{"html_url":"https://github.com/a/b/issues/7#issuecomment-2","body":"Built.","created_at":"2026-01-02T03:04:05Z","user":{"login":"ci","type":"Bot"}},
			{"html_url":"https://github.com/a/b/issues/7#issuecomment-3","body":"It is solved.","created_at":"2026-01-02T03:04:05Z","user":{"login":"ada","type":"User"},"performed_via_github_app":{"id":1}}]`))
	}))
	defer srv.Close()
	c := New(func() string { return "secret" })
	c.Base = srv.URL
	got, err := c.Replies(context.Background(), "a/b", time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC))
	if err != nil || len(got) != 1 || got[0].Issue != "https://github.com/a/b/issues/7" || got[0].By != "eve" || got[0].Text != "It still happens." {
		t.Fatalf("%+v %v", got, err)
	}
}
