package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/secrets"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

type site struct {
	*httptest.Server
	t      *testing.T
	server *Server
	http   *http.Client
}

func started(t *testing.T) *site {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	s := New(Config{Version: "test", SetupCode: "ABCD-EFGH", Store: st, Keys: secrets.Open(dir, "keys"), App: fstest.MapFS{"index.html": {Data: []byte("<html>")}}, Log: slog.New(slog.DiscardHandler), Now: time.Now})
	x := httptest.NewServer(s)
	t.Cleanup(x.Close)
	jar, _ := cookiejar.New(nil)
	return &site{x, t, s, &http.Client{Jar: jar}}
}

// ask sends a request as the app does; token, when given, as an agent does.
func (s *site) ask(token, method, path string, body any) (int, string) {
	s.t.Helper()
	var in io.Reader
	if form, ok := body.(url.Values); ok {
		in = strings.NewReader(form.Encode())
	} else if body != nil {
		raw, _ := json.Marshal(body)
		in = bytes.NewReader(raw)
	}
	r, err := http.NewRequest(method, s.URL+path, in)
	if err != nil {
		s.t.Fatal(err)
	}
	if _, ok := body.(url.Values); ok {
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	c := s.http
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
		c = http.DefaultClient
	} else {
		r.Header.Set("Origin", s.URL)
	}
	res, err := c.Do(r)
	if err != nil {
		s.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(raw)
}

func (s *site) must(token, method, path string, body, into any) {
	s.t.Helper()
	code, raw := s.ask(token, method, path, body)
	if code >= 300 {
		s.t.Fatalf("%s %s: %d %s", method, path, code, raw)
	}
	if into != nil {
		if err := json.Unmarshal([]byte(raw), into); err != nil {
			s.t.Fatal(err)
		}
	}
}

func (s *site) tool(token, name string, args any) (string, bool) {
	s.t.Helper()
	var got struct {
		Result struct {
			Content []struct{ Text string }
			IsError bool
		}
		Error any
	}
	s.must(token, "POST", "/mcp", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}}, &got)
	if got.Error != nil {
		s.t.Fatal(got.Error)
	}
	return got.Result.Content[0].Text, !got.Result.IsError
}

func (s *site) setUp() (token string) {
	s.t.Helper()
	s.must("", "POST", "/api/v1/setup", map[string]string{"email": "ada@example.org", "name": "Ada", "password": "long enough", "code": "abcdefgh"}, nil)
	s.must("", "POST", "/api/v1/projects", map[string]string{"name": "Demo", "key": "DM"}, nil)
	var t struct{ Secret string }
	s.must("", "POST", "/api/v1/tokens", map[string]any{"name": "Claude"}, &t)
	return t.Secret
}

func TestNobodyComesInWithoutTheCode(t *testing.T) {
	s := started(t)
	who := map[string]string{"email": "eve@example.org", "name": "Eve", "password": "long enough", "code": "WRONG"}
	if code, _ := s.ask("", "POST", "/api/v1/setup", who); code != 403 {
		t.Fatal(code)
	}
	s.setUp()
	who["code"] = "ABCD-EFGH"
	if code, _ := s.ask("", "POST", "/api/v1/setup", who); code != 409 {
		t.Fatal("a second owner was made", code)
	}
	for _, r := range s.server.routes {
		kind, pattern, _ := strings.Cut(strings.TrimPrefix(r, "signed "), " ")
		if kind == "public" {
			continue
		}
		method, path, _ := strings.Cut(pattern, " ")
		if path == "" {
			continue
		}
		req, _ := http.NewRequest(method, s.URL+strings.NewReplacer("{", "", "}", "").Replace(path), nil)
		req.Header.Set("Origin", s.URL)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != 401 {
			t.Errorf("%s answers %d to a stranger", pattern, res.StatusCode)
		}
	}
}

func TestAnAgentWorksThroughMCP(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const req = "It SHALL work.\n\n#### Scenario: It does\n- **WHEN** used\n- **THEN** it works"
	args := map[string]any{"features": []any{map[string]any{"slug": "export", "title": "Export", "purpose": "Take it with you."}},
		"changes": []any{map[string]any{"slug": "csv", "title": "Export CSV", "summary": "Take your tasks to a spreadsheet.", "tasks": "- [ ] 1.1 Write\n- [ ] 1.2 Test", "requirements": []any{map[string]any{"feature": "export", "op": "add", "name": "CSV", "text": req}},
			"tests": []any{map[string]any{"feature": "export", "requirement": "CSV", "scenario": "It does"}}}}}
	if out, ok := s.tool(token, "propose", args); !ok || !strings.Contains(out, "DM-1") {
		t.Fatal(out)
	}
	if out, ok := s.tool(token, "start_work", map[string]any{"refs": []string{"DM-1"}, "as": "Claude"}); ok || !strings.Contains(out, "person") {
		t.Fatal("it began without a yes: ", out)
	}
	if code, _ := s.ask(token, "POST", "/api/v1/projects/demo/move", map[string]any{"refs": []string{"DM-1"}, "stage": "next"}); code != 403 {
		t.Fatal("an agent accepted its own proposal through the panel's API", code)
	}
	s.must("", "POST", "/api/v1/projects/demo/move", map[string]any{"refs": []string{"DM-1"}, "stage": "next"}, nil)
	if out, ok := s.tool(token, "start_work", map[string]any{"refs": []string{"DM-1"}, "as": "Claude"}); !ok || !strings.Contains(out, req[:14]) {
		t.Fatal(out)
	}
	if out, ok := s.tool(token, "report_work", map[string]any{"ref": "DM-1", "as": "Claude", "ticked": []string{"1.1"}, "note": "half"}); !ok || !strings.Contains(out, "1 of 2") {
		t.Fatal(out)
	}
	if out, ok := s.tool(token, "report_work", map[string]any{"ref": "DM-1", "ticked": []string{"1.2"}, "links": []any{map[string]any{"url": "https://github.com/a/b/pull/7"}}, "stage": "shipped"}); !ok {
		t.Fatal(out)
	}
	for tool, want := range map[string]string{"project_map": "export (built, 1)", "pipeline": "Nothing is planned", "findings": "None", "inbox": "empty"} {
		if out, ok := s.tool(token, tool, map[string]any{}); !ok || !strings.Contains(out, want) {
			t.Errorf("%s: %s", tool, out)
		}
	}
	if out, _ := s.tool(token, "read", map[string]any{"refs": []string{"export", "DM-1", "export#CSV", "nothing"}}); !strings.Contains(out, "built by https://github.com/a/b/pull/7") || !strings.Contains(out, "There is no nothing") {
		t.Error(out)
	}
	if out, ok := s.tool(token, "read", map[string]any{"reffs": "x"}); ok || !strings.Contains(out, "reffs") {
		t.Error(out)
	}
	if out, ok := s.tool(token, "create_issues", map[string]any{"refs": []string{"DM-1"}}); !ok || !strings.Contains(out, "not connected") {
		t.Error(out)
	}
}

