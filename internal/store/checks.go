package store

import (
	"context"
	"fmt"
	"math"
	"slices"
	"strings"
	"unicode"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/spec"
)

// checker is who the server's own findings are by.
var checker = Actor{Name: "Factory", Kind: System}

// rule is a requirement, built or to come, as the checks compare them.
type rule struct{ feature, name, text, change, op string }

// Check looks for what a program can see without understanding it: contradictory changes, requirements that say much the
// same, parts that are missing. What it found before and is no more is resolved; what a person dismissed stays so.
func (s *Store) Check(ctx context.Context, p *Project) (opened, resolved int, err error) {
	scan := func(r scanner) (q rule, err error) {
		err = r.Scan(&q.feature, &q.name, &q.text, &q.change, &q.op)
		return
	}
	built, err := list(ctx, s.rd, scan, "SELECT f.slug, r.name, r.text, '', '' FROM requirements r JOIN features f ON f.id = r.feature_id WHERE f.project_id = ? ORDER BY f.slug, r.pos", p.ID)
	if err != nil {
		return 0, 0, err
	}
	coming, err := list(ctx, s.rd, scan, `SELECT f.slug, d.name, d.text, ? || '-' || c.num, d.op FROM deltas d JOIN changes c ON c.id = d.change_id JOIN features f ON f.id = d.feature_id
	  WHERE f.project_id = ? AND c.stage IN `+open+` ORDER BY f.slug, c.rank, d.pos`, p.Key, p.ID)
	if err != nil {
		return 0, 0, err
	}
	features, err := s.Features(ctx, p.ID)
	if err != nil {
		return 0, 0, err
	}
	now := map[string]Finding{}
	for _, f := range features {
		if f.Purpose == "" {
			now["purpose:"+f.Slug] = Finding{Kind: "gap", Severity: "low", Title: f.Title + " has no purpose", Refs: []string{f.Slug},
				Detail: "Nobody can tell what this feature is for. Write one or two sentences."}
		}
	}
	ruleChecks(built, coming, now)
	likeness(built, coming, now)

	have, err := list(ctx, s.rd, func(r scanner) (h [2]string, err error) { err = r.Scan(&h[0], &h[1]); return }, "SELECT print, state FROM findings WHERE project_id = ? AND print <> ''", p.ID)
	if err != nil {
		return 0, 0, err
	}
	var over, back []string
	for _, h := range have {
		_, there := now[h[0]]
		delete(now, h[0])
		if !there && h[1] == "open" {
			over = append(over, h[0])
		} else if there && h[1] == "resolved" {
			back = append(back, h[0])
		}
	}
	if len(now)+len(over)+len(back) == 0 {
		return 0, 0, nil
	}
	return len(now) + len(back), len(over), s.write(ctx, checker, p, func(t *tx) error {
		for _, print := range slices.Sorted(keys(now)) {
			if err := t.addFinding(now[print], print); err != nil {
				return err
			}
		}
		for _, print := range over {
			if err := t.exec("UPDATE findings SET state = 'resolved', outcome = 'It is not so any more.', closed_at = ? WHERE project_id = ? AND print = ?", t.now, p.ID, print); err != nil {
				return err
			}
		}
		for _, print := range back {
			if err := t.exec("UPDATE findings SET state = 'open', outcome = '', closed_at = 0 WHERE project_id = ? AND print = ?", p.ID, print); err != nil {
				return err
			}
		}
		return nil
	})
}

func keys[V any](m map[string]V) func(func(string) bool) {
	return func(yield func(string) bool) {
		for k := range m {
			if !yield(k) {
				return
			}
		}
	}
}

