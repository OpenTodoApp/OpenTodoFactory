// Package server answers browsers, MCP clients and the otf command.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/agent"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/github"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/secrets"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/tools"
	"github.com/OpenTodoApp/OpenTodoFactory/skills"
)

// Config is what a Server needs.
type Config struct {
	// PublicURL is the address people open; nil takes the address each request came to.
	PublicURL *url.URL
	Version   string
	// SetupCode lets the first person make the owner's account; it is in the log.
	SetupCode string
	Store     *store.Store
	// Keys are the keys of GitHub and Anthropic; Fixed are those the environment sets, which the app cannot change.
	Keys  *secrets.File
	Fixed map[string]string
	App   fs.FS
	CLI   fs.FS // the otf command as otf-linux-amd64 and so on; nil without
	Log   *slog.Logger
	Now   func() time.Time
}

// Names of the keys.
const (
	keyGitHub    = "github"
	keyAnthropic = "anthropic"
)

// Server is the http.Handler of the app.
type Server struct {
	Config
	mux     *http.ServeMux
	limit   limiter
	tools   *tools.Set
	agent   *agent.Agent
	follow  *github.Follower
	live    live
	checks  checks
	routes  []string // of the API, with who may call each (tests)
	uploads uploads
}

// policy says who may call a route. The zero value is not a policy, so that one cannot be forgotten.
type policy struct {
	kind, reason string
	// humans closes it to tokens: accounts, keys and tokens are changed in the app, by a person.
	humans bool
}

var signedIn = policy{kind: "signed in"}

func (p policy) humansOnly() policy { p.humans = true; return p }

// public opens a route to anyone. The reason is for the reader.
func public(reason string) policy { return policy{kind: "public", reason: reason} }

// visitor is who asks.
type visitor struct {
	store.User
	session []byte
	token   *store.Token // of an agent or the CLI; nil for a person in the app
}

func (v *visitor) actor() store.Actor {
	if v.token != nil {
		return store.Actor{UserID: v.ID, Name: v.token.Name + " (" + v.Name + ")", Kind: store.Agent}
	}
	return store.Actor{UserID: v.ID, Name: v.Name, Kind: store.Human}
}

type handler func(w http.ResponseWriter, r *http.Request, v *visitor) error

const (
	maxBody   = 1 << 20
	maxImport = 100 << 20
)

// New makes the server.
func New(c Config) *Server {
	s := &Server{Config: c, mux: http.NewServeMux(), limit: limiter{every: time.Minute, most: 10}}
	gh := github.New(func() string { return s.key(keyGitHub) })
	s.follow = &github.Follower{Client: gh, Store: c.Store, Log: c.Log}
	s.tools = &tools.Set{Store: c.Store, Forge: s.follow, Upload: s.upload, Show: s.show}
	if c.PublicURL != nil {
		s.tools.Address = origin(c.PublicURL)
	}
	s.agent = &agent.Agent{Tools: s.tools, Key: func() string { return s.key(keyAnthropic) }, Told: s.live.tell,
		Model: func() string { m, _ := c.Store.Setting(context.Background(), "model"); return m }}
	c.Store.Changed = func(project int64) { s.live.tell(project); s.checks.ask(project) }
	s.handle("GET /healthz", public("the container's health check"), s.health)
	s.handle("GET /cli/{name}", public("the otf command holds no data"), s.cli)
	s.handle("/api/", signedIn, func(http.ResponseWriter, *http.Request, *visitor) error { return errNotFound })
	s.handle("/", public("the app's files hold no data"), s.app)
	s.accountRoutes()
	s.projectRoutes()
	s.workRoutes()
	s.oauthRoutes()
	s.mcpRoutes()
	return s
}

// key is a key the environment or the owner set.
func (s *Server) key(name string) string {
	if v := s.Fixed[name]; v != "" {
		return v
	}
	v, err := s.Keys.Get(name)
	if err != nil {
		s.Log.Error("cannot read the keys", "error", err)
	}
	return v
}

// Run does the server's work in the background until ctx ends.
func (s *Server) Run(ctx context.Context) {
	var w sync.WaitGroup
	w.Go(func() { s.follow.Run(ctx) })
	w.Go(func() { s.checker(ctx) })
	w.Go(func() { s.agent.Run(ctx, s.Log) })
	<-ctx.Done()
	s.live.close()
	s.agent.Close()
	w.Wait()
}

