package server

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/store"
)

// OAuth 2.1 for the MCP server, so that Claude and other apps connect themselves: the app registers, sends the person
// here to say yes, and gets a token that ends and renews itself. As in OpenTodo, registration is open only to the
// addresses of apps known here and to the person's own computer, so no other site can collect a code.

const (
	pathResource  = "/.well-known/oauth-protected-resource"
	pathMetadata  = "/.well-known/oauth-authorization-server"
	pathAuthorize = "/oauth/authorize"
	pathToken     = "/oauth/token" // #nosec G101 -- an address
	pathRegister  = "/oauth/register"
	scopeRead     = "read"
	scopeWrite    = "write"
)

func (s *Server) oauthRoutes() {
	resource := func(w http.ResponseWriter, r *http.Request, _ *visitor) error {
		here := s.here(r)
		return s.ok(w, map[string]any{"resource": here + "/mcp", "authorization_servers": []string{here}, "scopes_supported": []string{scopeRead, scopeWrite}, "bearer_methods_supported": []string{"header"}}, nil)
	}
	why := public("an app finds out how to connect before it has a token")
	s.handle("GET "+pathResource, why, resource)
	s.handle("GET "+pathResource+"/mcp", why, resource)
	metadata := func(w http.ResponseWriter, r *http.Request, _ *visitor) error {
		here := s.here(r)
		return s.ok(w, map[string]any{
			"issuer": here, "authorization_endpoint": here + pathAuthorize, "token_endpoint": here + pathToken, "registration_endpoint": here + pathRegister,
			"response_types_supported": []string{"code"}, "grant_types_supported": []string{"authorization_code", "refresh_token"},
			"code_challenge_methods_supported": []string{"S256"}, "scopes_supported": []string{scopeRead, scopeWrite}, "token_endpoint_auth_methods_supported": []string{"none"},
			"authorization_response_iss_parameter_supported": true,
		}, nil)
	}
	s.handle("GET "+pathMetadata, why, metadata)
	s.handle("GET "+pathMetadata+"/mcp", why, metadata)
	s.handle("POST "+pathRegister, public("an app registers before anyone lets it in; it gets nothing by it"), s.register)
	s.handle("POST "+pathToken, public("the code and its PKCE verifier are the proof"), s.token)
	// /oauth/authorize is a page of the app: it signs the person in when need be, asks, and posts the answer here.
	s.handle("GET /api/v1/consent", signedIn.humansOnly(), func(w http.ResponseWriter, r *http.Request, _ *visitor) error {
		c, _, err := s.asked(r, r.URL.Query())
		if err != nil {
			return err
		}
		to, _ := url.Parse(r.FormValue("redirect_uri"))
		return s.ok(w, map[string]string{"name": c.Name, "host": to.Host}, nil)
	})
	s.handle("POST /api/v1/consent", signedIn.humansOnly(), s.consent)
}

// knownApp is the app an address belongs to: "" for none known here.
func knownApp(redirect string) string {
	u, err := url.Parse(redirect)
	if err != nil || u.User != nil || u.Fragment != "" || strings.ContainsAny(redirect, "*\\ \t\n") || len(redirect) > 2000 {
		return ""
	}
	switch {
	case redirect == "https://claude.ai/api/mcp/auth_callback", redirect == "https://claude.com/api/mcp/auth_callback":
		return "Claude"
	case redirect == "https://chatgpt.com/connector_platform_oauth_redirect", strings.HasPrefix(redirect, "https://chatgpt.com/connector/oauth/"):
		return "ChatGPT"
	case u.Scheme == "http" && loopback(u):
		return "this computer"
	}
	return ""
}

func loopback(u *url.URL) bool {
	ip := net.ParseIP(u.Hostname())
	return u.Hostname() == "localhost" || (ip != nil && ip.IsLoopback())
}

func oauthError(code, message string) error {
	return &oauthFailure{code, message}
}

type oauthFailure struct{ code, message string }

func (f *oauthFailure) Error() string { return f.code }

// say answers as RFC 6749 asks.
func (s *Server) say(w http.ResponseWriter, body any, err error) error {
	var f *oauthFailure
	if errors.As(err, &f) {
		s.answer(w, http.StatusBadRequest, map[string]string{"error": f.code, "error_description": f.message})
		return nil
	}
	return s.ok(w, body, err)
}

