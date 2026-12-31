package server

import (
	"archive/zip"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/dossier"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/github"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

func (s *Server) projectRoutes() {
	s.handle("GET /api/v1/projects", signedIn, func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		all, err := s.Store.Projects(r.Context(), v.ID)
		return s.ok(w, all, err)
	})
	s.handle("POST /api/v1/projects", signedIn.humansOnly(), func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		var in store.Project
		if err := read(r, &in); err != nil {
			return err
		}
		if v.Role != store.Owner { // the others are invited to projects
			return errOwner
		}
		p, err := s.Store.AddProject(r.Context(), v.actor(), in)
		return s.ok(w, p, err)
	})
	s.in("GET ", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		counts, err := s.Store.Counts(r.Context(), p.ID)
		return s.ok(w, map[string]any{"project": p, "counts": counts}, err)
	})
	s.in("PUT ", store.Admin, s.setProject)
	s.in("DELETE ", store.Admin, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		if v.token != nil {
			return errHumans
		}
		return s.ok(w, nil, s.Store.DeleteProject(r.Context(), p.ID))
	})
	s.in("GET /live", store.Viewer, s.stream)
	s.in("GET /people", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Members(r.Context(), p.ID)
		return s.ok(w, all, err)
	})
	s.in("PUT /people/{id}", store.Admin, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Role string `json:"role"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if v.token != nil {
			return errHumans
		}
		if in.Role != "" && !slices.Contains([]string{store.Admin, store.Editor, store.Viewer}, in.Role) {
			return errUnclear
		}
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		return s.ok(w, nil, s.Store.SetMember(r.Context(), v.actor(), p, id, in.Role))
	})
	s.in("POST /invites", store.Admin, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Role string `json:"role"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		if v.token != nil {
			return errHumans
		}
		if !slices.Contains([]string{store.Admin, store.Editor, store.Viewer}, in.Role) {
			return errUnclear
		}
		secret, err := s.Store.Invite(r.Context(), v.ID, p.ID, in.Role)
		return s.ok(w, map[string]string{"url": s.here(r) + "/invite#" + secret}, err) // after the #: it reaches no log
	})
	s.in("GET /events", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		before, _ := strconv.ParseInt(r.FormValue("before"), 10, 64)
		all, err := s.Store.Events(r.Context(), p.ID, r.FormValue("ref"), before, 100)
		return s.ok(w, all, err)
	})
	s.in("GET /latest", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		before, _ := strconv.ParseInt(r.FormValue("before"), 10, 64)
		all, err := s.Store.Latest(r.Context(), p.ID, before, 100)
		return s.ok(w, all, err)
	})
	s.in("GET /flow", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		since, _ := strconv.ParseInt(r.FormValue("since"), 10, 64) // where the day began for who looks
		flow, err := s.Store.Flow(r.Context(), p.ID, since)
		return s.ok(w, flow, err)
	})
	s.in("GET /runs", store.Viewer, func(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
		all, err := s.Store.Runs(r.Context(), p.ID, s.Store.Now().Add(-24*time.Hour).Unix())
		return s.ok(w, all, err)
	})
	s.in("GET /export", store.Viewer, s.export)
	s.in("POST /import", store.Editor, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		var in struct {
			Files map[string]string `json:"files"`
		}
		if err := read(r, &in); err != nil {
			return err
		}
		got, err := s.Store.Import(r.Context(), v.actor(), p, in.Files)
		return s.ok(w, got, err)
	})
	s.in("POST /sync", store.Editor, func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
		if p.Repo == "" {
			return store.Problems{"The project names no GitHub repository."}
		}
		got, err := s.follow.Sync(r.Context(), v.actor(), p)
		if got.Empty { // no mistake: the app says how to go on from there
			return s.ok(w, got, nil)
		}
		return s.ok(w, got, err)
	})
}

func (s *Server) setProject(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
	if v.token != nil { // an agent does not decide what agents may do
		return errHumans
	}
	next := *p
	if err := read(r, &next); err != nil {
		return err
	}
	next.ID, next.Slug = p.ID, p.Slug
	if next.Repo != p.Repo && next.Repo != "" && s.follow.Ready() {
		if err := s.follow.Client.Check(r.Context(), next.Repo); err != nil {
			var no *github.Error
			if errors.As(err, &no) && no.Status == http.StatusNotFound {
				return store.Problems{fmt.Sprintf("Nothing was saved: GitHub finds no repository “%s”. Open github.com/%s: if there is none, the name is another; if there is one and it is private, the server's GitHub token has to be allowed to see it.", next.Repo, next.Repo)}
			}
			return store.Problems{"Nothing was saved. " + err.Error()}
		}
	}
	return s.ok(w, nil, s.Store.SetProject(r.Context(), v.actor(), next))
}

// export gives a project as a zip of files.
func (s *Server) export(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
	kind := r.FormValue("kind")
	if !slices.Contains([]string{dossier.Everything, dossier.OpenSpec, dossier.Docs}, kind) {
		kind = dossier.Everything
	}
	files, err := dossier.Files(r.Context(), s.Store, p, kind)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+p.Slug+"-"+kind+`.zip"`)
	z := zip.NewWriter(w)
	for _, name := range slices.Sorted(maps.Keys(files)) {
		f, err := z.Create(name)
		if err == nil {
			_, err = f.Write([]byte(files[name]))
		}
		if err != nil {
			return errors.Join(err, http.ErrAbortHandler)
		}
	}
	return z.Close()
}