func (s *Server) handle(pattern string, p policy, h handler) {
	if p.kind == "" || (p.kind == "public" && p.reason == "") {
		panic("route without a policy: " + pattern)
	}
	s.routes = append(s.routes, p.kind+" "+pattern)
	s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		v, err := s.visitor(r)
		switch {
		case err != nil:
		case v == nil && p.kind != "public":
			err = errSignedOut
		case p.humans && v != nil && v.token != nil:
			err = errHumans
		case v != nil && v.token != nil && v.token.ReadOnly && r.Method != http.MethodGet && r.URL.Path != "/mcp" && p.kind != "public":
			err = errReadOnly
		}
		if err == nil {
			err = h(w, r, v)
		}
		if err != nil {
			s.fail(w, r, err)
		}
	})
}

type inProject func(w http.ResponseWriter, r *http.Request, v *visitor, p *store.Project) error

// in is a route inside a project, for who has at least this role there.
func (s *Server) in(pattern, role string, h inProject) {
	method, rest, _ := strings.Cut(pattern, " ")
	s.handle(method+" /api/v1/projects/{project}"+rest, signedIn, func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		p, err := s.Store.Project(r.Context(), v.ID, r.PathValue("project"))
		if err != nil {
			return err
		}
		ranks := []string{store.Viewer, store.Editor, store.Admin}
		if slices.Index(ranks, p.Role) < slices.Index(ranks, role) {
			return errRole
		}
		return h(w, r, v, p)
	})
}

const policyCSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; " +
	"base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

// ServeHTTP puts what every answer has in common around the routes.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Security-Policy", policyCSP)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Robots-Tag", "noindex, nofollow")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	if s.secure(r) {
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Strict-Transport-Security", "max-age=31536000")
	}
	if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/oauth/") || r.URL.Path == "/mcp" {
		h.Set("Cache-Control", "no-store")
	}
	defer func() {
		if p := recover(); p != nil {
			if p == http.ErrAbortHandler {
				panic(p)
			}
			s.fail(w, r, errors.New("panic")) // the value may hold data
		}
	}()
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		// A browser sends the cookie by itself, so a change must come from this app's page. A token is sent only by the
		// program that holds it, and the endpoints of OAuth and MCP never look at the cookie.
		_, bearer := bearerToken(r)
		apart := r.URL.Path == "/mcp" || r.URL.Path == pathToken || r.URL.Path == pathRegister || strings.HasPrefix(r.URL.Path, pathUpload)
		if !bearer && !apart && !s.ownOrigin(r) {
			s.fail(w, r, errOrigin)
			return
		}
		limit := int64(maxBody)
		if strings.HasSuffix(r.URL.Path, "/import") {
			limit = maxImport
		} else if strings.HasSuffix(r.URL.Path, "/images") || strings.HasPrefix(r.URL.Path, pathUpload) {
			limit = store.MaxImage + 1
		}
		r.Body = http.MaxBytesReader(w, r.Body, limit)
	}
	s.mux.ServeHTTP(w, r)
}

func origin(u *url.URL) string { return u.Scheme + "://" + u.Host }

func (s *Server) ownOrigin(r *http.Request) bool {
	from := r.Header.Get("Origin")
	if s.PublicURL != nil {
		return from == origin(s.PublicURL)
	}
	return r.Host != "" && (strings.EqualFold(from, "http://"+r.Host) || strings.EqualFold(from, "https://"+r.Host))
}

