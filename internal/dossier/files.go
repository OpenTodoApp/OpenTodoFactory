package dossier

import (
	"context"
	"fmt"
	"strings"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/spec"
	"github.com/OpenTodoApp/OpenTodo-Factory/internal/store"
)

// Kinds of export.
const (
	Everything = "all"      // for agents to read: the map, each feature, the pipeline, the pages
	OpenSpec   = "openspec" // the openspec/ folder
	Docs       = "docs"     // documentation of the product, for people
)

// Files are a project as files, by path.
func Files(ctx context.Context, s *store.Store, p *store.Project, kind string) (map[string]string, error) {
	out := map[string]string{}
	list, err := s.Features(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	changes, err := s.Changes(ctx, p, "", 0)
	if err != nil {
		return nil, err
	}
	docs, err := s.Docs(ctx, p.ID, true)
	if err != nil {
		return nil, err
	}
	features := make([]*store.FullFeature, 0, len(list))
	for _, f := range list {
		full, err := s.Feature(ctx, p.ID, f.Slug)
		if err != nil {
			return nil, err
		}
		features = append(features, full)
	}
	if kind == OpenSpec || kind == Everything {
		if err := openSpec(ctx, s, p, features, changes, out); err != nil {
			return nil, err
		}
	}
	if kind == Docs || kind == Everything {
		manual(p, features, docs, out)
	}
	if kind != Everything {
		return out, nil
	}
	counts, err := s.Counts(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	out["index.md"] = Map(Whole{p, counts, list, changes, len(docs)})
	out["pipeline.md"] = Pipeline(p, changes)
	findings, err := s.Findings(ctx, p.ID, "open")
	if err != nil {
		return nil, err
	}
	out["findings.md"] = Findings(findings)
	inputs, err := s.Inputs(ctx, p.ID, store.InputFilter{State: "new"})
	if err != nil {
		return nil, err
	}
	inbox := "# Inputs that wait\n"
	for _, i := range inputs {
		inbox += "\n" + Input(i)
	}
	out["inbox.md"] = inbox
	for _, f := range features {
		out["features/"+f.Slug+".md"] = Feature(f, false)
	}
	for _, c := range changes {
		full, err := s.Change(ctx, p, c.Ref)
		if err != nil {
			return nil, err
		}
		out["changes/"+c.Ref+"-"+c.Slug+".md"] = Change(full)
	}
	out["AGENTS.md"] = fmt.Sprintf(`# %s, from OpenTodo Factory

A copy to read, made by Factory. Do not edit it: changes go through Factory (MCP or the otf command), and "otf pull" makes this copy again.

- index.md: every feature in a line, and the pipeline. Start here.
- features/<slug>.md: one feature with its built requirements, tests and what is coming.
- changes/<ref>-<slug>.md: one open change, with everything needed to build it.
- pipeline.md, inbox.md, findings.md: what is next, what people said, what is wrong or missing.
- docs/: the documentation. openspec/: the same requirements in the OpenSpec format.
`, p.Name)
	return out, nil
}

func openSpec(ctx context.Context, s *store.Store, p *store.Project, features []*store.FullFeature, changes []store.Change, out map[string]string) error {
	out["openspec/config.yaml"] = "schema: spec-driven\n"
	for _, f := range features {
		if len(f.Requirements) == 0 {
			continue // OpenSpec has a capability once something of it is built
		}
		all := make([]spec.Requirement, len(f.Requirements))
		for i, r := range f.Requirements {
			all[i] = spec.Requirement{Name: r.Name, Text: r.Text}
		}
		out["openspec/specs/"+f.Slug+"/spec.md"] = spec.WriteSpec(f.Slug, spec.Spec{Purpose: f.Purpose, Requirements: all})
	}
	for _, c := range changes {
		full, err := s.Change(ctx, p, c.Ref)
		if err != nil {
			return err
		}
		for name, body := range ChangeFiles(full, features) {
			out["openspec/changes/"+c.Slug+"/"+name] = body
		}
	}
	return nil
}

// ChangeFiles are a change as OpenSpec keeps it.
func ChangeFiles(c *store.FullChange, features []*store.FullFeature) map[string]string {
	out := map[string]string{}
	deltas := map[string][]spec.Delta{}
	var order []string
	for _, d := range c.Requirements {
		if deltas[d.Feature] == nil {
			order = append(order, d.Feature)
		}
		deltas[d.Feature] = append(deltas[d.Feature], d.Delta)
	}
	why, what, _ := strings.Cut(c.Why, "### What changes\n")
	if what = strings.TrimSpace(what); what == "" {
		for _, d := range c.Requirements {
			what += fmt.Sprintf("- %s: %s “%s”\n", d.Feature, d.Op, d.Name)
		}
	}
	var fresh, old string
	for _, slug := range order {
		purpose, built := "", false
		for _, f := range features {
			if f.Slug == slug {
				purpose, built = cut(f.Purpose, 300), f.Built > 0
			}
		}
		if line := fmt.Sprintf("- `%s`: %s\n", slug, purpose); built {
			old += line
		} else {
			fresh += line
		}
	}
	if fresh == "" {
		fresh = "None.\n"
	}
	if old == "" {
		old = "None.\n"
	}
	out["proposal.md"] = fmt.Sprintf("# Proposal: %s\n\n## Why\n\n%s\n\n## What Changes\n\n%s\n\n## Capabilities\n\n### New Capabilities\n\n%s\n### Modified Capabilities\n\n%s",
		c.Title, orElse(strings.TrimSpace(why), c.Title), strings.TrimSpace(what), fresh, old)
	out["tasks.md"] = orElse(c.TaskList, "## 1. Build\n\n- [ ] 1.1 Build and test the requirements") + "\n"
	if c.Design != "" {
		out["design.md"] = c.Design + "\n"
	}
	for slug, all := range deltas {
		out["specs/"+slug+"/spec.md"] = spec.WriteDelta(all)
	}
	return out
}

func orElse(s, other string) string {
	if s == "" {
		return other
	}
	return s
}

// manual is the documentation of the product for people: its pages, and a page of how each feature works.
func manual(p *store.Project, features []*store.FullFeature, docs []store.Doc, out map[string]string) {
	var index page
	index.line("# %s\n\n%s", p.Name, p.Purpose)
	section := "\x00"
	for _, d := range docs {
		if d.Section != section {
			section = d.Section
			index.line("\n## %s\n", orElse(section, "Pages"))
		}
		index.line("- [%s](%s.md)", d.Title, d.Slug)
		out["docs/"+d.Slug+".md"] = fmt.Sprintf("---\ntitle: %s\nsection: %s\nspecs: [%s]\n---\n# %s\n\n%s\n", d.Title, d.Section, strings.Join(d.Features, ", "), d.Title, d.Body)
	}
	first := true
	for _, f := range features {
		if f.Built == 0 {
			continue
		}
		if first {
			index.line("\n## Features\n")
			first = false
		}
		index.line("- [%s](features/%s.md): %s", f.Title, f.Slug, cut(f.Purpose, 200))
		out["docs/features/"+f.Slug+".md"] = FeatureDoc(f)
	}
	out["docs/README.md"] = index.String()
}

// FeatureDoc is a feature explained to people: what it is for, how it works, and what it promises.
func FeatureDoc(f *store.FullFeature) string {
	var b page
	b.line("# %s\n", f.Title)
	if f.Purpose != "" {
		b.line("%s\n", f.Purpose)
	}
	if f.Doc != "" {
		b.line("%s\n", f.Doc)
	}
	if len(f.Requirements) > 0 {
		b.line("## What it does\n")
	}
	for _, r := range f.Requirements {
		b.line("### %s\n\n%s\n", r.Name, spec.Lead(r.Text))
		if len(r.Scenarios) > 0 {
			for _, s := range r.Scenarios {
				b.line("- %s", s.Name)
			}
			b.line("")
		}
	}
	return b.String()
}
