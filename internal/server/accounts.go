package server

import (
	"errors"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/agent"
	"github.com/OpenTodoApp/OpenTodo-Factory/internal/store"
)

func (s *Server) accountRoutes() {
	s.handle("GET /api/v1/status", public("the app asks who is signed in before anything else"), s.status)
	s.handle("POST /api/v1/setup", public("the owner's account is made before anyone can sign in; it needs the code in the log"), s.setup)
	s.handle("POST /api/v1/signin", public("signing in"), s.signIn)
	s.handle("POST /api/v1/accept", public("an invitation is its own proof"), s.accept)
	s.handle("POST /api/v1/signout", signedIn.humansOnly(), s.signOut)
	s.handle("POST /api/v1/password", signedIn.humansOnly(), s.password)
	s.handle("GET /api/v1/tokens", signedIn.humansOnly(), func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		all, err := s.Store.Tokens(r.Context(), v.ID)
		return s.ok(w, all, err)
	})
	s.handle("POST /api/v1/tokens", signedIn.humansOnly(), s.addToken)
	s.handle("DELETE /api/v1/tokens/{id}", signedIn.humansOnly(), func(w http.ResponseWriter, r *http.Request, v *visitor) error {
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		return s.ok(w, nil, s.Store.DeleteToken(r.Context(), v.ID, id))
	})
	s.handle("GET /api/v1/keys", signedIn.humansOnly(), s.keys)
	s.handle("PUT /api/v1/keys", signedIn.humansOnly(), s.setKeys)
}

func (s *Server) cookieName(r *http.Request) string {
	if s.secure(r) {
		return "__Host-factory" // the browser takes it only over https and for this host alone
	}
	return "factory"
}

func (s *Server) setCookie(w http.ResponseWriter, r *http.Request, secret string, lasts time.Duration) {
	// #nosec G124 -- Secure whenever the app is reached over https; a browser would drop such a cookie over http
	http.SetCookie(w, &http.Cookie{Name: s.cookieName(r), Value: secret, Path: "/", MaxAge: int(lasts / time.Second),
		HttpOnly: true, Secure: s.secure(r), SameSite: http.SameSiteLaxMode})
}

func bearerToken(r *http.Request) (string, bool) {
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	return strings.TrimSpace(token), ok && strings.EqualFold(scheme, "Bearer")
}

func (s *Server) visitor(r *http.Request) (*visitor, error) {
	if secret, ok := bearerToken(r); ok {
		u, t, err := s.Store.UseToken(r.Context(), secret)
		if errors.Is(err, store.ErrNotFound) {
			return nil, errToken
		}
		if err != nil {
			return nil, err
		}
		return &visitor{User: u, token: &t}, nil
	}
	c, err := r.Cookie(s.cookieName(r))
	if err != nil {
		return nil, nil
	}
	u, h, err := s.Store.Session(r.Context(), c.Value)
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &visitor{User: u, session: h}, nil
}

func (s *Server) status(w http.ResponseWriter, r *http.Request, v *visitor) error {
	has, err := s.Store.HasUsers(r.Context())
	if err != nil {
		return err
	}
	body := map[string]any{"version": s.Version, "setup": !has}
	if v != nil {
		body["me"] = v.User
		body["ai"] = s.key(keyAnthropic) != ""
		body["github"] = s.key(keyGitHub) != ""
		body["mcp"] = s.here(r) + "/mcp"
		all, err := s.Store.Projects(r.Context(), v.ID)
		if err != nil {
			return err
		}
		body["projects"] = all
	}
	s.answer(w, http.StatusOK, body)
	return nil
}

var (
	errSetupCode = &failure{http.StatusForbidden, "wrong_code", "That is not the code in the server's log."}
	errSetUp     = &failure{http.StatusConflict, "set_up", "This server already has an owner. Sign in."}
	errSignIn    = &failure{http.StatusUnauthorized, "wrong_sign_in", "The email address or the password is wrong."}
	errEmail     = &failure{http.StatusBadRequest, "email", "Write an email address, such as ada@example.com."}
	errName      = &failure{http.StatusBadRequest, "name", "Write a name of 1 to 60 characters."}
	errPassword  = &failure{http.StatusBadRequest, "password", "Choose a password of at least 10 characters."}
	errInvite    = &failure{http.StatusNotFound, "invite", "This invitation was used already or is too old. Ask for a new one."}
	errHasMail   = &failure{http.StatusConflict, "email_taken", "There is an account with this address. Sign in with it, then open the invitation again."}
)

type account struct {
	Email    string `json:"email"`
	Name     string `json:"name"`
	Password string `json:"password"`
}

func nameFits(name string) (string, bool) {
	name = strings.TrimSpace(name)
	n := utf8.RuneCountInString(name)
	return name, n >= 1 && n <= 60
}