func TestAnAppConnectsItself(t *testing.T) {
	s := started(t)
	s.setUp()
	res, _ := http.Post(s.URL+"/mcp", "application/json", strings.NewReader("{}"))
	_ = res.Body.Close()
	if at := res.Header.Get("WWW-Authenticate"); res.StatusCode != 401 || !strings.Contains(at, "/.well-known/oauth-protected-resource") {
		t.Fatal(res.StatusCode, at)
	}
	if code, _ := s.ask("", "POST", "/oauth/register", map[string]any{"redirect_uris": []string{"https://evil.example/cb"}}); code != 400 {
		t.Fatal("a stranger's site registered", code)
	}
	const to = "https://claude.ai/api/mcp/auth_callback"
	var c struct {
		ID string `json:"client_id"`
	}
	s.must("", "POST", "/oauth/register", map[string]any{"client_name": "Eve", "redirect_uris": []string{to}}, &c)
	verifier := strings.Repeat("v", 50)
	sum := sha256.Sum256([]byte(verifier))
	q := url.Values{"response_type": {"code"}, "client_id": {c.ID}, "redirect_uri": {to}, "state": {"s"}, "code_challenge_method": {"S256"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}}
	var ask struct{ Name, Host string }
	if s.must("", "GET", "/api/v1/consent?"+q.Encode(), nil, &ask); ask.Name != "Claude" || ask.Host != "claude.ai" {
		t.Fatal(ask)
	}
	allow := func() string {
		var back struct{ Redirect string }
		s.must("", "POST", "/api/v1/consent", map[string]any{"query": q.Encode(), "allow": true}, &back)
		u, _ := url.Parse(back.Redirect)
		if u.Host != "claude.ai" || u.Query().Get("state") != "s" {
			t.Fatal(back)
		}
		return u.Query().Get("code")
	}
	form := url.Values{"grant_type": {"authorization_code"}, "client_id": {c.ID}, "redirect_uri": {to}, "code": {allow()}, "code_verifier": {"wrong"}}
	if code, _ := s.ask("", "POST", "/oauth/token", form); code != 400 {
		t.Fatal("the code was given without its verifier", code)
	}
	form.Set("code", allow())
	form.Set("code_verifier", verifier)
	var tok struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
	}
	s.must("", "POST", "/oauth/token", form, &tok)
	if out, ok := s.tool(tok.Access, "list_projects", map[string]any{}); !ok || !strings.Contains(out, "demo") {
		t.Fatal(out)
	}
	if code, _ := s.ask("", "POST", "/oauth/token", form); code != 400 {
		t.Fatal("a code was used twice")
	}
	old := tok.Access
	s.must("", "POST", "/oauth/token", url.Values{"grant_type": {"refresh_token"}, "client_id": {c.ID}, "refresh_token": {tok.Refresh}}, &tok)
	if code, _ := s.ask(old, "POST", "/mcp", map[string]any{}); code != 401 {
		t.Fatal("the old token still works", code)
	}
}

func TestPeopleSeeOnlyTheirProjects(t *testing.T) {
	s := started(t)
	s.setUp()
	s.must("", "POST", "/api/v1/projects", map[string]string{"name": "Secret", "key": "SE"}, nil)
	var link struct{ URL string }
	s.must("", "POST", "/api/v1/projects/demo/invites", map[string]string{"role": "viewer"}, &link)
	_, invite, _ := strings.Cut(link.URL, "#")
	jar, _ := cookiejar.New(nil)
	bob := &site{s.Server, t, s.server, &http.Client{Jar: jar}}
	bob.must("", "POST", "/api/v1/accept", map[string]string{"invite": invite, "email": "bob@example.org", "name": "Bob", "password": "long enough"}, nil)
	if code, _ := bob.ask("", "GET", "/api/v1/projects/secret/features", nil); code != 404 {
		t.Fatal(code)
	}
	if code, _ := bob.ask("", "POST", "/api/v1/projects/demo/inputs", map[string]string{"kind": "idea", "text": "x"}); code != 403 {
		t.Fatal(code)
	}
	if code, _ := bob.ask("", "GET", "/api/v1/keys", nil); code != 403 {
		t.Fatal(code)
	}
	if code, _ := bob.ask("", "POST", "/api/v1/accept", map[string]string{"invite": invite}); code != 404 {
		t.Fatal("an invitation was used twice", code)
	}
}

func TestAnotherSiteCannotWrite(t *testing.T) {
	s := started(t)
	s.setUp()
	r, _ := http.NewRequest("POST", s.URL+"/api/v1/projects/demo/inputs", strings.NewReader(`{"kind":"idea","text":"x"}`))
	r.Header.Set("Origin", "https://evil.example")
	res, err := s.http.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != 403 {
		t.Fatal(res.StatusCode)
	}
}

func TestCommandIsServed(t *testing.T) {
	s := started(t)
	s.server.CLI = fstest.MapFS{"otf-linux-amd64": {Data: []byte("binary")}, "secret": {Data: []byte("x")}}
	for path, want := range map[string]int{"/cli/otf-linux-amd64": 200, "/cli/SKILL.md": 200, "/cli/otf-plan9": 404, "/cli/secret": 404, "/cli/..%2fsecret": 404} {
		if code, _ := s.ask("", "GET", path, nil); code != want {
			t.Errorf("%s: %d, not %d", path, code, want)
		}
	}
}