func (s *Server) register(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if err := s.slow(r); err != nil {
		return err
	}
	var in struct {
		Name      string   `json:"client_name"`
		Redirects []string `json:"redirect_uris"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // what it does not know is ignored (RFC 7591)
		return s.say(w, nil, oauthError("invalid_client_metadata", "not JSON"))
	}
	app := ""
	for i, to := range in.Redirects {
		name := knownApp(to)
		if name == "" || (i > 0 && name != app) {
			app = ""
			break
		}
		app = name
	}
	if app == "" || len(in.Redirects) > 10 {
		return s.say(w, nil, oauthError("invalid_redirect_uri", "Only Claude, ChatGPT and programs on the person's own computer may register. Others use a token from the settings."))
	}
	if app == "this computer" { // it says its own name; people see that it is only what it says
		app = "Local app"
		if n, ok := nameFits(in.Name); ok {
			app = n
		}
	}
	c, err := s.Store.AddClient(r.Context(), app, in.Redirects)
	if errors.Is(err, store.ErrTaken) {
		return errSlowDown
	} else if err != nil {
		return err
	}
	s.answer(w, http.StatusCreated, map[string]any{"client_id": c.ID, "client_name": c.Name, "redirect_uris": c.Redirects,
		"grant_types": []string{"authorization_code", "refresh_token"}, "response_types": []string{"code"}, "token_endpoint_auth_method": "none", "scope": scopeRead + " " + scopeWrite})
	return nil
}

// sameRedirect compares addresses; on the person's own computer the port may be another each time (RFC 8252).
func sameRedirect(kept, asked string) bool {
	if kept == asked {
		return true
	}
	a, err1 := url.Parse(kept)
	b, err2 := url.Parse(asked)
	return err1 == nil && err2 == nil && knownApp(asked) == "this computer" && loopback(a) && a.Hostname() == b.Hostname() && a.Path == b.Path && a.RawQuery == b.RawQuery
}

// asked checks an app's request to be let in.
func (s *Server) asked(r *http.Request, q url.Values) (store.Client, store.Grant, error) {
	g := store.Grant{Client: q.Get("client_id"), Redirect: q.Get("redirect_uri"), Challenge: q.Get("code_challenge")}
	c, err := s.Store.Client(r.Context(), g.Client)
	if errors.Is(err, store.ErrNotFound) {
		return c, g, store.Problems{"This app is not registered here any more. Start again from the app."}
	} else if err != nil {
		return c, g, err
	}
	if !slices.ContainsFunc(c.Redirects, func(to string) bool { return sameRedirect(to, g.Redirect) }) {
		return c, g, store.Problems{"The app asks to send you to an address it did not register."}
	}
	if q.Get("response_type") != "code" || q.Get("code_challenge_method") != "S256" || len(g.Challenge) != 43 {
		return c, g, store.Problems{"The app did not ask in a way that is safe (PKCE with S256)."}
	}
	return c, g, nil
}

func (s *Server) consent(w http.ResponseWriter, r *http.Request, v *visitor) error {
	var in struct {
		Query    string `json:"query"`
		Allow    bool   `json:"allow"`
		ReadOnly bool   `json:"readOnly"`
	}
	if err := read(r, &in); err != nil {
		return err
	}
	q, err := url.ParseQuery(in.Query)
	if err != nil {
		return errUnclear
	}
	_, g, err := s.asked(r, q)
	if err != nil {
		return err
	}
	to, err := url.Parse(g.Redirect)
	if err != nil {
		return errUnclear
	}
	back := to.Query()
	if state := q.Get("state"); state != "" {
		back.Set("state", state)
	}
	back.Set("iss", s.here(r))
	if in.Allow {
		g.User, g.ReadOnly = v.ID, in.ReadOnly
		code, err := s.Store.AddCode(r.Context(), g)
		if err != nil {
			return err
		}
		back.Set("code", code)
	} else {
		back.Set("error", "access_denied")
	}
	to.RawQuery = back.Encode()
	return s.ok(w, map[string]string{"redirect": to.String()}, nil)
}

func (s *Server) token(w http.ResponseWriter, r *http.Request, _ *visitor) error {
	if !s.limit.allow("token "+network(clientAddress(r))+r.PostFormValue("client_id"), s.Now()) {
		return errSlowDown
	}
	client := r.PostFormValue("client_id")
	var access, refresh string
	var err error
	switch r.PostFormValue("grant_type") {
	case "authorization_code":
		access, refresh, err = s.Store.UseCode(r.Context(), r.PostFormValue("code"), client, r.PostFormValue("redirect_uri"), r.PostFormValue("code_verifier"))
	case "refresh_token":
		access, refresh, err = s.Store.Refresh(r.Context(), r.PostFormValue("refresh_token"), client)
	default:
		return s.say(w, nil, oauthError("unsupported_grant_type", "authorization_code or refresh_token"))
	}
	if errors.Is(err, store.ErrNotFound) {
		return s.say(w, nil, oauthError("invalid_grant", "It was used already, is too old, or is not this app's. Connect again."))
	}
	return s.ok(w, map[string]any{"access_token": access, "refresh_token": refresh, "token_type": "Bearer", "expires_in": int(store.AccessLasts.Seconds())}, err)
}