// secure says whether people reach the app over https: as the public address says or, when none is set, as the proxy on
// a private network in front of the server does.
func (s *Server) secure(r *http.Request) bool {
	if s.PublicURL != nil {
		return s.PublicURL.Scheme == "https"
	}
	return fromPrivate(r) && strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

// here is the address the app is reached at.
func (s *Server) here(r *http.Request) string {
	switch {
	case s.PublicURL != nil:
		return origin(s.PublicURL)
	case s.secure(r):
		return "https://" + r.Host
	}
	return "http://" + r.Host
}

type failure struct {
	status        int
	Code, Message string
}

func (f *failure) Error() string { return f.Code }

var (
	errSignedOut = &failure{http.StatusUnauthorized, "signed_out", "Sign in first."}
	errToken     = &failure{http.StatusUnauthorized, "token", "This token is not valid any more. Make a new one in the settings, or connect again."}
	errHumans    = &failure{http.StatusForbidden, "humans_only", "This is done in the app by a person, not with a token."}
	errReadOnly  = &failure{http.StatusForbidden, "read_only", "This token may only read."}
	errRole      = &failure{http.StatusForbidden, "role", "You may not do this in this project."}
	errOwner     = &failure{http.StatusForbidden, "owner", "Only the owner of the server may do this."}
	errUnclear   = &failure{http.StatusBadRequest, "unclear", "The request could not be read."}
	errSlowDown  = &failure{http.StatusTooManyRequests, "slow_down", "Too many attempts. Wait a minute."}
	errNotFound  = &failure{http.StatusNotFound, "not_found", "There is no such thing here."}
	errTaken     = &failure{http.StatusConflict, "taken", "That name is in use."}
	errOrigin    = &failure{http.StatusForbidden, "wrong_address", "Open the app at its own address, or set OTFACTORY_PUBLIC_URL to this one."}
	errTooLarge  = &failure{http.StatusRequestEntityTooLarge, "too_large", "That is too much at once."}
	errInternal  = &failure{http.StatusInternalServerError, "internal", "Something went wrong. Try again."}
	errDown      = &failure{http.StatusServiceUnavailable, "unavailable", "The server cannot read its data right now."}
)

// fail answers with a known failure, or logs any other error and says only that something went wrong.
func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var f *failure
	var large *http.MaxBytesError
	var bad store.Problems
	var no tools.Refusal
	switch {
	case errors.As(err, &f):
	case errors.As(err, &large):
		f = errTooLarge
	case errors.As(err, &bad):
		f = &failure{http.StatusUnprocessableEntity, "problems", strings.Join(bad, "\n")}
	case errors.As(err, &no):
		f = &failure{http.StatusUnprocessableEntity, "problems", string(no)}
	case errors.Is(err, store.ErrNotFound):
		f = errNotFound
	case errors.Is(err, store.ErrTaken):
		f = errTaken
	case errors.Is(err, context.Canceled):
		return // nobody is listening
	default:
		f = errInternal
		s.Log.Error("request failed", "method", r.Method, "route", r.Pattern, "error", err)
	}
	if f.status == http.StatusUnauthorized && r.URL.Path == "/mcp" {
		w.Header().Set("WWW-Authenticate", `Bearer realm="OpenTodo Factory", resource_metadata="`+s.here(r)+pathResource+`"`)
	}
	s.answer(w, f.status, map[string]any{"error": map[string]string{"code": f.Code, "message": f.Message}})
}

func (s *Server) answer(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		s.Log.Debug("answer not sent", "error", err)
	}
}

func (s *Server) ok(w http.ResponseWriter, body any, err error) error {
	if err != nil {
		return err
	}
	if body == nil {
		w.WriteHeader(http.StatusNoContent)
		return nil
	}
	s.answer(w, http.StatusOK, body)
	return nil
}

// read decodes the request's body into what, refusing fields it does not know.
func read(r *http.Request, what any) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	err := d.Decode(what)
	var large *http.MaxBytesError
	if err != nil && !errors.As(err, &large) {
		return errUnclear
	}
	return err
}

func (s *Server) health(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.Store.Ping(r.Context()); err != nil {
		s.Log.Error("health", "error", err)
		return errDown
	}
	s.answer(w, http.StatusOK, map[string]bool{"ok": true})
	return nil
}

// cli serves the otf command for each system, and the skill that teaches it, to a machine that has neither.
func (s *Server) cli(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	name := r.PathValue("name")
	if name == "SKILL.md" {
		w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
		_, err := io.WriteString(w, skills.Factory)
		return err
	}
	if s.CLI == nil || !strings.HasPrefix(name, "otf-") {
		return errNotFound
	}
	if info, err := fs.Stat(s.CLI, name); err != nil || info.IsDir() {
		return errNotFound
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFileFS(w, r, s.CLI, name)
	return nil
}

// app serves the built files. An address without a dot in its last part is a page of the app.
func (s *Server) app(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return errNotFound
	}
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if strings.HasPrefix(name, ".") {
		return errNotFound
	}
	if name == "" || !strings.Contains(path.Base(name), ".") {
		name = "index.html"
	}
	info, err := fs.Stat(s.App, name)
	if err != nil || info.IsDir() {
		w.Header().Set("Cache-Control", "no-store") // a proxy would remember it as missing after the update that brings it
		return errNotFound
	}
	if strings.HasPrefix(name, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	if name == "index.html" { // ServeFileFS would redirect index.html to the folder
		page, err := fs.ReadFile(s.App, name)
		if err != nil {
			return err
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, err = w.Write(page)
		return err
	}
	http.ServeFileFS(w, r, s.App, name)
	return nil
}