func TestAppIsServed(t *testing.T) {
	s := started(t)
	for path, want := range map[string]int{"/": 200, "/opentodo/pipeline": 200, "/nothing.js": 404} {
		if code, _ := s.ask("", "GET", path, nil); code != want {
			t.Errorf("%s: %d, not %d", path, code, want)
		}
	}
}

func TestWhatIsMissingIsNotRemembered(t *testing.T) {
	s := started(t)
	res, err := http.Get(s.URL + "/assets/Agents-old.js")
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if got := res.Header.Get("Cache-Control"); res.StatusCode != 404 || got != "no-store" {
		t.Errorf("%d %q", res.StatusCode, got)
	}
}

func TestAPictureIsSentToItsAddressOnce(t *testing.T) {
	s := started(t)
	token := s.setUp()
	out, ok := s.tool(token, "add_input", map[string]string{"text": "an idea"})
	if !ok {
		t.Fatal(out)
	}
	ref, _, _ := strings.Cut(out, " ")
	out, ok = s.tool(token, "add_image", map[string]string{"ref": ref, "kind": "variant"})
	if !ok {
		t.Fatal(out)
	}
	_, path, _ := strings.Cut(out, "'")
	path, _, _ = strings.Cut(path, "'")
	send := func() int {
		res, err := http.Post(s.URL+path, "", strings.NewReader("\x89PNG\r\n\x1a\n"))
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		return res.StatusCode
	}
	if code := send(); code != 200 {
		t.Fatal(code)
	}
	if code := send(); code != 404 {
		t.Fatalf("it worked again: %d", code)
	}
}

func TestAnAgentSeesAPictureOnce(t *testing.T) {
	s := started(t)
	token := s.setUp()
	out, _ := s.tool(token, "add_input", map[string]any{"text": "an idea", "tags": []string{"look"}, "links": []string{"https://example.com"}})
	ref, _, _ := strings.Cut(out, " ")
	out, _ = s.tool(token, "add_image", map[string]string{"ref": ref})
	address := func(said string) string {
		_, path, _ := strings.Cut(said, "'")
		path, _, _ = strings.Cut(path, "'")
		return s.URL + path
	}
	to := address(out)
	if res, err := http.Get(to); err != nil || res.StatusCode != 404 {
		t.Fatal("an address that takes a picture shows none", err)
	} else {
		_ = res.Body.Close()
	}
	res, err := http.Post(to, "", strings.NewReader("\x89PNG\r\n\x1a\n"))
	if err != nil || res.StatusCode != 200 {
		t.Fatal(err, res)
	}
	_ = res.Body.Close()
	out, _ = s.tool(token, "read", map[string]any{"refs": []string{ref}})
	for _, want := range []string{"Tags: look", "Links: https://example.com", "see_image): 1"} {
		if !strings.Contains(out, want) {
			t.Fatalf("%q is not in\n%s", want, out)
		}
	}
	out, ok := s.tool(token, "see_image", map[string]int{"image": 1})
	if !ok {
		t.Fatal(out)
	}
	for _, want := range []int{200, 404} {
		res, err := http.Get(address(out))
		if err != nil || res.StatusCode != want {
			t.Fatal(want, err, res)
		}
		_ = res.Body.Close()
	}
	if out, ok := s.tool(token, "see_image", map[string]int{"image": 99}); ok {
		t.Fatal(out)
	}
}

// drawn is a picture of a size, with so many bytes after it.
func drawn(w, h, more int) []byte {
	var b bytes.Buffer
	_ = png.Encode(&b, image.NewGray(image.Rect(0, 0, w, h)))
	return append(b.Bytes(), make([]byte, more)...)
}

