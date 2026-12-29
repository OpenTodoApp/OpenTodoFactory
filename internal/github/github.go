// Package github reads repositories and pull requests, and makes issues, with a token the owner gives.
package github

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// Client talks to GitHub's REST API.
type Client struct {
	// Token is asked for at each request, so that a new one works at once; "" reads public repositories only.
	Token func() string
	HTTP  *http.Client
	Base  string // https://api.github.com
}

// New is a client for github.com.
func New(token func() string) *Client {
	return &Client{Token: token, HTTP: &http.Client{Timeout: 5 * time.Minute}, Base: "https://api.github.com"}
}

// Error is GitHub's refusal, in words a person can act on.
type Error struct {
	Status  int
	Message string
}

func (e *Error) Error() string {
	switch e.Status {
	case http.StatusUnauthorized:
		return "GitHub does not know the token. Make a new one and save it in the settings."
	case http.StatusForbidden:
		return "The token may not do this (" + e.Message + "). It needs Contents, Pull requests and Actions to read, and Issues to read and write."
	case http.StatusNotFound:
		return "GitHub finds no such repository with this token. Check its name, and that the token may see it."
	}
	return fmt.Sprintf("GitHub answered %d: %s", e.Status, e.Message)
}

func (c *Client) do(ctx context.Context, method, path string, body any) (*http.Response, error) {
	var in io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		in = bytes.NewReader(raw)
	}
	r, err := http.NewRequestWithContext(ctx, method, c.Base+path, in)
	if err != nil {
		return nil, err
	}
	r.Header.Set("Accept", "application/vnd.github+json")
	r.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	r.Header.Set("User-Agent", "OpenTodoFactory")
	if t := c.Token(); t != "" {
		r.Header.Set("Authorization", "Bearer "+t) // Go drops it when a redirect leads to another host
	}
	res, err := c.HTTP.Do(r)
	if err != nil {
		return nil, errors.New("GitHub cannot be reached")
	}
	if res.StatusCode >= 300 {
		defer func() { _ = res.Body.Close() }()
		var said struct {
			Message string `json:"message"`
		}
		_ = json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&said)
		return nil, &Error{res.StatusCode, said.Message}
	}
	return res, nil
}

func (c *Client) json(ctx context.Context, method, path string, body, into any) error {
	res, err := c.do(ctx, method, path, body)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	return json.NewDecoder(io.LimitReader(res.Body, 32<<20)).Decode(into)
}

// Check says whether the token can see a repository.
func (c *Client) Check(ctx context.Context, repo string) error {
	var got struct{}
	return c.json(ctx, http.MethodGet, "/repos/"+repo, nil, &got)
}

// CreateIssue makes an issue and returns its address.
func (c *Client) CreateIssue(ctx context.Context, repo, title, body string) (string, error) {
	var got struct {
		URL string `json:"html_url"`
	}
	err := c.json(ctx, http.MethodPost, "/repos/"+repo+"/issues", map[string]string{"title": title, "body": body}, &got)
	return got.URL, err
}

// Pull is a pull request.
type Pull struct {
	URL    string  `json:"html_url"`
	Title  string  `json:"title"`
	Body   string  `json:"body"`
	State  string  `json:"state"`
	Merged *string `json:"merged_at"`
	Number int     `json:"number"`
	User   struct {
		Login string `json:"login"`
		Type  string `json:"type"`
	} `json:"user"`
	Association string `json:"author_association"`
	Head        struct {
		Ref string `json:"ref"`
	} `json:"head"`
}

// Now is its state: open, merged or closed.
func (p Pull) Now() string {
	if p.Merged != nil {
		return "merged"
	}
	return p.State
}

// Pulls are the pull requests touched last, the newest first.
func (c *Client) Pulls(ctx context.Context, repo string) ([]Pull, error) {
	var all []Pull
	return all, c.json(ctx, http.MethodGet, "/repos/"+repo+"/pulls?state=all&sort=updated&direction=desc&per_page=50", nil, &all)
}

// outside says whether someone who may not write to the repository made it, and no program.
func (p Pull) outside() bool {
	return p.User.Login != "" && p.User.Type != "Bot" && !slices.Contains(insiders, p.Association)
}

var insiders = []string{"OWNER", "MEMBER", "COLLABORATOR"}

// PullFiles are the files a pull request adds or alters, as they are in it, that want says yes to.
func (c *Client) PullFiles(ctx context.Context, repo string, number int, want func(string) bool) (map[string]string, error) {
	var all []struct {
		Name   string `json:"filename"`
		Status string `json:"status"`
	}
	if err := c.json(ctx, http.MethodGet, fmt.Sprintf("/repos/%s/pulls/%d/files?per_page=100", repo, number), nil, &all); err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, f := range all {
		if f.Status == "removed" || !want(f.Name) || len(out) == maxPullFiles {
			continue
		}
		var got struct {
			Content []byte `json:"content"`
		}
		where := (&url.URL{Path: "/repos/" + repo + "/contents/" + f.Name}).EscapedPath()
		if err := c.json(ctx, http.MethodGet, fmt.Sprintf("%s?ref=refs/pull/%d/head", where, number), nil, &got); err != nil {
			return nil, err
		}
		out[f.Name] = string(got.Content)
	}
	return out, nil
}

