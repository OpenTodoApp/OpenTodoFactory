package server

import (
	"context"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/store"
)

// live tells open pages that a project changed; they then ask again for what they show.
type live struct {
	mu     sync.Mutex
	ears   map[chan struct{}]int64
	closed bool
}

func (l *live) listen(project int64) (ear chan struct{}, leave func()) {
	ear = make(chan struct{}, 1)
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed {
		close(ear)
		return ear, func() {}
	}
	if l.ears == nil {
		l.ears = map[chan struct{}]int64{}
	}
	l.ears[ear] = project
	return ear, func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		delete(l.ears, ear)
	}
}

func (l *live) tell(project int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for ear, of := range l.ears {
		if of == project {
			select {
			case ear <- struct{}{}:
			default: // told already and not looked yet
			}
		}
	}
}

// close ends every stream, so that the server can stop.
func (l *live) close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.closed = true
	for ear := range l.ears {
		close(ear)
	}
	l.ears = nil
}

func (s *Server) stream(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error {
	ear, leave := s.live.listen(p.ID)
	defer leave()
	out := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	beat := time.NewTicker(25 * time.Second)
	defer beat.Stop()
	say := func(what string) bool {
		_, err := fmt.Fprint(w, what)
		return err == nil && out.Flush() == nil
	}
	if !say("retry: 3000\nevent: hello\ndata: 1\n\n") {
		return nil
	}
	for {
		select {
		case <-r.Context().Done():
			return nil
		case _, on := <-ear:
			if !on || !say("event: changed\ndata: 1\n\n") {
				return nil
			}
			select { // many writes in a row are one
			case <-time.After(300 * time.Millisecond):
			case <-r.Context().Done():
				return nil
			}
		case <-beat.C:
			if _, err := s.Store.Project(r.Context(), v.ID, p.Slug); err != nil { // no longer a member
				return nil
			}
			if again, err := s.visitor(r); err != nil || again == nil || !say(": still here\n\n") {
				return nil
			}
		}
	}
}

// checks are the projects to look over once nobody has written to them for a moment.
type checks struct {
	mu   sync.Mutex
	wait map[int64]time.Time
}

const quiet = 5 * time.Second

func (c *checks) ask(project int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.wait == nil {
		c.wait = map[int64]time.Time{}
	}
	c.wait[project] = time.Now().Add(quiet)
}

func (c *checks) due(now time.Time) []int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	var all []int64
	for p, at := range c.wait {
		if now.After(at) {
			all = append(all, p)
			delete(c.wait, p)
		}
	}
	return all
}

// checker looks a project over after it changed.
func (s *Server) checker(ctx context.Context) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		due := s.checks.due(time.Now())
		if len(due) == 0 {
			continue
		}
		all, err := s.Store.AllProjects(ctx)
		if err != nil {
			s.Log.Warn("cannot check projects", "error", err)
			continue
		}
		for _, p := range all {
			for _, id := range due {
				if p.ID != id {
					continue
				}
				if _, _, err := s.Store.Check(ctx, &p); err != nil && ctx.Err() == nil {
					s.Log.Warn("cannot check a project", "project", p.Slug, "error", err)
				}
			}
		}
	}
}