// PasswordFits says whether a password is long enough to choose, and not too long to check.
func PasswordFits(password string) bool {
	return utf8.RuneCountInString(password) >= 10 && len(password) <= 1024
}

func (a *account) check() error {
	a.Email = strings.TrimSpace(a.Email)
	if m, err := mail.ParseAddress(a.Email); err != nil || m.Address != a.Email || len(a.Email) > 254 {
		return errEmail
	}
	var ok bool
	if a.Name, ok = nameFits(a.Name); !ok {
		return errName
	}
	if !PasswordFits(a.Password) {
		return errPassword
	}
	return nil
}

func (s *Server) signedInAs(w http.ResponseWriter, r *http.Request, u store.User) error {
	device := "Browser"
	for _, name := range []string{"iPhone", "iPad", "Android", "Mac", "Windows", "Linux"} {
		if strings.Contains(r.UserAgent(), name) {
			device = name
			break
		}
	}
	secret, err := s.Store.StartSession(r.Context(), u.ID, device)
	if err != nil {
		return err
	}
	s.setCookie(w, r, secret, store.SessionLasts)
	s.answer(w, http.StatusOK, map[string]any{"me": u})
	return nil
}

func (s *Server) setup(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		account
		Code string `json:"code"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	norm := func(c string) string { return strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(c)) }
	if s.SetupCode == "" || norm(in.Code) != norm(s.SetupCode) {
		return errSetupCode
	}
	if err := in.check(); err != nil {
		return err
	}
	u, err := s.Store.AddOwner(r.Context(), in.Email, in.Name, in.Password)
	if errors.Is(err, store.ErrTaken) {
		return errSetUp
	}
	if err != nil {
		return err
	}
	return s.signedInAs(w, r, u)
}

func (s *Server) signIn(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	u, err := s.Store.SignIn(r.Context(), strings.TrimSpace(in.Email), in.Password)
	if errors.Is(err, store.ErrNotFound) {
		return errSignIn
	}
	if err != nil {
		return err
	}
	return s.signedInAs(w, r, u)
}

// accept takes an invitation: for the person signed in, or with a new account.
func (s *Server) accept(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		account
		Invite string `json:"invite"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	var id int64
	if v != nil && v.token == nil {
		id = v.ID
	} else if err := in.check(); err != nil {
		return err
	}
	u, err := s.Store.Accept(r.Context(), in.Invite, id, in.Email, in.Name, in.Password)
	if errors.Is(err, store.ErrNotFound) {
		return errInvite
	} else if errors.Is(err, store.ErrTaken) {
		return errHasMail
	} else if err != nil {
		return err
	}
	if id != 0 {
		return s.ok(w, map[string]any{"me": u}, nil)
	}
	return s.signedInAs(w, r, u)
}

func (s *Server) signOut(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if err := s.Store.EndSession(r.Context(), v.session); err != nil {
		return err
	}
	s.setCookie(w, r, "", -time.Second)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Server) password(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	if _, err := s.Store.SignIn(r.Context(), v.Email, in.Old); errors.Is(err, store.ErrNotFound) {
		return errSignIn
	} else if err != nil {
		return err
	}
	if !PasswordFits(in.New) {
		return errPassword
	}
	return s.ok(w, nil, s.Store.SetPassword(r.Context(), v.ID, in.New, v.session))
}

func (s *Server) addToken(w http.ResponseWriter, r *http.Request, v *visitor) error {
	var in struct {
		Name     string `json:"name"`
		ReadOnly bool   `json:"readOnly"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	name, fits := nameFits(in.Name)
	if !fits {
		return errName
	}
	secret, err := s.Store.AddToken(r.Context(), v.ID, name, in.ReadOnly)
	return s.ok(w, map[string]string{"secret": secret}, err)
}

type keyState struct {
	Set   bool `json:"set"`
	Fixed bool `json:"fixed"` // by the environment
}

func (s *Server) keys(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if v.Role != store.Owner {
		return errOwner
	}
	model, err := s.Store.Setting(r.Context(), "model")
	if model == "" {
		model = agent.Model
	}
	of := func(name string) keyState { return keyState{s.key(name) != "", s.Fixed[name] != ""} }
	return s.ok(w, map[string]any{"github": of(keyGitHub), "anthropic": of(keyAnthropic), "model": model}, err)
}

func (s *Server) setKeys(w http.ResponseWriter, r *http.Request, v *visitor) error {
	if v.Role != store.Owner {
		return errOwner
	}
	var in struct {
		GitHub    *string `json:"github"`
		Anthropic *string `json:"anthropic"`
		Model     *string `json:"model"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	if err := s.Keys.Update(map[string]*string{keyGitHub: in.GitHub, keyAnthropic: in.Anthropic}); err != nil {
		return err
	}
	if in.Model != nil {
		if err := s.Store.SetSetting(r.Context(), "model", strings.TrimSpace(*in.Model)); err != nil {
			return err
		}
	}
	return s.keys(w, r, v)
}
