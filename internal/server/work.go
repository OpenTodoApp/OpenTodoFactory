package server

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/agent"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/dossier"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// workRoutes are what the panel shows and does. Agents have the tools instead: what a person decides is refused to them here.
func (s *Server) workRoutes() {
	s.in("GET /features", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Features(r.Context(), p.ID)
		return s.ok(w, all, err)
	})
	s.in("GET /features/{slug}", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		f, err := s.Store.Feature(r.Context(), p.ID, r.PathValue("slug"))
		return s.ok(w, f, err)
	})
	s.byHand("POST /arrange", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in map[string][]string
		if err := read(r, &in); err != nil {
			return err
		}
		_, err := s.Store.Arrange(r.Context(), v.actor(), p, in)
		return s.ok(w, nil, err)
	})
	s.byHand("PUT /features/{slug}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.FeatureEdit
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.EditFeature(r.Context(), v.actor(), p, r.PathValue("slug"), in))
	})
	s.byHand("DELETE /features/{slug}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.DeleteFeature(r.Context(), v.actor(), p, r.PathValue("slug")))
	})
	s.in("GET /features/{slug}/revisions", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Revisions(r.Context(), p.ID, r.PathValue("slug"))
		return s.ok(w, all, err)
	})
	s.byHand("POST /features/{slug}/revisions/{rev}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		rev, _ := strconv.ParseInt(r.PathValue("rev"), 10, 64)
		return s.ok(w, nil, s.Store.Restore(r.Context(), v.actor(), p, r.PathValue("slug"), rev))
	})
	s.in("GET /features/{slug}/document", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		f, err := s.Store.Feature(r.Context(), p.ID, r.PathValue("slug"))
		if err != nil {
			return err
		}
		return markdown(w, f.Slug, dossier.FeatureDoc(f))
	})
	s.in("GET /changes", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Changes(r.Context(), p, r.FormValue("stage"), 200)
		return s.ok(w, all, err)
	})
	s.in("GET /trace/{ref}", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		t, err := s.Store.Trace(r.Context(), p, r.PathValue("ref"))
		return s.ok(w, t, err)
	})
	s.in("GET /queue", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		q, err := s.Store.Queue(r.Context(), p)
		return s.ok(w, q, err)
	})
	s.in("GET /ready", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		ready, blocked, err := s.Store.Ready(r.Context(), p)
		return s.ok(w, map[string]any{"ready": ready, "blocked": blocked}, err)
	})
	s.in("GET /changes/{ref}", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		c, err := s.Store.Change(r.Context(), p, r.PathValue("ref"))
		return s.ok(w, c, err)
	})
	s.byHand("PUT /changes/{ref}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.ChangeEdit
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.EditChange(r.Context(), v.actor(), p, r.PathValue("ref"), in))
	})
	s.byHand("DELETE /changes/{ref}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.DeleteChange(r.Context(), v.actor(), p, r.PathValue("ref")))
	})
	s.byHand("POST /changes/{ref}/links", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in []store.Link
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.SetLinks(r.Context(), v.actor(), p, r.PathValue("ref"), in))
	})
	s.byHand("POST /move", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Refs   []string `json:"refs"`
			Stage  string   `json:"stage"`
			Before string   `json:"before"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.Move(r.Context(), v.actor(), p, in.Refs, in.Stage, in.Before))
	})
	s.byHand("PUT /branch", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Closed bool   `json:"closed"`
			Why    string `json:"why"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if in.Closed {
			return s.ok(w, nil, s.Store.CloseBranch(r.Context(), v.actor(), p, "", in.Why))
		}
		_, err := s.Store.OpenBranch(r.Context(), v.actor(), p)
		return s.ok(w, nil, err)
	})
	s.byHand("POST /propose", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.Proposal
		if err := read(r, &in); err != nil {
			return err
		}
		got, err := s.Store.Propose(r.Context(), v.actor(), p, in)
		return s.ok(w, got, err)
	})
	s.byHand("POST /issues", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Refs []string `json:"refs"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if !s.follow.Ready() || p.Repo == "" {
			return store.Problems{"GitHub is not connected: the project needs a repository and the server a token."}
		}
		made, err := s.tools.Issues(r.Context(), v.actor(), p, in.Refs)
		return s.ok(w, made, err)
	})
	s.in("GET /brief", store.Viewer, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		text, err := s.tools.Brief(r.Context(), p, r.URL.Query()["ref"])
		if err != nil {
			return err
		}
		return markdown(w, "brief", text)
	})
	s.in("GET /inputs", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Inputs(r.Context(), p.ID, store.InputFilter{State: r.FormValue("state")})
		return s.ok(w, all, err)
	})
	s.byHand("POST /inputs", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Kind string `json:"kind"`
			Text string `json:"text"`
			Look bool   `json:"look"` // in line for an agent at once
			store.About
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if in.Look {
			ref, err := s.Store.HandInput(r.Context(), v.actor(), p, in.Kind, in.Text, in.About)
			if err != nil {
				return err
			}
			return s.ok(w, map[string]string{"ref": ref}, s.letAnswer(v, p, []string{ref}))
		}
		ref, err := s.Store.AddInput(r.Context(), v.actor(), p, in.Kind, in.Text, in.About)
		return s.ok(w, map[string]string{"ref": ref}, err)
	})
	type settled struct {
		State   string `json:"state"`
		Outcome string `json:"outcome"`
	}
	s.byHand("PUT /inputs/{ref}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in settled
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.CloseInput(r.Context(), v.actor(), p, r.PathValue("ref"), in.State, in.Outcome))
	})
	s.byHand("PUT /inputs/{ref}/about", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.About
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.SetAbout(r.Context(), v.actor(), p, r.PathValue("ref"), in))
	})
	s.byHand("DELETE /talk/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			return errNotFound
		}
		return s.ok(w, nil, s.Store.Unsay(r.Context(), v.actor(), p, id))
	})
	s.byHand("POST /talk/{id}/points/{n}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Answer string `json:"answer"`
			Text   string `json:"text"`
		}
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		n, err2 := strconv.Atoi(r.PathValue("n"))
		if err != nil || err2 != nil {
			return errNotFound
		}
		if err := read(r, &in); err != nil {
			return err
		}
		ref, err := s.Store.SetRight(r.Context(), v.actor(), p, id, n, in.Answer, in.Text)
		if err != nil || in.Text == "" {
			return s.ok(w, nil, err)
		}
		return s.ok(w, nil, s.letAnswer(v, p, []string{ref}))
	})
	s.byHand("POST /talk", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Refs []string `json:"refs"`
			Text string   `json:"text"`
			Wish string   `json:"wish"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if err := s.Store.Discuss(r.Context(), v.actor(), p, in.Refs, in.Text, in.Wish); err != nil {
			return err
		}
		if in.Wish == "note" {
			return s.ok(w, nil, nil)
		}
		return s.ok(w, nil, s.letAnswer(v, p, in.Refs))
	})
	s.in("GET /answer", store.Viewer, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		refs, err := s.Store.LastAnswer(r.Context(), v.actor(), p)
		return s.ok(w, map[string][]string{"refs": refs}, err)
	})
	s.byHand("DELETE /answer/{ref}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.TakeBack(r.Context(), v.actor(), p, r.PathValue("ref")))
	})
	s.byHand("POST /images/{id}/marks", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Points  []store.Point `json:"points"`
			Strokes [][]float64   `json:"strokes"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		ref, err := s.Store.Mark(r.Context(), v.actor(), p, store.Marks{Image: id, Points: in.Points, Strokes: in.Strokes})
		if err != nil {
			return err
		}
		return s.ok(w, nil, s.letAnswer(v, p, []string{ref}))
	})
	s.byHand("POST /inputs/{ref}/pieces", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Version int    `json:"version"`
			Do      string `json:"do"`
			Piece   int    `json:"piece"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		made, err := s.Store.SplitStep(r.Context(), v.actor(), p, r.PathValue("ref"), in.Version, in.Do, in.Piece)
		if err != nil {
			return err
		}
		if in.Do == "yes" {
			err = s.letAnswer(v, p, made)
		}
		return s.ok(w, made, err)
	})
	s.byHand("POST /inputs/{ref}/in", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.LetIn(r.Context(), v.actor(), p, r.PathValue("ref")))
	})
	s.in("GET /decisions", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Decisions(r.Context(), p, r.FormValue("state"), r.URL.Query()["ref"]...)
		return s.ok(w, all, err)
	})
	s.byHand("POST /decisions", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.Decision
		if err := read(r, &in); err != nil {
			return err
		}
		in.DecidedBy, in.Place = v.Name, "Factory"
		d, err := s.Store.Record(r.Context(), v.actor(), p, in)
		return s.ok(w, d, err)
	})
	s.byHand("PUT /decisions/{ref}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Option   int    `json:"option"` // -1 for an answer in one's own words
			Text     string `json:"text"`
			Withdraw bool   `json:"withdraw"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if in.Withdraw {
			_, err := s.Store.Withdraw(r.Context(), v.actor(), p, r.PathValue("ref"))
			return s.ok(w, nil, err)
		}
		if in.Option == 0 { // a step is not done because somebody says so, where GitHub can tell
			if over, err := s.stepOver(r.Context(), p, r.PathValue("ref")); err != nil || over {
				return s.ok(w, nil, err)
			}
		}
		return s.ok(w, nil, s.Store.Decide(r.Context(), v.actor(), p, r.PathValue("ref"), in.Option, in.Text))
	})
	s.byHand("POST /decisions/confirm", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in []store.Seen // only what the person had in sight
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.Confirm(r.Context(), v.actor(), p, in))
	})
	s.byHand("POST /decisions/{ref}/undo", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.Undo(r.Context(), v.actor(), p, r.PathValue("ref")))
	})
	s.in("GET /rules", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Rules(r.Context(), p)
		return s.ok(w, all, err)
	})
	s.in("PUT /rules/{kind}", store.Admin, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		if v.token != nil { // an agent does not decide what is decided without a person
			return errHumans
		}
		var in struct {
			store.Rule
			None bool `json:"none"` // the proposal is not wanted
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if in.Kind = r.PathValue("kind"); in.None {
			return s.ok(w, nil, s.Store.NoRule(r.Context(), v.actor(), p, in.Kind))
		}
		return s.ok(w, nil, s.Store.SetRule(r.Context(), v.actor(), p, in.Rule))
	})
	s.byHand("POST /changes/{ref}/tried", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Works bool   `json:"works"`
			Text  string `json:"text"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		ref, err := s.Store.Tried(r.Context(), v.actor(), p, r.PathValue("ref"), in.Works, in.Text)
		return s.ok(w, map[string]string{"ref": ref}, err)
	})
	s.byHand("DELETE /changes/{ref}/tried", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.Untry(r.Context(), v.actor(), p, r.PathValue("ref")))
	})
	s.byHand("POST /changes/{ref}/answer", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.Answer
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.Answer(r.Context(), v.actor(), p, r.PathValue("ref"), in))
	})
	s.byHand("PUT /changes/{ref}/trial", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.Report
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.Report(r.Context(), v.actor(), p, r.PathValue("ref"), "", store.Report{Try: in.Try}))
	})
	s.in("GET /images", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Images(r.Context(), p.ID, r.FormValue("ref"))
		return s.ok(w, all, err)
	})
	s.in("GET /images/{id}", store.Viewer, s.image)
	s.in("POST /images", store.Editor, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		q := r.URL.Query() // the body is the picture
		return s.takeImage(w, r, v.actor(), p, store.Image{Ref: q.Get("ref"), Kind: q.Get("kind"), Label: q.Get("label")})
	})
	s.byHand("DELETE /images/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		return s.ok(w, nil, s.Store.DeleteImage(r.Context(), v.actor(), p, id))
	})
	s.handle("POST "+pathUpload+"{secret}", public("the address itself is the secret: it works once, for minutes"), s.uploaded)
	s.handle("GET "+pathUpload+"{secret}", public("the address itself is the secret: it shows one picture once, for minutes"), s.shown)
	s.in("GET /findings", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Findings(r.Context(), p.ID, r.FormValue("state"))
		return s.ok(w, all, err)
	})
	s.byHand("PUT /findings/{ref}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in settled
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.SettleFinding(r.Context(), v.actor(), p, r.PathValue("ref"), in.State, in.Outcome))
	})
	s.in("GET /tests", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Tests(r.Context(), p.ID)
		return s.ok(w, all, err)
	})
	s.byHand("POST /tests", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in []store.TestReport
		if err := read(r, &in); err != nil {
			return err
		}
		return s.ok(w, nil, s.Store.ReportTests(r.Context(), v.actor(), p, in))
	})
	s.byHand("DELETE /tests/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		return s.ok(w, nil, s.Store.DeleteTest(r.Context(), v.actor(), p, id))
	})
	s.in("GET /docs", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Docs(r.Context(), p.ID, false)
		return s.ok(w, all, err)
	})
	s.in("GET /docs/{slug}", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		d, err := s.Store.Doc(r.Context(), p.ID, r.PathValue("slug"))
		return s.ok(w, d, err)
	})
	s.byHand("PUT /docs/{slug}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in store.Doc
		if err := read(r, &in); err != nil {
			return err
		}
		in.Slug = r.PathValue("slug")
		return s.ok(w, nil, s.Store.WriteDoc(r.Context(), v.actor(), p, in))
	})
	s.byHand("DELETE /docs/{slug}", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		return s.ok(w, nil, s.Store.DeleteDoc(r.Context(), v.actor(), p, r.PathValue("slug")))
	})
	s.in("GET /search", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Search(r.Context(), p.ID, r.FormValue("q"), false, 30)
		return s.ok(w, all, err)
	})
	s.in("GET /jobs", store.Viewer, func(w http.ResponseWriter, _ *http.Request, _ *visitor, p *store.Project) error {
		return s.ok(w, s.agent.Jobs(p.ID), nil)
	})
	s.byHand("POST /jobs", func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Kind string   `json:"kind"`
			Text string   `json:"text"`
			Refs []string `json:"refs"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if in.Kind != agent.Inbox && in.Kind != agent.Review && in.Kind != agent.Arrange && (in.Kind != agent.Discuss || len(in.Refs) == 0) && (in.Kind != agent.Ask || in.Text == "") {
			return errUnclear
		}
		j, err := s.agent.Start(v.actor(), p, in.Kind, in.Text, in.Refs)
		if errors.Is(err, agent.ErrNoKey) {
			return store.Problems{"The server has no Anthropic key. The owner sets it in the settings; or let your own agent do this through MCP."}
		} else if errors.Is(err, agent.ErrBusy) {
			return store.Problems{"The AI is at work in this project already. Wait for it, or stop it."}
		}
		return s.ok(w, j, err)
	})
	s.byHand("DELETE /jobs", func(w http.ResponseWriter, _ *http.Request, _ *visitor, p *store.Project) error {
		s.agent.Stop(p.ID)
		return s.ok(w, nil, nil)
	})
}

// byHand is a route for a person who may edit: what an agent may do is in the tools, with their rules.
func (s *Server) byHand(pattern string, h inProject) {
	s.in(pattern, store.Editor, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		if v.token != nil {
			return errHumans
		}
		if r.Header.Get("Otf-Keep") != "" { // answered one after the other: the last can be taken back
			r = r.WithContext(store.Keep(r.Context()))
		}
		return h(w, r, v, p)
	})
}

// stepOver looks on GitHub whether a step that a person calls done still waits there, which is refused. It is over when GitHub
// said how it ended. Where GitHub says nothing, the person's word counts.
func (s *Server) stepOver(ctx context.Context, p *store.Project, ref string) (over bool, err error) {
	waiting := func() (store.Decision, bool, error) {
		all, err := s.Store.Steps(ctx, p)
		i := slices.IndexFunc(all, func(d store.Decision) bool { return strings.EqualFold(d.Ref, ref) })
		if err != nil || i < 0 {
			return store.Decision{}, false, err
		}
		return all[i], true, nil
	}
	d, there, err := waiting()
	if err != nil || !there {
		return false, err
	}
	soon, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	waits, err := s.follow.Look(soon, p, d)
	if waits {
		return false, store.Problems{"GitHub still waits for this. Open the page with the button and do it there first."}
	}
	if err != nil {
		s.Log.Warn("cannot look at a step on GitHub", "project", p.Slug, "step", d.Ref, "error", err)
	}
	_, there, err = waiting()
	return !there, err
}

func markdown(w http.ResponseWriter, name, text string) error {
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.Header().Set("Content-Disposition", `inline; filename="`+name+`.md"`)
	_, err := w.Write([]byte(text))
	return err
}

// letAnswer lets the server's own model answer at once, if there is a key; without one, or while it is busy, the message waits.
func (s *Server) letAnswer(v *visitor, p *store.Project, refs []string) error {
	if _, err := s.agent.Start(v.actor(), p, agent.Answer, "", refs); err != nil && !errors.Is(err, agent.ErrNoKey) && !errors.Is(err, agent.ErrBusy) {
		return err
	}
	return nil
}
