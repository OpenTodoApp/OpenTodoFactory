package server

import (
	"io"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

const (
	pathUpload  = "/api/v1/uploads/"
	uploadLives = 15 * time.Minute
	maxUploads  = 1000 // waiting at once
)

// uploads are the addresses given to agents that each take one picture, or show one: an agent on MCP holds no token it
// could send.
type uploads struct {
	sync.Mutex
	all map[string]upload
}

type upload struct {
	who     store.Actor
	project store.Project
	image   store.Image
	show    bool  // the picture that is there, instead of taking one
	marks   int64 // the message whose points are drawn into it, or 0
	until   time.Time
}

func (s *Server) upload(who store.Actor, p *store.Project, i store.Image) (string, error) {
	return s.await(upload{who: who, project: *p, image: i})
}

func (s *Server) show(who store.Actor, p *store.Project, id, marks int64) (string, error) {
	return s.await(upload{who: who, project: *p, image: store.Image{ID: id}, show: true, marks: marks})
}

func (s *Server) await(u upload) (string, error) {
	s.uploads.Lock()
	defer s.uploads.Unlock()
	if s.uploads.all == nil {
		s.uploads.all = map[string]upload{}
	}
	for secret, u := range s.uploads.all {
		if time.Now().After(u.until) {
			delete(s.uploads.all, secret)
		}
	}
	if len(s.uploads.all) >= maxUploads {
		return "", store.Problems{"Too many pictures are awaited. Send those first."}
	}
	secret := store.Secret()
	u.until = time.Now().Add(uploadLives)
	s.uploads.all[secret] = u
	return s.tools.Address + pathUpload + secret, nil
}

// awaited is what an address was given for; it works once.
func (s *Server) awaited(secret string, show bool) (upload, error) {
	s.uploads.Lock()
	defer s.uploads.Unlock()
	u, ok := s.uploads.all[secret]
	if !ok || u.show != show || time.Now().After(u.until) {
		return u, errNotFound
	}
	delete(s.uploads.all, secret)
	return u, nil
}

func (s *Server) shown(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	u, err := s.awaited(r.PathValue("secret"), true)
	if err != nil {
		return err
	}
	var kind string
	var body []byte
	if u.marks != 0 {
		_, kind, body, err = s.tools.Marked(r.Context(), u.project.ID, u.marks)
	} else {
		kind, body, err = s.Store.ImageBody(r.Context(), u.project.ID, u.image.ID)
	}
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Cache-Control", "no-store")
	_, err = w.Write(body)
	return err
}

func (s *Server) uploaded(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	u, err := s.awaited(r.PathValue("secret"), false)
	if err != nil {
		return err
	}
	return s.takeImage(w, r, u.who, &u.project, u.image)
}

func (s *Server) takeImage(w http.ResponseWriter, r *http.Request, who store.Actor, p *store.Project, i store.Image) error {
	body, err := io.ReadAll(r.Body)
	if err != nil {
		return store.Problems{"A picture is up to 8 MB."}
	}
	id, err := s.Store.AddImage(r.Context(), who, p, i, body)
	return s.ok(w, map[string]int64{"image": id}, err)
}

// image sends a picture. Its number never names another one, so a browser may keep it.
func (s *Server) image(w http.ResponseWriter, r *http.Request, _ *visitor, p *store.Project) error {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	kind, body, err := s.Store.ImageBody(r.Context(), p.ID, id)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	_, err = w.Write(body)
	return err
}