const maxPullFiles = 40

// Issues are those touched last, open and closed; at first, every open one.
func (c *Client) Issues(ctx context.Context, repo string, first bool) ([]store.Issue, error) {
	out := []store.Issue{}
	query := "/issues?state=all&sort=updated&direction=desc&per_page=50"
	if first {
		query = "/issues?state=open&per_page=100"
	}
	for page := 1; page <= 10; page++ {
		var all []struct {
			URL   string `json:"html_url"`
			Title string `json:"title"`
			Body  string `json:"body"`
			State string `json:"state"`
			User  struct {
				Login string `json:"login"`
			} `json:"user"`
			Association string    `json:"author_association"`
			Pull        *struct{} `json:"pull_request"`
			Labels      []struct {
				Name string `json:"name"`
			} `json:"labels"`
		}
		if err := c.json(ctx, http.MethodGet, fmt.Sprintf("/repos/%s%s&page=%d", repo, query, page), nil, &all); err != nil {
			return nil, err
		}
		for _, i := range all {
			if i.Pull != nil {
				continue // GitHub lists them here too
			}
			one := store.Issue{URL: i.URL, Text: strings.TrimSpace(i.Title + "\n\n" + i.Body), By: i.User.Login, Closed: i.State != "open",
				Trusted: slices.Contains(insiders, i.Association)}
			for _, l := range i.Labels {
				one.Feedback = one.Feedback || strings.Contains(strings.ToLower(l.Name), "bug") || strings.Contains(strings.ToLower(l.Name), "feedback")
			}
			out = append(out, one)
		}
		if !first || len(all) < 100 {
			break
		}
	}
	return out, nil
}

// Replies are what people wrote under the issues since a time, the first first. What an app or a bot wrote is none: agents
// reply too, often in the name of a person.
func (c *Client) Replies(ctx context.Context, repo string, since time.Time) ([]store.Reply, error) {
	out := []store.Reply{}
	for page := 1; page <= 10; page++ {
		var all []struct {
			URL  string    `json:"html_url"`
			Body string    `json:"body"`
			At   time.Time `json:"created_at"`
			App  *struct{} `json:"performed_via_github_app"`
			User struct {
				Login string `json:"login"`
				Type  string `json:"type"`
			} `json:"user"`
		}
		if err := c.json(ctx, http.MethodGet, fmt.Sprintf("/repos/%s/issues/comments?sort=created&direction=asc&per_page=100&since=%s&page=%d", repo, since.UTC().Format(time.RFC3339), page), nil, &all); err != nil {
			return nil, err
		}
		for _, r := range all {
			if r.App != nil || r.User.Type == "Bot" || strings.Contains(r.Body, "Generated by [Claude") {
				continue
			}
			issue, _, _ := strings.Cut(r.URL, "#")
			out = append(out, store.Reply{Issue: issue, By: r.User.Login, At: r.At.Unix(), Text: r.Body, URL: r.URL})
		}
		if len(all) < 100 {
			break
		}
	}
	return out, nil
}

// Last is the last commit that touched a folder of the default branch.
func (c *Client) Last(ctx context.Context, repo, folder string) (string, error) {
	var all []struct {
		SHA string `json:"sha"`
	}
	err := c.json(ctx, http.MethodGet, "/repos/"+repo+"/commits?per_page=1&path="+url.QueryEscape(folder), nil, &all)
	if err != nil || len(all) == 0 {
		return "", err
	}
	return all[0].SHA, nil
}

// How much of a repository is taken in at most.
const (
	maxFile  = 2 << 20
	maxFiles = 100 << 20
)

// Files are the files of the default branch that want says yes to. The whole repository comes in one request and is
// read as it arrives; nothing else of it is kept.
func (c *Client) Files(ctx context.Context, repo string, want func(string) bool) (map[string]string, error) {
	res, err := c.do(ctx, http.MethodGet, "/repos/"+repo+"/tarball", nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	z, err := gzip.NewReader(res.Body)
	if err != nil {
		return nil, err
	}
	out, sum := map[string]string{}, int64(0)
	for t := tar.NewReader(z); ; {
		h, err := t.Next()
		if errors.Is(err, io.EOF) {
			return out, nil
		} else if err != nil {
			return nil, err
		}
		_, name, _ := strings.Cut(h.Name, "/") // the first folder is the repository and the commit
		if h.Typeflag != tar.TypeReg || h.Size > maxFile || !want(name) {
			continue
		}
		if sum += h.Size; sum > maxFiles {
			return nil, errors.New("the repository has more than 100 MB of specs and pages")
		}
		raw, err := io.ReadAll(io.LimitReader(t, maxFile))
		if err != nil {
			return nil, err
		}
		out[name] = string(raw)
	}
}
