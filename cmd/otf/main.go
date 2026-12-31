// Command otf is OpenTodo Factory in a terminal, for people and agents. Answers are Markdown.
package main

import (
	"github.com/OpenTodoApp/OpenTodoFactory/skills"

	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

var version = "dev"

const usage = `otf: OpenTodo Factory in a terminal

  otf login https://factory.example.com    keep a token, read from the standard input or OTF_TOKEN
  otf projects                             the projects you can work in
  otf map                                  every feature in a line, and the pipeline
  otf read REF...                          features, changes (OT-12), pages (docs/slug), "feature#Requirement"; -outline for names only
  otf search WORDS...                      find features, requirements, changes and pages

  otf trace REF                            its whole way: who asked, what was made of it, what was built, how it is tested

  otf add TEXT                             keep an idea; -feature SLUG makes it feedback. "-" reads the standard input
  otf inbox                                ideas and feedback nobody turned into work yet
  otf discuss REF TEXT                     think along about an input before it becomes work; "-" reads the standard input
  otf propose FILE                         write features, changes and findings from JSON; "-" reads the standard input
  otf ask FILE                             put a choice before people, from JSON; "-" reads the standard input
  otf step FILE                            ask a person to do something elsewhere, from JSON (request_step)
  otf decisions [REF...]                   what people chose, and what waits for an answer
  otf image REF FILE                       add a picture; -kind before, after or variant, -label TEXT
  otf findings                             duplicates, contradictions, gaps, opportunities

  otf ready                                what can be built now, and what waits for what
  otf pipeline [STAGE]                     what is next, and who is on what
  otf plan REF... [-stage S] [-before REF] [-priority P]
  otf status [REF...]                      where work stands, in a few lines: stage, tasks, links, decisions
  otf brief REF...                         everything needed to build these
  otf start REF...                         say that you begin, and get the brief
  otf report REF [-note TEXT] [-tick 1.1,1.2] [-link URL] [-stage review] [-try TEXT]
  otf report REF -waiting branch|pull|person|other -note WHY -at PLACE [-for URL]   built, and cannot go on yet
  otf branch closed WHY | open              say that nothing goes to the main branch now, or that it is open again
  otf ship REF -link URL                   it is merged: its requirements are built
  otf issues REF...                        make GitHub issues of changes

  otf import [DIR]                         take in DIR/openspec and DIR/docs
  otf sync                                 have the server read the GitHub repository again
  otf pull [DIR]                           the whole project as Markdown files (default .factory)
  otf export openspec|docs|all [DIR]       write the project as files

  otf tools                                every tool and its arguments
  otf call TOOL [JSON]                     run any tool
  otf skill                                how to work with all this, for an agent to read
  otf mcp                                  an MCP server on the standard input and output, for clients without HTTP

Before the arguments: -project SLUG, or OTF_PROJECT, or a line "project: slug" in a .otf file here or above.
OTF_SERVER and OTF_TOKEN replace what login keeps.
`

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "otf:", err)
		stop()
		os.Exit(1)
	}
}

type client struct {
	Server string `json:"server"`
	Token  string `json:"token"`

	project string
	http    *http.Client
	out     io.Writer
}

func configFile() (string, error) {
	dir, err := os.UserConfigDir()
	return filepath.Join(dir, "otf", "config.json"), err
}

func open() (*client, error) {
	c := &client{http: &http.Client{Timeout: 10 * time.Minute}}
	if name, err := configFile(); err == nil {
		if raw, err := os.ReadFile(name); err == nil { // #nosec G304 -- the person's own file
			_ = json.Unmarshal(raw, c)
		}
	}
	if v := os.Getenv("OTF_SERVER"); v != "" {
		c.Server = v
	}
	if v := os.Getenv("OTF_TOKEN"); v != "" {
		c.Token = v
	}
	c.Server = strings.TrimSuffix(c.Server, "/")
	c.project = os.Getenv("OTF_PROJECT")
	dir, err := os.Getwd()
	for err == nil && c.project == "" {
		raw, err := os.ReadFile(filepath.Join(dir, ".otf")) // #nosec G304
		if err == nil {
			for _, line := range strings.Split(string(raw), "\n") {
				if v, ok := strings.CutPrefix(line, "project:"); ok {
					c.project = strings.TrimSpace(v)
				}
			}
		}
		up := filepath.Dir(dir)
		if up == dir {
			break
		}
		dir = up
	}
	return c, nil
}