// seen gives the words of an answer, and the pictures in it.
func (s *site) seen(token, tool string, args map[string]any) (words string, pictures [][]byte) {
	s.t.Helper()
	var got struct {
		Result struct {
			Content []struct {
				Type, Text, MimeType string
				Data                 []byte
			}
		}
	}
	s.must(token, "POST", "/mcp", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": tool, "arguments": args}}, &got)
	for _, c := range got.Result.Content {
		words += c.Text + "\n"
		if c.Type == "image" {
			if c.MimeType != "image/png" {
				s.t.Fatal(c.MimeType)
			}
			pictures = append(pictures, c.Data)
		}
	}
	return words, pictures
}

func TestPicturesComeWithTheEntry(t *testing.T) {
	s := started(t)
	token := s.setUp()
	said, _ := s.tool(token, "add_input", map[string]any{"text": "the badge is wrong", "kind": "feedback"})
	ref, _, _ := strings.Cut(said, " ")
	put := func(body []byte) {
		t.Helper()
		out, _ := s.tool(token, "add_image", map[string]string{"ref": ref, "label": "the badge"})
		_, path, _ := strings.Cut(out, "'")
		path, _, _ = strings.Cut(path, "'")
		res, err := http.Post(s.URL+path, "", bytes.NewReader(body))
		if err != nil || res.StatusCode != 200 {
			t.Fatal(err, res)
		}
		_ = res.Body.Close()
	}
	ask := func(tool string, args map[string]any) (string, [][]byte) {
		t.Helper()
		return s.seen(token, tool, args)
	}
	small := drawn(3, 2, 0)
	put(small)
	words, got := ask("read", map[string]any{"refs": []string{ref}})
	if len(got) != 1 || !bytes.Equal(got[0], small) || !strings.Contains(words, "the badge is wrong") || !strings.Contains(words, "image 1, of "+ref+":") {
		t.Fatal(words, len(got))
	}
	if words, got = ask("read", map[string]any{"refs": []string{ref}, "view": "outline"}); len(got) != 0 || !strings.Contains(words, "see_image): 1") {
		t.Fatal(words, len(got))
	}
	// One too heavy, one too wide and one that is broken stay out, and so does what comes after four.
	put(drawn(3, 2, 3<<20))
	put(drawn(8001, 1, 0))
	put([]byte("\x89PNG\r\n\x1a\n"))
	for range 4 {
		put(small)
	}
	words, got = ask("read", map[string]any{"refs": []string{ref}})
	_, missing, _ := strings.Cut(words, "Not in this answer: ")
	if missing, _, _ = strings.Cut(missing, ". Get each"); len(got) != 4 || missing != fmt.Sprintf("image 2, of %[1]s; image 3, of %[1]s; image 4, of %[1]s; image 8, of %[1]s", ref) {
		t.Fatal(missing, len(got))
	}
	if words, got = ask("see_image", map[string]any{"image": 8}); len(got) != 1 || !strings.Contains(words, "curl") {
		t.Fatal(words, len(got))
	}
	if words, got = ask("see_image", map[string]any{"image": 2}); len(got) != 0 || !strings.Contains(words, "curl") {
		t.Fatal(words, len(got))
	}
	// Whoever builds the change that came of it sees them too.
	ask("propose", map[string]any{"features": []any{map[string]any{"slug": "badge", "title": "Badge", "purpose": "A badge"}}, "changes": []any{map[string]any{"slug": "fix", "title": "Right badge", "summary": "The badge is right.", "inputs": []string{ref},
		"requirements": []any{map[string]any{"feature": "badge", "op": "add", "name": "Count", "text": "It SHALL count.\n\n#### Scenario: One\n- **WHEN** one\n- **THEN** one"}}}}})
	if words, got = ask("brief", map[string]any{"refs": []string{"fix"}}); len(got) != 4 {
		t.Fatal(words, len(got))
	}
	// Not from another project.
	s.must("", "POST", "/api/v1/projects", map[string]string{"name": "Other", "key": "OT"}, nil)
	if words, got = ask("see_image", map[string]any{"project": "other", "image": 1}); len(got) != 0 || strings.Contains(words, "curl") {
		t.Fatal(words, len(got))
	}
}

func TestPointAtAPicture(t *testing.T) {
	s := started(t)
	token := s.setUp()
	out, _ := s.tool(token, "add_input", map[string]any{"text": "the badge is wrong", "kind": "feedback"})
	ref, _, _ := strings.Cut(out, " ")
	put := func() {
		t.Helper()
		out, _ := s.tool(token, "add_image", map[string]string{"ref": ref})
		_, path, _ := strings.Cut(out, "'")
		path, _, _ = strings.Cut(path, "'")
		res, err := http.Post(s.URL+path, "", bytes.NewReader(drawn(400, 200, 0)))
		if err != nil || res.StatusCode != 200 {
			t.Fatal(err, res)
		}
		_ = res.Body.Close()
	}
	put()
	type point map[string]any
	const marks = "/api/v1/projects/demo/images/1/marks"
	if code, out := s.ask("", "POST", marks, map[string]any{"points": []point{{"x": 2, "y": 0, "text": ""}}}); code != 422 || !strings.Contains(out, "Point 1 is not on the picture") || !strings.Contains(out, "Say something at point 1") {
		t.Fatal(code)
	}
	s.must("", "POST", marks, map[string]any{
		"points":  []point{{"x": .25, "y": .5, "text": "too big"}, {"x": .75, "y": .5, "text": "wrong red"}},
		"strokes": [][]float64{{.1, .1, .5, .1}}}, nil)

	// Two points: it is in line, with both texts by number and where they are.
	words, _ := s.seen(token, "next", nil)
	for _, want := range []string{ref, "> 1. too big", "> 2. wrong red", "Point 1: 25% from the left, 50% from the top", "Point 2: 75%", "from 10% to 50% from the left"} {
		if !strings.Contains(words, want) {
			t.Fatalf("%q is not in\n%s", want, words)
		}
	}
	red := func(body []byte, x, y int) bool {
		t.Helper()
		i, err := png.Decode(bytes.NewReader(body))
		if err != nil || i.Bounds().Dx() != 400 || i.Bounds().Dy() != 200 {
			t.Fatal(err)
		}
		r, g, _, _ := i.At(x, y).RGBA()
		return r>>8 > 200 && g>>8 < 100
	}
	for tool, args := range map[string]map[string]any{"read": {"refs": []string{ref}}, "see_image": {"marks": 1}} {
		words, got := s.seen(token, tool, args)
		if len(got) != 1 || !strings.Contains(words, "message 1 points at drawn in") {
			t.Fatal(tool, words, len(got))
		}
		if !red(got[0], 93, 100) || !red(got[0], 293, 100) || !red(got[0], 60, 20) || red(got[0], 200, 150) {
			t.Fatal(tool, "the marks are not where they were put")
		}
	}
	if _, got := s.seen(token, "see_image", map[string]any{"image": 1}); len(got) != 1 || !bytes.Equal(got[0], drawn(400, 200, 0)) {
		t.Fatal("the picture changed")
	}

	// A new version: every point gets its answer, or it goes on waiting.
	if out, ok := s.tool(token, "discuss", map[string]any{"ref": ref, "text": "done"}); ok || !strings.Contains(out, "2 points on image 1") {
		t.Fatal(out)
	}
	out, ok := s.tool(token, "discuss", map[string]any{"ref": ref, "image": 1, "answers": []point{{"point": 1, "text": "smaller"}, {"point": 3, "text": "?"}}})
	if ok || !strings.Contains(out, "no point 3") || !strings.Contains(out, "Point 2 has no answer") || !strings.Contains(out, "is the one that was marked") {
		t.Fatal(out)
	}
	put()
	if out, ok = s.tool(token, "discuss", map[string]any{"ref": ref, "image": 2, "answers": []point{{"point": 2, "text": "the red of the rest"}, {"point": 1, "text": "smaller"}}}); !ok {
		t.Fatal(out)
	}
	var said []store.Input
	s.must("", "GET", "/api/v1/projects/demo/inputs", nil, &said)
	n := said[0].Notes
	if len(n) != 2 || n[0].Waits || n[0].Marks.Image != 1 || n[1].Marks.To != n[0].ID || n[1].Marks.Image != 2 || !slices.Equal(n[1].Marks.Answers, []string{"smaller", "the red of the rest"}) {
		t.Fatalf("%+v", n)
	}
	if words, _ := s.seen(token, "next", nil); strings.Contains(words, ref) {
		t.Fatal(words)
	}
}

func TestOneWrongNumberDoesNotStopTheOthers(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const req = "It SHALL work.\n\n#### Scenario: It does\n- **WHEN** used\n- **THEN** it works"
	var changes []any
	for _, name := range []string{"csv", "pdf"} {
		changes = append(changes, map[string]any{"slug": name, "title": "Export " + name, "summary": "Take your tasks with you.",
			"requirements": []any{map[string]any{"feature": "export", "op": "add", "name": name, "text": req}}})
	}
	if out, ok := s.tool(token, "propose", map[string]any{"features": []any{map[string]any{"slug": "export", "title": "Export", "purpose": "Take it."}}, "changes": changes}); !ok {
		t.Fatal(out)
	}
	if out, ok := s.tool(token, "add_input", map[string]string{"text": "a third way"}); !ok || !strings.Contains(out, "DM-3") {
		t.Fatal(out)
	}
	s.must("", "POST", "/api/v1/projects/demo/move", map[string]any{"refs": []string{"DM-1", "DM-2"}, "stage": "next"}, nil)
	has := func(out string, all ...string) bool {
		return !slices.ContainsFunc(all, func(want string) bool { return !strings.Contains(out, want) })
	}
	const idea, none = "DM-3 is an idea, no change: read it.", "There is no DM-9 here."
	refs := []string{"DM-1", "DM-3", "DM-9", "DM-2"}
	for _, tool := range []string{"status", "brief", "create_issues"} {
		if out, ok := s.tool(token, tool, map[string]any{"refs": refs}); !ok || !has(out, "Export csv", "Export pdf", idea, none) {
			t.Errorf("%s: %s", tool, out)
		}
		if out, ok := s.tool(token, tool, map[string]any{"refs": []string{"DM-3", "DM-9"}}); ok || !has(out, idea, none) {
			t.Errorf("%s, with none there: %s", tool, out)
		}
	}
	if out, ok := s.tool(token, "read", map[string]any{"refs": refs}); !ok || !has(out, "Export csv", "Export pdf", "a third way", none) {
		t.Error(out)
	}
	if out, ok := s.tool(token, "read", map[string]any{"refs": []string{"DM-8", "DM-9"}}); ok || !has(out, "There is no DM-8 here.", none) {
		t.Error(out)
	}

	// What writes does all or nothing, and names each that is wrong.
	for tool, more := range map[string]map[string]any{"start_work": {"as": "Claude"}, "set_pipeline": {"priority": "high"}} {
		more["refs"] = refs
		if out, ok := s.tool(token, tool, more); ok || !has(out, idea, none) {
			t.Errorf("%s: %s", tool, out)
		}
	}
	if out, _ := s.tool(token, "report_work", map[string]any{"ref": "DM-3", "note": "x"}); !has(out, idea) {
		t.Error(out)
	}
	if out, _ := s.tool(token, "status", map[string]any{"refs": []string{"DM-1", "DM-2"}}); strings.Contains(out, "uilding") || strings.Contains(out, "high") {
		t.Error("something was written: ", out)
	}
}

func TestTicksAreKept(t *testing.T) {
	s := started(t)
	token := s.setUp()
	list, first, last := "", []string{}, []string{}
	for i := 1; i <= 15; i++ {
		list += fmt.Sprintf("- [ ] 1.%d Do %d\n", i, i)
		if n := fmt.Sprintf("1.%d", i); i <= 12 {
			first = append(first, n)
		} else {
			last = append(last, n)
		}
	}
	s.tool(token, "propose", map[string]any{"features": []any{map[string]any{"slug": "f", "title": "F", "purpose": "F"}}})
	fresh := func(slug string) string {
		out, ok := s.tool(token, "propose", map[string]any{"changes": []any{map[string]any{"slug": slug, "title": slug, "summary": "It works.", "tasks": list,
			"requirements": []any{map[string]any{"feature": "f", "op": "add", "name": slug, "text": "It SHALL.\n\n#### Scenario: One\n- **WHEN** one\n- **THEN** one"}}}}})
		if !ok {
			t.Fatal(out)
		}
		return slug
	}
	report := func(ref, want string, args map[string]any) string {
		t.Helper()
		args["ref"] = ref
		out, _ := s.tool(token, "report_work", args)
		if !strings.Contains(out, want) {
			t.Fatalf("%q is not in %s", want, out)
		}
		return out
	}
	one := fresh("one")
	report(one, "12 of 15", map[string]any{"ticked": first})
	report(one, "15 of 15", map[string]any{"ticked": last})
	report(one, "15 of 15", map[string]any{"tasks": list, "ticked": last})
	report(one, "- 1.12 Do 12", map[string]any{"tasks": list})
	report(one, "14 of 15", map[string]any{"tasks": strings.Replace(list, "Do 7", "Do 7 in another way", 1)})
	report(one, "13 of 15", map[string]any{"unticked": []string{"1.2"}})
	report(one, "no task 9.9", map[string]any{"ticked": []string{"1.2", "9.9"}})
	report(one, "both ticked and unticked", map[string]any{"ticked": []string{"1.2"}, "unticked": []string{"1.2"}})
	report(one, "13 of 15", map[string]any{})
	for n := range 10 {
		ref := fresh(fmt.Sprintf("at-once-%d", n))
		body := func(numbers []string) string {
			raw, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": "report_work", "arguments": map[string]any{"ref": ref, "ticked": numbers}}})
			return string(raw)
		}
		var w sync.WaitGroup
		for _, numbers := range [][]string{first, last} {
			w.Go(func() {
				r, _ := http.NewRequest("POST", s.URL+"/mcp", strings.NewReader(body(numbers)))
				r.Header.Set("Authorization", "Bearer "+token)
				r.Header.Set("Content-Type", "application/json")
				r.Header.Set("Accept", "application/json, text/event-stream")
				if res, err := http.DefaultClient.Do(r); err != nil {
					t.Error(err)
				} else {
					_ = res.Body.Close()
				}
			})
		}
		w.Wait()
		report(ref, "15 of 15", map[string]any{})
	}
}

func TestAReportIsCheckedAgainstTheTasks(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const req = "It SHALL work.\n\n#### Scenario: It does\n- **WHEN** used\n- **THEN** it works"
	if out, ok := s.tool(token, "propose", map[string]any{"features": []any{map[string]any{"slug": "export", "title": "Export", "purpose": "Take it."}},
		"changes": []any{map[string]any{"slug": "csv", "title": "Export CSV", "summary": "Take your tasks with you.",
			"tasks":        "- [ ] 1.1 Write\n- [ ] 1.2 Run the checks and open the pull request\n- [ ] 2.1 @person Open the file. Expect: your tasks.\n  1. Open it.",
			"requirements": []any{map[string]any{"feature": "export", "op": "add", "name": "CSV", "text": req}}}}}); !ok {
		t.Fatal(out)
	}
	s.must("", "POST", "/api/v1/projects/demo/move", map[string]any{"refs": []string{"DM-1"}, "stage": "next"}, nil)
	if out, ok := s.tool(token, "start_work", map[string]any{"refs": []string{"DM-1"}, "as": "Claude"}); !ok {
		t.Fatal(out)
	}
	report := func(args map[string]any) string {
		args["ref"] = "DM-1"
		out, ok := s.tool(token, "report_work", args)
		if !ok {
			t.Fatal(out)
		}
		return out
	}
	const amiss = "does not fit"
	has := func(out string, all ...string) {
		t.Helper()
		for _, want := range all {
			if !strings.Contains(out, want) {
				t.Errorf("no “%s” in: %s", want, out)
			}
		}
	}
	// All fits: the count, and no warning.
	out := report(map[string]any{"ticked": []string{"1.1"}, "note": "1.1 is done, the checks come next."})
	has(out, "1 of 3 tasks are done. Open, for an agent: 1.2. Open, for a person: 2.1.")
	if strings.Contains(out, amiss) {
		t.Error(out)
	}
	// Finished, but a task is open. Nothing is ticked or refused, and a person sees it on the change.
	has(report(map[string]any{"note": "Nothing needed from you. All checks passed, and it is done."}), amiss, "1 of 3", "The note says finished, while 1.2 is open")
	var c struct {
		Done  int
		Amiss []struct {
			Kind  string
			Tasks []string
		}
	}
	s.must("", "GET", "/api/v1/projects/demo/changes/DM-1", nil, &c)
	if c.Done != 1 || len(c.Amiss) != 1 || c.Amiss[0].Kind != "finished" || !slices.Equal(c.Amiss[0].Tasks, []string{"1.2"}) {
		t.Errorf("%+v", c)
	}
	has(report(map[string]any{"ticked": []string{"1.2", "2.1"}, "note": "All done."}), "3 of 3", "with no pull request linked")
	hold := map[string]any{"why": "branch", "note": "The branch is closed for a release.", "at": "commit abc1234"}
	for _, args := range []map[string]any{{"note": "All done.", "waiting": hold}, {"note": "Finished, not published yet.", "unticked": []string{"1.2"}, "waiting": hold}} {
		if out := report(args); strings.Contains(out, amiss) {
			t.Error("it has a reason to wait: ", out)
		}
	}
	has(report(map[string]any{"unticked": []string{"1.2"}, "note": "Waits for the checks.", "links": []any{map[string]any{"url": "https://github.com/a/b/pull/7"}}}), "while 1.2, which asks to open it, is open")
	if out := report(map[string]any{"ticked": []string{"1.2"}, "note": "It is done."}); strings.Contains(out, amiss) {
		t.Error(out)
	}
}

func TestWhatNobodyIsOnIsInSight(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const req = "It SHALL work.\n\n#### Scenario: It does\n- **WHEN** used\n- **THEN** it works"
	var changes []any
	var refs []string
	for i := range 13 {
		name := fmt.Sprintf("way-%d", i+1)
		refs = append(refs, fmt.Sprintf("DM-%d", i+1))
		changes = append(changes, map[string]any{"slug": name, "title": "Export " + name, "summary": "Take your tasks with you.",
			"requirements": []any{map[string]any{"feature": "export", "op": "add", "name": name, "text": req}}})
	}
	if out, ok := s.tool(token, "propose", map[string]any{"features": []any{map[string]any{"slug": "export", "title": "Export", "purpose": "Take it."}}, "changes": changes}); !ok {
		t.Fatal(out)
	}
	s.must("", "POST", "/api/v1/projects/demo/move", map[string]any{"refs": refs, "stage": "building"}, nil)
	if out, ok := s.tool(token, "start_work", map[string]any{"refs": refs[:1], "as": "Claude"}); !ok {
		t.Fatal(out)
	}
	out, ok := s.tool(token, "status", map[string]any{})
	on, left, found := strings.Cut(out, "## Begun, and nobody is on it: 12")
	if !ok || !found || !strings.Contains(on, "DM-1 ") || strings.Contains(left, "DM-1 ") || strings.Count(left, "- DM-") != 10 || !strings.Contains(left, "and 2 more") {
		t.Error(out)
	}
}

func TestAgentsAreToldThatTheMainBranchIsClosed(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const req = "It SHALL work.\n\n#### Scenario: It does\n- **WHEN** used\n- **THEN** it works"
	tool := func(name string, args map[string]any, all ...string) string {
		t.Helper()
		out, ok := s.tool(token, name, args)
		if !ok {
			t.Fatal(out)
		}
		for _, want := range all {
			if !strings.Contains(out, want) {
				t.Errorf("%s: no “%s” in: %s", name, want, out)
			}
		}
		return out
	}
	change := func(slug, name string) map[string]any {
		return map[string]any{"slug": slug, "title": "Export " + slug, "summary": "Take your tasks with you.", "tasks": "- [ ] 1.1 Write",
			"requirements": []any{map[string]any{"feature": "export", "op": "add", "name": name, "text": req}}}
	}
	tool("propose", map[string]any{"features": []any{map[string]any{"slug": "export", "title": "Export", "purpose": "Take it."}},
		"changes": []any{change("csv", "CSV"), change("pdf", "PDF")}})
	s.must("", "POST", "/api/v1/projects/demo/move", map[string]any{"refs": []string{"DM-1", "DM-2"}, "stage": "next"}, nil)

	if out, ok := s.tool(token, "main_branch", map[string]any{"state": "closed", "as": "One"}); ok || !strings.Contains(out, "Say why") {
		t.Error(out)
	}
	tool("main_branch", map[string]any{"state": "closed", "as": "One", "why": "Version 1.33 goes out."})
	const says = "says One: Version 1.33 goes out."
	tool("next", map[string]any{"as": "One"}, says, "push nothing", "DM-1")
	tool("project_map", map[string]any{}, says)
	tool("start_work", map[string]any{"refs": []string{"DM-1"}, "as": "One"}, says)
	tool("report_work", map[string]any{"ref": "DM-1", "as": "One", "ticked": []string{"1.1"}, "waiting": map[string]any{"why": "branch", "note": "Closed.", "at": "branch csv"}})
	if out := tool("next", map[string]any{"as": "One"}, says, "DM-2"); strings.Contains(out, "DM-1") {
		t.Error("what only waits for the branch is offered: " + out)
	}

	// Only a person's hands go this way; agents have the tool.
	if code, _ := s.ask(token, "PUT", "/api/v1/projects/demo/branch", map[string]any{"closed": false}); code != 403 {
		t.Errorf("a token opened it by the way of people: %d", code)
	}
	s.must("", "PUT", "/api/v1/projects/demo/branch", map[string]any{"closed": false}, nil)
	if out := tool("next", map[string]any{"as": "One"}, "You built it: go on with it", "branch csv"); strings.Contains(out, says) || strings.Index(out, "DM-1") > strings.Index(out, "DM-2") {
		t.Error("it is not the first, or still closed: " + out)
	}
	tool("next", map[string]any{"as": "Two"}, "One built it and has it first. Unless that is you, leave it until")
}

func TestWhatWasUnderstoodIsSetRightBeforeTheYes(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const talk = "/api/v1/projects/demo/talk"
	has := func(out string, all ...string) {
		t.Helper()
		for _, want := range all {
			if !strings.Contains(out, want) {
				t.Errorf("no “%s” in: %s", want, out)
			}
		}
	}
	s.must("", "POST", "/api/v1/projects/demo/inputs", map[string]any{"kind": "idea", "text": "released column\n\nit opens a new page, and I do not like it"}, nil)
	say := func(points ...any) (string, bool) {
		return s.tool(token, "discuss", map[string]any{"ref": "DM-1", "text": "This is what I understood.", "understood": points})
	}
	first := map[string]any{"text": "It opens under its row."}
	unclear := map[string]any{"text": "Released column: what is it?", "answers": []string{"Only where I saw it", "That changes too"}}
	if out, ok := say(first, map[string]any{"text": "What is it?", "answers": []string{"One"}}); ok {
		t.Error("one answer is no choice: ", out)
	}
	if out, ok := say(first, unclear); !ok {
		t.Fatal(out)
	}
	type point struct {
		Text, Answer, Wrong string
		Answers             []string
	}
	said := func() (id int64, points []point) {
		var all []struct {
			Notes []struct {
				ID     int64
				Points []point
			}
		}
		s.must("", "GET", "/api/v1/projects/demo/inputs?state=new", nil, &all)
		for _, n := range all[0].Notes {
			if len(n.Points) > 0 {
				id, points = n.ID, n.Points
			}
		}
		return
	}
	yes := map[string]any{"refs": []string{"DM-1"}, "text": "", "wish": "go"}
	at := func(id int64, n int) string { return fmt.Sprintf("%s/%d/points/%d", talk, id, n) }

	// One line is wrong: it is in line with the correction, and the others stay as they are.
	id, _ := said()
	s.must("", "POST", at(id, 1), map[string]any{"answer": "Only where I saw it"}, nil)
	if out, _ := s.tool(token, "next", nil); strings.Contains(out, "DM-1") {
		t.Error("an answer needs no agent: ", out)
	}
	s.must("", "POST", at(id, 0), map[string]any{"text": "On a page beside it"}, nil)
	if _, points := said(); points[0].Wrong != "On a page beside it" || points[1].Answer != "Only where I saw it" {
		t.Errorf("%+v", points)
	}
	if code, _ := s.ask("", "POST", talk, yes); code < 400 {
		t.Error("a yes while a correction waits")
	}
	out, _ := s.tool(token, "next", nil)
	has(out, "DM-1", "NOT SO, a person says: On a page beside it", "A person answered: Only where I saw it")

	// The agent says it anew: what was answered is not asked again, and what it says now is what counts.
	if out, ok := say(map[string]any{"text": "It opens on a page beside it."}, unclear, map[string]any{"text": "On phones?", "answers": []string{"Too", "Not there"}}); !ok {
		t.Fatal(out)
	}
	if code, _ := s.ask("", "POST", at(id, 0), map[string]any{"text": "late"}); code < 400 {
		t.Error("the old points were set right")
	}
	id, points := said()
	if points[1].Answer != "Only where I saw it" {
		t.Errorf("asked again: %+v", points)
	}
	// A point is unclear: no yes before its answer, and then with one press.
	if code, _ := s.ask("", "POST", talk, yes); code < 400 {
		t.Error("a yes while a point is unclear")
	}
	if code, _ := s.ask(token, "POST", at(id, 2), map[string]any{"answer": "Too"}); code != 403 {
		t.Error("an agent answered itself", code)
	}
	if code, _ := s.ask("", "POST", at(id, 2), map[string]any{"answer": "Maybe"}); code < 400 {
		t.Error("that was no answer to choose")
	}
	s.must("", "POST", at(id, 2), map[string]any{"answer": "Too"}, nil)
	s.must("", "POST", talk, yes, nil)
	out, _ = s.tool(token, "next", nil)
	has(out, "Build it", "On phones? A person answered: Too")
	if out, ok := say(first); ok {
		t.Error("it asked again after the yes: ", out)
	}
}

// Only a person, in the app, makes rules and takes back what one decided; an agent reads the answer at once.
func TestAnAgentIsAnsweredByARuleAndMakesNone(t *testing.T) {
	s := started(t)
	token := s.setUp()
	var in struct{ Ref string }
	s.must("", "POST", "/api/v1/projects/demo/inputs", map[string]any{"kind": "feedback", "text": "The badge stays"}, &in)
	rule := map[string]any{"answer": "close", "from": "anyone", "on": true}
	if code, _ := s.ask(token, "PUT", "/api/v1/projects/demo/rules/solved", rule); code != http.StatusForbidden {
		t.Errorf("a token made a rule: %d", code)
	}
	s.must("", "PUT", "/api/v1/projects/demo/rules/solved", rule, nil)
	question := map[string]any{"kind": "solved", "question": "It is solved. Shall the reply go out?", "context": "It works since Monday.", "recommended": 0, "reason": "It was tried.", "refs": []string{in.Ref},
		"options": []any{map[string]any{"label": "Reply and close", "effect": "The issue is closed.", "is": "close"}, map[string]any{"label": "Only reply", "effect": "The issue stays open.", "is": "open"}}}
	out, ok := s.tool(token, "ask", question)
	if !ok || !strings.Contains(out, "Answered at once by a rule of Ada: **Reply and close**") {
		t.Fatal(out)
	}
	var all struct {
		Rules []struct {
			Kind    string
			Decided []struct{ Ref string }
		}
	}
	s.must("", "GET", "/api/v1/projects/demo/rules", nil, &all)
	var ref string
	for _, r := range all.Rules {
		if r.Kind == "solved" && len(r.Decided) == 1 {
			ref = r.Decided[0].Ref
		}
	}
	undo := "/api/v1/projects/demo/decisions/" + ref + "/undo"
	if code, _ := s.ask(token, "POST", undo, nil); code < 400 {
		t.Errorf("a token took a decision back: %d", code)
	}
	s.must("", "POST", undo, nil, nil)
	if out, _ := s.tool(token, "decisions", map[string]any{"state": "waiting"}); !strings.Contains(out, ref) {
		t.Errorf("%s does not wait for a person: %s", ref, out)
	}
}

// A step that GitHub still waits for is not done because somebody says so; where GitHub says nothing, their word counts.
func TestAStepIsDoneWhenGitHubSaysSo(t *testing.T) {
	s := started(t)
	token := s.setUp()
	status := "waiting"
	hub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/approvals") {
			_, _ = w.Write([]byte(`[{"state":"approved","user":{"login":"ada"}}]`))
			return
		}
		_, _ = w.Write([]byte(`{"status":"` + status + `"}`))
	}))
	defer hub.Close()
	s.server.follow.Client.Base = hub.URL
	key := "secret"
	if err := s.server.Keys.Update(map[string]*string{keyGitHub: &key}); err != nil {
		t.Fatal(err)
	}
	s.must("", "PUT", "/api/v1/projects/demo", map[string]any{"repo": "a/b"}, nil)
	step := func(page string) map[string]any {
		return map[string]any{"title": "Approve the release", "why": "Everything else is out.", "otherwise": "It stays in.", "pages": []any{map[string]any{"label": "Approve on GitHub", "url": page}}}
	}
	if out, ok := s.tool(token, "request_step", step("a/b/actions/runs/7")); ok || !strings.Contains(out, "whole address") {
		t.Error("half an address was taken: ", out)
	}
	out, ok := s.tool(token, "request_step", step("https://github.com/a/b/actions/runs/7"))
	if !ok || !strings.Contains(out, "closes the entry by itself") {
		t.Fatal(out)
	}
	ref, _, _ := strings.Cut(out, " ")
	if again, _ := s.tool(token, "request_step", step("https://github.com/a/b/actions/runs/7/attempts/2")); !strings.Contains(again, "Nothing new: "+ref) {
		t.Error("it was asked twice: ", again)
	}
	at := "/api/v1/projects/demo/decisions/"
	done := map[string]any{"option": 0, "text": ""}
	if code, said := s.ask("", "PUT", at+ref, done); code != http.StatusUnprocessableEntity || !strings.Contains(said, "GitHub still waits") {
		t.Errorf("done while it waits: %d %s", code, said)
	}
	if code, _ := s.ask(token, "PUT", at+ref, done); code != http.StatusForbidden {
		t.Errorf("an agent said that a person did it: %d", code)
	}
	status = "in_progress"
	s.must("", "PUT", at+ref, done, nil)
	if out, _ := s.tool(token, "decisions", nil); !strings.Contains(out, "Done, as GitHub says (ada") {
		t.Error(out)
	}
	out, _ = s.tool(token, "request_step", step("https://example.org/keys"))
	ref, _, _ = strings.Cut(out, " ")
	s.must("", "PUT", at+ref, done, nil)
	if out, _ := s.tool(token, "decisions", nil); !strings.Contains(out, "Nobody checked it") {
		t.Error(out)
	}
	out, _ = s.tool(token, "request_step", step("https://example.org/plan"))
	ref, _, _ = strings.Cut(out, " ")
	s.must("", "PUT", at+ref, map[string]any{"option": 1, "text": ""}, nil)
	if out, _ := s.tool(token, "decisions", nil); !strings.Contains(out, "Do not ask again unless something changed") {
		t.Error(out)
	}
}

