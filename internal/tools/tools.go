// Package tools is what an agent can do: the same tools answer the MCP server, the otf command and the server's own
// model. Every answer is Markdown.
package tools

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/dossier"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// maxAnswer is what a client takes in one answer without cutting it (Claude Code: 25,000 tokens).
const maxAnswer = 80_000

// Schema is a JSON schema.
type Schema = map[string]any

// Tool is one of them.
type Tool struct {
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description"`
	InputSchema Schema `json:"inputSchema"`
	Annotations Schema `json:"annotations"`
	// Write says that it needs the right to edit.
	Write bool `json:"-"`
	run   func(context.Context, *call, []byte) (string, error)
}

// Forge makes issues and reads repositories; it is nil while GitHub is not connected.
type Forge interface {
	// CreateIssue returns the address of a new issue.
	CreateIssue(ctx context.Context, repo, title, body string) (string, error)
	// Sync takes in what the project's repository says now.
	Sync(ctx context.Context, who store.Actor, p *store.Project) (store.Imported, error)
	// Look says whether GitHub waits for a step now, and closes it when that is over.
	Look(ctx context.Context, p *store.Project, d store.Decision) (waits bool, err error)
	// Ready says whether there is a token.
	Ready() bool
}

// Set has the tools.
type Set struct {
	Store *store.Store
	Forge Forge
	// Address is where people open the app, for links; "" without one.
	Address string
	// Upload makes an address that takes one picture, once, within minutes.
	Upload func(who store.Actor, p *store.Project, i store.Image) (string, error)
	// Show makes an address that shows one picture, once, within minutes; with marks, what that message points at is drawn in.
	Show func(who store.Actor, p *store.Project, id, marks int64) (string, error)
}

// Caller is who calls.
type Caller struct {
	store.Actor
	ReadOnly bool
	// Pictures says that the caller can take pictures with an answer.
	Pictures bool
}

type call struct {
	*Set
	Caller
	project *store.Project
	shots   []shot
	missed  []string // what was asked for and is not in the answer, in a sentence each
}

// ErrUnknown says that there is no such tool.
var ErrUnknown = errors.New("unknown tool")

// Refusal is an answer that says why not, for the agent to read.
type Refusal string

func (r Refusal) Error() string { return string(r) }

func refuse(format string, a ...any) error { return Refusal(fmt.Sprintf(format, a...)) }

// Call runs a tool, and answers with its text and the pictures it speaks of. An error of the kind Refusal is for the
// caller; any other is the server's own.
func (s *Set) Call(ctx context.Context, who Caller, name string, args json.RawMessage) (string, []Picture, error) {
	i := slices.IndexFunc(All, func(t Tool) bool { return t.Name == name })
	if i < 0 {
		return "", nil, ErrUnknown
	}
	t := All[i]
	if len(args) == 0 || string(args) == "null" {
		args = []byte("{}")
	}
	if t.Write && who.ReadOnly {
		return "", nil, refuse("This connection may only read. The person can connect it again and let it write.")
	}
	c := &call{Set: s, Caller: who}
	if props, _ := t.InputSchema["properties"].(Schema); props["project"] != nil {
		var in struct {
			Project string `json:"project"`
		}
		_ = json.Unmarshal(args, &in) // the tool reads it again, strictly
		if err := c.open(ctx, in.Project); err != nil {
			return "", nil, err
		}
		if t.Write && c.project.Role == store.Viewer {
			return "", nil, refuse("%s may only read this project.", who.Name)
		}
	}
	out, err := t.run(ctx, c, args)
	var bad store.Problems
	switch {
	case errors.As(err, &bad):
		return "", nil, Refusal(bad.Error())
	case errors.Is(err, store.ErrNotFound):
		return "", nil, refuse("There is no such thing in this project. project_map lists the features and changes; search finds the rest.")
	case errors.Is(err, store.ErrTaken):
		return "", nil, refuse("That name is in use.")
	case err != nil:
		return "", nil, err
	}
	if len(out) > maxAnswer {
		at := strings.LastIndexByte(out[:maxAnswer], '\n')
		out = out[:max(at, 0)] + "\n\n(The rest is cut: the answer is too long. Ask for less at once, or read with view “outline” first and then one requirement as “feature#Requirement name”.)"
	}
	all, note, err := c.pictures(ctx)
	if err != nil {
		return "", nil, err
	}
	return out + c.apart() + note, all, nil
}

