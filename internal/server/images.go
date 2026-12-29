package server

import (
	"io"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/store"
)

const (
	pathUpload  = "/api/v1/uploads/"
	uploadLives = 15 * time.Minute
	maxUploads  = 1000 // waiting at once
)

// uploads are the addresses given to agents that each take one picture: an agent on MCP holds no token it could send.
type uploads struct {
	sync.Mutex
	all map[string]upload
}

type upload struct {
	who     store.Actor
	project store.Project
	image   store.Image
	until   time.Time
}

func (s *Server) upload(who store.Actor, p *store.Project, i store.Image) (string, error) {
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
	s.uploads.all[secret] = upload{who, *p, i, time.Now().Add(uploadLives)}
	return s.tools.Address + pathUpload + secret, nil
}

func (s *Server) uploaded(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	secret := r.PathValue("secret")
	s.uploads.Lock()
	u, ok := s.uploads.all[secret]
	delete(s.uploads.all, secret)
	s.uploads.Unlock()
	if !ok || time.Now().After(u.until) {
		return errNotFound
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