type list []string

func (l *list) String() string     { return strings.Join(*l, ",") }
func (l *list) Set(v string) error { *l = append(*l, v); return nil }

type args = map[string]any

func run(ctx context.Context, argv []string, in io.Reader, out io.Writer) error {
	if len(argv) == 0 || argv[0] == "help" || argv[0] == "-h" || argv[0] == "--help" {
		_, err := io.WriteString(out, usage)
		return err
	}
	command := argv[0]
	if command == "version" {
		_, err := fmt.Fprintln(out, version)
		return err
	}
	c, err := open()
	if err != nil {
		return err
	}
	c.out = out
	f := flag.NewFlagSet("otf "+command, flag.ContinueOnError)
	f.StringVar(&c.project, "project", c.project, "the project's slug")
	var links list
	f.Var(&links, "link", "address of a pull request, commit or issue (more than once)")
	outline := f.Bool("outline", false, "names of requirements only")
	feature := f.String("feature", "", "slug of the feature the feedback is about")
	stage := f.String("stage", "", "backlog, next, building, review, release, shipped or dropped")
	before := f.String("before", "", "a change, start or end")
	priority := f.String("priority", "", "none, low, medium, high or urgent")
	note := f.String("note", "", "what is done or in the way")
	try := f.String("try", "", "what a person still has to try once it is out")
	kind := f.String("kind", "", "of a picture: before, after or variant")
	label := f.String("label", "", "what a picture shows")
	tick := f.String("tick", "", "numbers of the tasks done, with commas")
	waiting := f.String("waiting", "", "built, and it cannot go on because of: branch (it is closed), pull (another pull request), person or other")
	place := f.String("at", "", "where the work is while it waits: a branch, a commit, or words")
	awaited := f.String("for", "", "address of the pull request it waits for")
	as := f.String("as", or(os.Getenv("OTF_AS"), "otf"), "who works, as people see it")
	takeOver := f.Bool("take-over", false, "take work over from someone else")
	// Flags may come after the words, as people write them.
	var words []string
	for rest := argv[1:]; len(rest) > 0; {
		if err := f.Parse(rest); err != nil {
			return err
		}
		if rest = f.Args(); len(rest) > 0 {
			words, rest = append(words, rest[0]), rest[1:]
		}
	}
	first := strings.Join(words[:min(1, len(words))], "")
	need := func(n int) error {
		if len(words) < n {
			return fmt.Errorf("%s needs more: see otf help", command)
		}
		return nil
	}
	if command == "login" {
		return c.login(first, in)
	}
	if command == "skill" {
		_, err := io.WriteString(c.out, skills.Factory)
		return err
	}
	if c.Server == "" || c.Token == "" {
		return errors.New("sign in first: otf login https://your-factory (make a token in the app, under Settings › Agents)")
	}
	switch command {
	case "projects":
		return c.call(ctx, "list_projects", args{})
	case "map":
		return c.call(ctx, "project_map", args{})
	case "read":
		a := args{"refs": words}
		if *outline {
			a["view"] = "outline"
		}
		return errors.Join(need(1), c.call(ctx, "read", a))
	case "search":
		return c.call(ctx, "search", args{"query": strings.Join(words, " ")})
	case "add", "discuss":
		if command == "discuss" {
			if err := need(2); err != nil {
				return err
			}
			words = words[1:]
		}
		body := strings.Join(words, " ")
		if body == "-" {
			raw, err := io.ReadAll(in)
			if err != nil {
				return err
			}
			body = string(raw)
		}
		if command == "discuss" {
			return c.call(ctx, "discuss", args{"ref": first, "text": body})
		}
		a := args{"text": body}
		if *feature != "" {
			a["feature"], a["kind"] = *feature, "feedback"
		}
		return c.call(ctx, "add_input", a)
	case "inbox":
		return c.call(ctx, "inbox", args{})
	case "trace":
		return errors.Join(need(1), c.call(ctx, "trace", args{"ref": first}))
	case "ready":
		return c.call(ctx, "ready", args{})
	case "findings":
		return c.call(ctx, "findings", args{})
	case "status", "decisions":
		return c.call(ctx, command, args{"refs": append([]string{}, words...)})
	case "image":
		if err := need(2); err != nil {
			return err
		}
		return c.image(ctx, first, words[1], *kind, *label)
	case "propose", "ask", "step":
		if err := need(1); err != nil {
			return err
		}
		raw, err := readFile(first, in)
		if err != nil {
			return err
		}
		var a args
		if err := json.Unmarshal(raw, &a); err != nil {
			return err
		}
		if command == "step" {
			command = "request_step"
		}
		return c.call(ctx, command, a)
	case "pipeline":
		a := args{}
		if first != "" {
			a["stage"] = first
		}
		return c.call(ctx, "pipeline", a)
	case "plan":
		a := args{"refs": words}
		for name, v := range map[string]string{"stage": *stage, "before": *before, "priority": *priority} {
			if v != "" {
				a[name] = v
			}
		}
		return c.call(ctx, "set_pipeline", a)
	case "brief":
		return c.call(ctx, "brief", args{"refs": words})
	case "start":
		return c.call(ctx, "start_work", args{"refs": words, "as": *as, "takeOver": *takeOver})
	case "branch":
		return errors.Join(need(1), c.call(ctx, "main_branch", args{"state": first, "why": strings.Join(words[min(1, len(words)):], " "), "as": *as}))
	case "report", "ship":
		if err := need(1); err != nil {
			return err
		}
		a := args{"ref": first, "as": *as, "note": *note}
		if command == "ship" {
			*stage = "shipped"
		}
		if *stage != "" {
			a["stage"] = *stage
		}
		if *tick != "" {
			a["ticked"] = strings.Split(*tick, ",")
		}
		if *waiting != "" {
			a["waiting"] = args{"why": *waiting, "note": *note, "at": *place, "pull": *awaited}
		}
		if *try != "" {
			a["try"] = *try
		}
		var all []args
		for _, l := range links {
			all = append(all, args{"url": l})
		}
		if all != nil {
			a["links"] = all
		}
		return c.call(ctx, "report_work", a)
	case "issues":
		return c.call(ctx, "create_issues", args{"refs": words})
	case "sync":
		return c.call(ctx, "sync_repository", args{})
	case "import":
		return c.importFrom(ctx, or(first, "."))
	case "pull":
		return c.export(ctx, "all", or(first, ".factory"))
	case "export":
		if err := need(1); err != nil {
			return err
		}
		to := "."
		if len(words) > 1 {
			to = words[1]
		}
		return c.export(ctx, first, to)
	case "tools":
		return c.tools(ctx)
	case "call":
		if err := need(1); err != nil {
			return err
		}
		a := args{}
		if len(words) > 1 {
			raw := []byte(words[1])
			if words[1] == "-" {
				if raw, err = io.ReadAll(in); err != nil {
					return err
				}
			}
			if err := json.Unmarshal(raw, &a); err != nil {
				return err
			}
		}
		return c.call(ctx, first, a)
	case "mcp":
		return c.proxy(ctx, in)
	}
	return fmt.Errorf("there is no command %s: see otf help", command)
}