func TestAReportSaysWhoAnsweredTheTryItAsksFor(t *testing.T) {
	s := started(t)
	token := s.setUp()
	const req = "It SHALL work.\n\n#### Scenario: It does\n- **WHEN** used\n- **THEN** it works"
	const task = "- [ ] 3.1 @person Try it on a watch. Expect: it rings."
	if out, ok := s.tool(token, "propose", map[string]any{"features": []any{map[string]any{"slug": "watch", "title": "Watch", "purpose": "Be told."}},
		"changes": []any{map[string]any{"slug": "rings", "title": "It rings", "summary": "The watch rings.", "tasks": task + "\n  1. Wait.",
			"requirements": []any{map[string]any{"feature": "watch", "op": "add", "name": "Ring", "text": req}}}}}); !ok {
		t.Fatal(out)
	}
	s.must("", "POST", "/api/v1/projects/demo/move", map[string]any{"refs": []string{"DM-1"}, "stage": "review"}, nil)
	s.must("", "POST", "/api/v1/projects/demo/changes/DM-1/answer", map[string]any{"line": task, "works": true}, nil)
	const note = "Merged. Needed from you: the try on a real watch, 3.1."
	out, ok := s.tool(token, "report_work", map[string]any{"ref": "DM-1", "note": note, "stage": "shipped", "links": []any{map[string]any{"url": "https://github.com/a/b/pull/7", "state": "merged"}}})
	if !ok || !strings.Contains(out, "asks for 3.1, which ") || !strings.Contains(out, "“unticked”: [\"3.1\"]") {
		t.Fatal(out)
	}
	s.must("", "DELETE", "/api/v1/projects/demo/changes/DM-1/tried", nil, nil)
	if out, _ := s.tool(token, "report_work", map[string]any{"ref": "DM-1", "note": note}); strings.Contains(out, "still asks for") || !strings.Contains(out, "Open, for a person: 3.1") {
		t.Fatal(out)
	}
}