func ruleChecks(built, coming []rule, now map[string]Finding) {
	exists := map[string]bool{}
	for _, r := range built {
		exists[r.feature+"\n"+r.name] = true
		if bad := spec.Problems(r.text); len(bad) > 0 {
			now["form:"+r.feature+":"+r.name] = Finding{Kind: "gap", Severity: "low", Title: quote(r.name) + " cannot be checked", Refs: []string{r.feature},
				Detail: "The requirement " + strings.Join(bad, " and ") + "."}
		}
	}
	by := map[string][]rule{}
	var order []string
	for _, r := range coming {
		at := r.feature + "\n" + r.name
		if by[at] == nil {
			order = append(order, at)
		}
		by[at] = append(by[at], r)
	}
	for _, at := range order {
		all := by[at]
		var changes, adds []string
		for _, r := range all {
			if !slices.Contains(changes, r.change) {
				changes = append(changes, r.change)
			}
			if r.op == spec.Add {
				adds = append(adds, r.change)
			}
		}
		r := all[0]
		if len(changes) > 1 {
			now["clash:"+strings.ReplaceAll(at, "\n", ":")] = Finding{Kind: "inconsistency", Severity: "high", Title: strings.Join(changes, " and ") + " both change " + quote(r.name), Refs: append([]string{r.feature}, changes...),
				Detail: "Each says what the whole requirement becomes, so whichever ships last undoes the other. Put the requirement in one of them, or make one wait for the other and build on its text."}
		}
		for _, r := range all {
			if r.op != spec.Add && !exists[at] && len(adds) == 0 {
				now["missing:"+r.change+":"+strings.ReplaceAll(at, "\n", ":")] = Finding{Kind: "inconsistency", Severity: "medium", Title: r.change + " changes " + quote(r.name) + ", which does not exist", Refs: []string{r.feature, r.change},
					Detail: "The feature " + r.feature + " has no built requirement of this name, and no open change adds it. It was renamed or removed, or the name is written differently."}
			}
			if r.op == spec.Add && exists[at] {
				now["again:"+r.change+":"+strings.ReplaceAll(at, "\n", ":")] = Finding{Kind: "duplicate", Severity: "medium", Title: r.change + " adds " + quote(r.name) + ", which is built", Refs: []string{r.feature, r.change},
					Detail: "The feature " + r.feature + " has this requirement already. If it is to change, the change should modify it."}
			}
		}
	}
}

// Alike is how near two texts have to be, from 0 to 1, to be called the same. Chosen on OpenTodo's own 3,000 requirements.
const Alike = 0.72

// likeness finds requirements of different features, or of different changes, that say much the same (tf-idf and cosine).
func likeness(built, coming []rule, now map[string]Finding) {
	all := slices.Clone(built)
	for _, r := range coming {
		if r.op == spec.Add {
			all = append(all, r)
		}
	}
	type mass struct {
		doc int
		w   float64
	}
	bags, in := make([]map[string]float64, len(all)), map[string]int{}
	for i, r := range all {
		bags[i] = map[string]float64{}
		for _, w := range words(r.name + " " + r.name + " " + spec.Lead(r.text)) {
			bags[i][w]++
		}
		for w := range bags[i] {
			in[w]++
		}
	}
	index := map[string][]mass{}
	for i, bag := range bags {
		var sum float64
		for w, n := range bag {
			bag[w] = (1 + math.Log(n)) * math.Log(float64(len(all)+1)/float64(in[w]))
			sum += bag[w] * bag[w]
		}
		if len(bag) < 6 || sum == 0 {
			continue
		}
		score := map[int]float64{}
		for w, v := range bag {
			v /= math.Sqrt(sum)
			if in[w] <= 200 || len(all) < 1000 { // the commonest words weigh little and cost the most
				for _, m := range index[w] {
					score[m.doc] += v * m.w
				}
				index[w] = append(index[w], mass{i, v})
			}
		}
		for j, v := range score {
			a, b := all[j], all[i]
			if v < Alike || (a.feature == b.feature && (a.name == b.name || a.change == b.change)) {
				continue
			}
			refs := []string{a.feature}
			for _, ref := range []string{b.feature, a.change, b.change} {
				if ref != "" && !slices.Contains(refs, ref) {
					refs = append(refs, ref)
				}
			}
			ends := []string{a.feature + "/" + a.name, b.feature + "/" + b.name}
			slices.Sort(ends)
			now["alike:"+strings.Join(ends, ":")] = Finding{Kind: "duplicate", Severity: "medium", Title: quote(a.name) + " and " + quote(b.name) + " say much the same", Refs: refs,
				Detail: fmt.Sprintf("%s in %s, and %s in %s. If they are one rule, keep it in one place; if they differ, say how.\n\n> %s\n\n> %s", quote(a.name), a.feature, quote(b.name), b.feature, short(spec.Lead(a.text)), short(spec.Lead(b.text)))}
		}
	}
}

var common = map[string]bool{"the": true, "and": true, "shall": true, "must": true, "that": true, "with": true, "for": true, "from": true, "this": true, "are": true, "its": true, "not": true, "when": true, "which": true, "each": true, "their": true, "can": true, "has": true, "was": true}

func words(s string) []string {
	return slices.DeleteFunc(strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }),
		func(w string) bool { return len(w) < 3 || common[w] })
}