func or(a, b string) string {
	if a == "" {
		return b
	}
	return a
}

func readFile(name string, in io.Reader) ([]byte, error) {
	if name == "-" {
		return io.ReadAll(in)
	}
	return os.ReadFile(name) // #nosec G304 -- the file the person named
}

func (c *client) login(server string, in io.Reader) error {
	u, err := url.Parse(strings.TrimSuffix(server, "/"))
	if err != nil || u.Host == "" {
		return errors.New("name the server: otf login https://factory.example.com")
	}
	c.Server = u.String()
	if c.Token = os.Getenv("OTF_TOKEN"); c.Token == "" {
		fmt.Fprintln(os.Stderr, "Paste a token, made in the app under Settings › Agents:")
		line, err := bufio.NewReader(in).ReadString('\n')
		if err != nil && line == "" {
			return err
		}
		c.Token = strings.TrimSpace(line)
	}
	if err := c.call(context.Background(), "list_projects", args{}); err != nil {
		return err
	}
	name, err := configFile()
	if err != nil {
		return err
	}
	raw, err := json.Marshal(c)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		return err
	}
	return os.WriteFile(name, raw, 0o600)
}

func (c *client) do(ctx context.Context, method, path string, body io.Reader) ([]byte, error) {
	r, err := http.NewRequestWithContext(ctx, method, c.Server+path, body)
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", "Bearer "+c.Token)
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Accept", "application/json, text/event-stream")
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		var e struct {
			Error struct{ Message string }
		}
		if json.Unmarshal(raw, &e) == nil && e.Error.Message != "" {
			return nil, errors.New(e.Error.Message)
		}
		return nil, errors.New(res.Status)
	}
	return raw, nil
}