// open finds the project; a person with one project need not name it.
func (c *call) open(ctx context.Context, name string) error {
	if name != "" {
		p, err := c.Store.Project(ctx, c.UserID, name)
		if err == nil {
			c.project = p
			return nil
		} else if !errors.Is(err, store.ErrNotFound) {
			return err
		}
	}
	all, err := c.Store.Projects(ctx, c.UserID)
	if err != nil {
		return err
	}
	if name == "" && len(all) == 1 {
		c.project = &all[0]
		return nil
	}
	var names []string
	for _, p := range all {
		names = append(names, p.Slug)
	}
	if len(names) == 0 {
		return refuse("There is no project yet. A person makes the first one in the app.")
	}
	return refuse("Name the project: %s.", strings.Join(names, ", "))
}

func decode(raw []byte, into any) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(into); err != nil {
		return refuse("The arguments do not fit the tool: %s.", strings.TrimPrefix(err.Error(), "json: "))
	}
	return nil
}

// tool ties a typed function to its description.
func tool[A any](name, title, description string, write bool, required []string, props Schema, run func(context.Context, *call, A) (string, error)) Tool {
	if required == nil {
		required = []string{}
	}
	return Tool{Name: name, Title: title, Description: description, Write: write,
		InputSchema: Schema{"type": "object", "properties": props, "required": required, "additionalProperties": false},
		Annotations: Schema{"title": title, "readOnlyHint": !write, "destructiveHint": false, "openWorldHint": false},
		run: func(ctx context.Context, c *call, raw []byte) (string, error) {
			var in A
			if err := decode(raw, &in); err != nil {
				return "", err
			}
			return run(ctx, c, in)
		}}
}

func str(d string) Schema { return Schema{"type": "string", "description": d} }
func oneOf(d string, all ...string) Schema {
	return Schema{"type": "string", "enum": all, "description": d}
}
func array(of Schema, d string) Schema {
	return Schema{"type": "array", "items": of, "description": d}
}
func object(required []string, props Schema) Schema {
	if required == nil {
		required = []string{}
	}
	return Schema{"type": "object", "properties": props, "required": required, "additionalProperties": false}
}

var (
	project = str("The project's slug or key, from list_projects. Not needed when there is only one.")
	text    = Schema{"type": "string"}
	as      = str("Who works, as people will see it: “Claude, thread Reminders”. Use the same name every time.")
	stages  = []string{store.Backlog, store.Next, store.Building, store.Review, store.Release, store.Shipped, store.Dropped}
	links   = array(object([]string{"url"}, Schema{"url": text, "title": text, "kind": oneOf("Known by itself for GitHub.", "issue", "pr", "commit", "branch", "url"), "state": str("open, merged or closed.")}), "Where the work is: pull request, commit, issue.")
	reports = array(object([]string{"feature", "requirement"}, Schema{
		"feature": str("Its slug."), "requirement": str("The requirement's exact name."), "scenario": str("The scenario's exact name. Without it the test covers the whole requirement."),
		"title": text, "kind": str("unit, integration, end to end, manual…"), "ref": str("Where the test is: “path::name”."),
		"state": oneOf("Default planned.", "planned", "written", "passing", "failing")}), "Tests that check requirements.")
)

// at is the address of something in the project, for the agent to give to a person.
func (c *call) at(ref string) string {
	page := "changes/" + ref
	if _, err := store.ParseRef(c.project, ref); err != nil {
		page = "features/" + ref
	}
	return c.Address + "/" + c.project.Slug + "/" + page
}

// link is the address of the project, for the end of an answer.
func (c *call) link(name string) string {
	return "\n" + name + ": " + c.Address + "/" + c.project.Slug + "\n"
}

func (c *call) whole(ctx context.Context) (w dossier.Whole, err error) {
	w.Project = c.project
	if w.Counts, err = c.Store.Counts(ctx, c.project.ID); err != nil {
		return w, err
	}
	if w.Features, err = c.Store.Features(ctx, c.project.ID); err != nil {
		return w, err
	}
	if w.Changes, err = c.Store.Changes(ctx, c.project, "", 0); err != nil {
		return w, err
	}
	docs, err := c.Store.Docs(ctx, c.project.ID, false)
	w.Docs = len(docs)
	return w, err
}