func (c *client) rpc(ctx context.Context, method string, params, into any) error {
	raw, err := json.Marshal(args{"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
	if err != nil {
		return err
	}
	raw, err = c.do(ctx, http.MethodPost, "/mcp", bytes.NewReader(raw))
	if err != nil {
		return err
	}
	var got struct {
		Result json.RawMessage
		Error  *struct{ Message string }
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		return errors.New("this is not a Factory server")
	}
	if got.Error != nil {
		return errors.New(got.Error.Message)
	}
	return json.Unmarshal(got.Result, into)
}

func (c *client) call(ctx context.Context, tool string, a args) error {
	if _, has := a["project"]; !has && c.project != "" && tool != "list_projects" {
		a["project"] = c.project
	}
	var got struct {
		Content []struct{ Type, Text string }
		IsError bool
	}
	if err := c.rpc(ctx, "tools/call", args{"name": tool, "arguments": a}, &got); err != nil {
		return err
	}
	var text, last string
	for n, part := range got.Content {
		if n == 0 {
			text = part.Text
		} else if part.Type == "image" && tool != "see_image" { // a terminal shows none; the text before it is its name
			text += "\n\nNot shown here, get it with see_image: " + strings.TrimSuffix(last, ":")
		}
		last = part.Text
	}
	if got.IsError {
		return errors.New(text)
	}
	_, err := fmt.Fprintln(c.out, strings.TrimRight(text, "\n"))
	return err
}

func (c *client) tools(ctx context.Context) error {
	var got struct {
		Tools []struct {
			Name, Description string
			InputSchema       struct {
				Properties map[string]json.RawMessage
				Required   []string
			}
		}
	}
	if err := c.rpc(ctx, "tools/list", args{}, &got); err != nil {
		return err
	}
	for _, t := range got.Tools {
		var names []string
		for name := range t.InputSchema.Properties {
			names = append(names, name)
		}
		sort.Strings(names)
		if _, err := fmt.Fprintf(c.out, "%s(%s)\n  %s\n\n", t.Name, strings.Join(names, ", "), t.Description); err != nil {
			return err
		}
	}
	return nil
}

func (c *client) path(rest string) (string, error) {
	if c.project == "" {
		return "", errors.New("name the project with -project, OTF_PROJECT or a .otf file")
	}
	return "/api/v1/projects/" + url.PathEscape(c.project) + rest, nil
}

// image sends a picture; the server tells what it is from its bytes.
func (c *client) image(ctx context.Context, ref, file, kind, label string) error {
	at, err := c.path("/images")
	if err != nil {
		return err
	}
	raw, err := os.ReadFile(file) // #nosec G304 -- the file the person named
	if err != nil {
		return err
	}
	raw, err = c.do(ctx, http.MethodPost, at+"?"+url.Values{"ref": {ref}, "kind": {kind}, "label": {label}}.Encode(), bytes.NewReader(raw))
	if err != nil {
		return err
	}
	_, err = fmt.Fprintln(c.out, string(bytes.TrimSpace(raw)))
	return err
}

func (c *client) importFrom(ctx context.Context, dir string) error {
	at, err := c.path("/import")
	if err != nil {
		return err
	}
	files := map[string]string{}
	add := func(root, prefix string) error {
		return filepath.WalkDir(root, func(name string, d fs.DirEntry, err error) error {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			if err != nil || d.IsDir() {
				return err
			}
			rel, err := filepath.Rel(root, name)
			if err != nil {
				return err
			}
			if rel = prefix + filepath.ToSlash(rel); store.ImportName(rel) == "" {
				return nil
			}
			raw, err := os.ReadFile(name) // #nosec G304,G122 -- below the folder the person named
			files[rel] = string(raw)
			return err
		})
	}
	if filepath.Base(dir) == "openspec" {
		err = add(dir, "openspec/")
	} else {
		err = errors.Join(add(filepath.Join(dir, "openspec"), "openspec/"), add(filepath.Join(dir, "docs"), "docs/"))
	}
	if err != nil {
		return err
	}
	raw, err := json.Marshal(args{"files": files})
	if err != nil {
		return err
	}
	raw, err = c.do(ctx, http.MethodPost, at, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	var got store.Imported
	if err := json.Unmarshal(raw, &got); err != nil {
		return err
	}
	_, err = fmt.Fprintln(c.out, got.String())
	return err
}

func (c *client) export(ctx context.Context, kind, dir string) error {
	at, err := c.path("/export?kind=" + url.QueryEscape(kind))
	if err != nil {
		return err
	}
	raw, err := c.do(ctx, http.MethodGet, at, nil)
	if err != nil {
		return err
	}
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return err
	}
	root, err := os.OpenRoot(dir) // no name in the archive can lead outside it
	if err != nil {
		return err
	}
	defer func() { _ = root.Close() }()
	if kind == "all" { // a copy to read: what is gone there goes here, in the folders that are only ours
		for _, old := range []string{"features", "changes", "docs", "openspec"} {
			if _, err := root.Stat("AGENTS.md"); err == nil {
				if err := root.RemoveAll(old); err != nil {
					return err
				}
			}
		}
	}
	for _, f := range z.File {
		if err := root.MkdirAll(filepath.Dir(filepath.FromSlash(f.Name)), 0o750); err != nil {
			return err
		}
		r, err := f.Open()
		if err != nil {
			return err
		}
		body, err := io.ReadAll(r)
		_ = r.Close()
		if err != nil {
			return err
		}
		if err := root.WriteFile(filepath.FromSlash(f.Name), body, 0o600); err != nil {
			return err
		}
	}
	_, err = fmt.Fprintf(c.out, "%d files in %s\n", len(z.File), dir)
	return err
}

// proxy passes MCP messages, one a line, to the server and back.
func (c *client) proxy(ctx context.Context, in io.Reader) error {
	lines := bufio.NewReader(in)
	for {
		line, err := lines.ReadBytes('\n')
		if line = bytes.TrimSpace(line); len(line) > 0 {
			raw, err := c.do(ctx, http.MethodPost, "/mcp", bytes.NewReader(line))
			if err != nil {
				var m struct{ ID json.RawMessage }
				if _ = json.Unmarshal(line, &m); m.ID == nil {
					continue
				}
				if raw, err = json.Marshal(args{"jsonrpc": "2.0", "id": m.ID, "error": args{"code": -32000, "message": err.Error()}}); err != nil {
					return err
				}
			}
			if raw = bytes.TrimSpace(raw); len(raw) > 0 {
				if _, err := c.out.Write(append(raw, '\n')); err != nil {
					return err
				}
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		} else if err != nil {
			return err
		}
	}
}
