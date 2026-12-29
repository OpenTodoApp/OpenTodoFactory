package store

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"time"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// Rule answers a kind of question for the people of a project, who always answer it the same way. A person makes it and
// switches it on; an agent never can. There is one for each kind, and the kinds are few and fixed: releasing, deleting and the
// rules themselves are none of them, so nothing can be decided about those without a person.
type Rule struct {
	Kind   string `json:"kind"`
	Answer string `json:"answer"` // one of the kind's
	// From is whose reports it is about, anyone or trusted; empty for the other kinds.
	From string `json:"from"`
	// Except is what it leaves to a person all the same.
	Except []string `json:"except"`
	On     bool     `json:"on"`
	By     string   `json:"by"`   // who switched it last
	Made   string   `json:"made"` // the decision it was made from, empty for none
	At     int64    `json:"at"`   // when it was switched last
	// Decided is what it decided, the last first.
	Decided []Decision `json:"decided"`
	// Spared names, for each exception there is, those of its decisions that would have come to a person with it.
	Spared map[string][]string `json:"spared"`
}

// The kinds of question that a rule can answer.
const (
	KindSolved = "solved" // what to do about a report that is solved already
	KindLook   = "look"   // whether to show designs before something people see is built
	KindMerge  = "merge"  // whether to merge a change whose checks pass: the setting of the project
)

// Whose reports a rule is about.
const (
	FromAnyone  = "anyone"
	FromTrusted = "trusted"
)

// RuleKinds are the kinds with their answers. More than this an answer of a rule never allows.
var RuleKinds = map[string]map[string]string{
	KindSolved: {"close": "post the reply and close the issue", "open": "post the reply and leave the issue open"},
	KindLook:   {"designs": "show designs first", "build": "build it without showing designs first"},
	KindMerge:  {"merge": "merge it without asking"},
}

// What a rule can leave to a person: a few things that the server finds out itself. In doubt it counts as one.
const (
	ExceptAgain = "again" // whoever wrote the report said once before, after a rule had answered, that it was not solved
	ExceptData  = "data"  // the report speaks of something that is lost
	ExceptOurs  = "ours"  // it is of somebody the project trusts
)

// Excepts are the exceptions, in words.
var Excepts = map[string]string{
	ExceptAgain: "whoever wrote it said once that it still happens", ExceptData: "it speaks of something that is lost", ExceptOurs: "it is from people the project trusts",
}

var lost = regexp.MustCompile(`(?i)\b(los[et]s?|losing|loss|gone|disappear\w*|vanish\w*|wiped?|delet\w*|overwr\w*|corrupt\w*|pers[oaie]|perd\w+|spari\w*|scompar\w*|cancellat\w*|verlor\w*|verlier\w*|verschw\w*|gelöscht\w*)\b`)

const (
	lookAgain = "again" // of a report whose writer replied after a rule had answered
	stay      = "stay"
	outAgain  = "revert" // of a merge that was undone when the code was in already
	streak    = 3        // so many equal answers make a proposal
	recently  = 7 * 24 * time.Hour
	lately    = 30 * 24 * time.Hour
)

// grave finds what is never a rule's to decide. In doubt a person is asked.
var grave = regexp.MustCompile(`(?i)\b(releas|rilasci|delet|cancell|elimin|erase|wipe|purge|rules?\b|regol[ae]\b)`)

// Says is the rule in a sentence, for agents and for the record.
func (r Rule) Says() string {
	when := map[string]string{KindSolved: "a report is solved already", KindLook: "something people see changes", KindMerge: "the checks of a change pass"}[r.Kind]
	if r.Kind == KindSolved {
		when += map[string]string{FromAnyone: ", from anyone", FromTrusted: ", from people the project trusts"}[r.From]
	}
	for i, x := range r.Except {
		when += map[bool]string{true: ", except when ", false: " or "}[i == 0] + Excepts[x]
	}
	return "When " + when + ": " + RuleKinds[r.Kind][r.Answer] + "."
}

func (d *Decision) option(is string) int {
	return slices.IndexFunc(d.Options, func(o Option) bool { return is != "" && o.Is == is })
}

// fit says why a rule cannot answer a question like this, whatever the rule says; "" when it can.
func (d *Decision) fit() string {
	words := d.Question
	for _, o := range d.Options {
		if len(o.Accepts)+len(o.Drops) > 0 {
			return "an answer accepts or gives up changes"
		}
		words += "\n" + o.Label + "\n" + o.Effect
	}
	if grave.MatchString(words) {
		return "it speaks of a release, of deleting or of rules"
	}
	return ""
}

// checkKind says what is wrong with the kind of a question and with what its options stand for.
func (d *Decision) checkKind() (bad Problems) {
	answers, known := RuleKinds[d.Kind]
	if d.Kind != "" && !known {
		return Problems{"The kind is solved, look or merge. Leave it out for everything else: a release, deleting data and the rules are always a person's to decide."}
	}
	seen := map[string]bool{}
	for i, o := range d.Options {
		if o.Is == "" {
			continue
		}
		if _, ok := answers[o.Is]; !ok || seen[o.Is] {
			bad = append(bad, fmt.Sprintf("Option %d: “is” names once which answer of the kind it gives: solved has close and open, look has designs and build, merge has merge.", i))
		}
		seen[o.Is] = true
	}
	if known && len(seen) == 0 {
		bad = append(bad, "Say in “is” which option gives which answer of the kind.")
	}
	return bad
}

// ruling is the rule that answers a question, and with which option. Without one, why says what kept a rule that is on from
// answering it.
func (t *tx) ruling(d *Decision) (r *Rule, option int, why string, err error) {
	if d.Kind == "" {
		return nil, 0, "", nil
	}
	var is Rule
	var except string
	is.Kind = d.Kind
	err = t.QueryRowContext(t.ctx, "SELECT answer, source, switched_on, by, excepts FROM rules WHERE project_id = ? AND kind = ?", t.project.ID, d.Kind).Scan(&is.Answer, &is.From, &is.On, &is.By, &except)
	if err != nil && !noRows(err) {
		return nil, 0, "", err
	}
	if d.Kind == KindMerge {
		is.Answer = "merge"
		if err := t.QueryRowContext(t.ctx, "SELECT agents_merge FROM projects WHERE id = ?", t.project.ID).Scan(&is.On); err != nil {
			return nil, 0, "", err
		}
	}
	if except != "" {
		if err := json.Unmarshal([]byte(except), &is.Except); err != nil {
			return nil, 0, "", err
		}
	}
	if !is.On {
		return nil, 0, "", nil
	}
	if option = d.option(is.Answer); option < 0 {
		return nil, 0, "no option gives the answer of the rule, “" + is.Answer + "”", nil
	}
	if why := d.fit(); why != "" {
		return nil, 0, why, nil
	}
	refs, _ := json.Marshal(d.Refs)
	var undone bool
	if err := t.QueryRowContext(t.ctx, `SELECT EXISTS (SELECT 1 FROM decisions d, json_each(d.refs) a JOIN json_each(?) b ON a.value = b.value WHERE d.project_id = ? AND d.kind = ? AND d.undone_at > 0)`,
		string(refs), t.project.ID, d.Kind).Scan(&undone); err != nil {
		return nil, 0, "", err
	} else if undone {
		return nil, 0, "a person took back what the rule decided about it", nil
	}
	inputs, changes := 0, 0
	for _, ref := range d.Refs {
		num, err := ParseRef(t.project, ref)
		if err != nil {
			continue // a feature
		}
		var trust, in, held bool
		err = t.QueryRowContext(t.ctx, "SELECT trust, 1, trust = 0 AND (SELECT agents_accept FROM projects WHERE id = ?1) FROM inputs WHERE project_id = ?1 AND num = ?2", t.project.ID, num).Scan(&trust, &in, &held)
		if err == nil {
			inputs++
			if held || is.From == FromTrusted && !trust {
				return nil, 0, "the rule is not for the reports of whoever wrote " + ref, nil
			}
			continue
		} else if !noRows(err) {
			return nil, 0, "", err
		}
		var stage string
		var check bool
		err = t.QueryRowContext(t.ctx, "SELECT stage, check_code FROM changes WHERE project_id = ? AND num = ?", t.project.ID, num).Scan(&stage, &check)
		if noRows(err) {
			continue
		} else if err != nil {
			return nil, 0, "", err
		}
		changes++
		if d.Kind == KindMerge && (check || stage != Building && stage != Review) {
			return nil, 0, "a person has not accepted " + ref + ", or wants to check its code", nil
		}
	}
	for _, x := range is.Except {
		if in, err := t.excepted(d.Refs, x); err != nil {
			return nil, 0, "", err
		} else if in {
			return nil, 0, "the rule leaves it to a person when " + Excepts[x], nil
		}
	}
	switch {
	case d.Kind == KindSolved && inputs == 0:
		return nil, 0, "“refs” names no report", nil
	case d.Kind == KindMerge && changes == 0, inputs+changes == 0:
		return nil, 0, "“refs” names no change", nil
	case d.Kind == KindMerge && t.project.Closed != "":
		return nil, 0, "the main branch is closed", nil
	}
	return &is, option, "", nil
}

// excepted says whether an exception covers one of the reports.
func (t *tx) excepted(refs []string, x string) (bool, error) {
	all, err := reports(t.ctx, t.Tx, t.project)
	if err != nil {
		return false, err
	}
	return covered(all, refs, x), nil
}

// report is an input with what the exceptions look at.
type report struct {
	ref, text string
	trusted   bool
	again     bool // its writer has replied to what a rule answered, here or on another
}

func reports(ctx context.Context, q querier, p *Project) ([]report, error) {
	return list(ctx, q, func(r scanner) (o report, err error) {
		var num int64
		err = r.Scan(&num, &o.text, &o.trusted, &o.again)
		o.ref = p.ref(num)
		return
	}, `WITH back AS (SELECT DISTINCT i.by FROM decisions d, json_each(d.refs) a JOIN inputs i ON i.project_id = d.project_id AND a.value = ?2 || '-' || i.num WHERE d.project_id = ?1 AND d.reply <> '')
	  SELECT num, text, trust, by IN (SELECT by FROM back) FROM inputs WHERE project_id = ?1`, p.ID, p.Key)
}

func covered(all []report, refs []string, x string) bool {
	return slices.ContainsFunc(all, func(r report) bool {
		return slices.Contains(refs, r.ref) && (x == ExceptAgain && r.again || x == ExceptData && lost.MatchString(r.text) || x == ExceptOurs && r.trusted)
	})
}

// Preview is a question of the last days, with what decides whether a rule would have answered it.
type Preview struct {
	Ref     string   `json:"ref"`
	About   string   `json:"about"`
	Answers []string `json:"answers"`
	Trusted bool     `json:"trusted"` // all the reports it is about are of people the project trusts
}

// RuleProposal is a rule that could be: the same answer was given to all of these.
type RuleProposal struct {
	Rule
	Because []Preview `json:"because"`
}

// Rules are what a project decides without asking, what could be a rule, and what each kind was asked about lately.
type Rules struct {
	Rules     []Rule               `json:"rules"`
	Proposals []RuleProposal       `json:"proposals"`
	Asked     map[string][]Preview `json:"asked"`
}

// Rules are those of a project.
func (s *Store) Rules(ctx context.Context, p *Project) (*Rules, error) {
	out := &Rules{Rules: []Rule{}, Proposals: []RuleProposal{}, Asked: map[string][]Preview{}}
	kept, err := list(ctx, s.rd, func(r scanner) (v struct {
		Rule
		made bool
	}, err error) {
		var except string
		if err = r.Scan(&v.Kind, &v.Answer, &v.From, &v.On, &v.By, &v.Rule.Made, &v.At, &v.made, &except); err == nil {
			err = json.Unmarshal([]byte(except), &v.Except)
		}
		return
	}, "SELECT kind, answer, source, switched_on, by, made_from, at, made, excepts FROM rules WHERE project_id = ?", p.ID)
	if err != nil {
		return nil, err
	}
	ruled, err := s.Decisions(ctx, p, "ruled")
	if err != nil {
		return nil, err
	}
	all, err := s.Decisions(ctx, p, "")
	if err != nil {
		return nil, err
	}
	said, err := reports(ctx, s.rd, p)
	if err != nil {
		return nil, err
	}
	look := func(d *Decision) Preview {
		v := Preview{Ref: d.Ref, About: d.Ref, Answers: []string{}, Trusted: true}
		if len(d.Refs) > 0 {
			v.About = d.Refs[0]
		}
		for _, o := range d.Options {
			if o.Is != "" {
				v.Answers = append(v.Answers, o.Is)
			}
		}
		v.Trusted = !slices.ContainsFunc(said, func(r report) bool { return !r.trusted && slices.Contains(d.Refs, r.ref) })
		return v
	}
	now := s.Now()
	for _, kind := range []string{KindMerge, KindSolved, KindLook} {
		rule, since := Rule{Kind: kind, Except: []string{}}, int64(0)
		there := kind == KindMerge
		for _, k := range kept {
			if k.Kind == kind {
				rule, since, there = k.Rule, k.At, there || k.made
			}
		}
		if kind == KindMerge {
			rule.Answer, rule.On = "merge", p.AgentsMerge
		}
		rule.Decided, rule.Spared = []Decision{}, map[string][]string{}
		for _, d := range ruled {
			if d.Kind == kind && len(rule.Decided) < 50 {
				rule.Decided = append(rule.Decided, d)
				for x := range Excepts {
					if kind == KindSolved && covered(said, d.Refs, x) {
						rule.Spared[x] = append(rule.Spared[x], d.Ref)
					}
				}
			}
		}
		out.Asked[kind] = []Preview{}
		var alike []Preview
		answer, broken := "", false
		for i := range all { // the last first
			d := &all[i]
			if d.Kind != kind || d.Undone > 0 || d.fit() != "" || d.State != Decided && d.State != Asked {
				continue
			}
			if d.Created >= now.Add(-recently).Unix() {
				out.Asked[kind] = append(out.Asked[kind], look(d))
			}
			if d.State != Decided || broken || d.Decided < max(since, now.Add(-lately).Unix()) {
				continue
			}
			if answer == "" {
				answer = d.Chosen
			}
			if broken = d.Chosen == "" || d.Chosen != answer; !broken {
				alike = append(alike, look(d))
			}
		}
		if there {
			out.Rules = append(out.Rules, rule)
		}
		if _, ok := RuleKinds[kind][answer]; ok && !rule.On && len(alike) >= streak {
			made := Rule{Kind: kind, Answer: answer, Except: rule.Except, Made: alike[0].Ref, Decided: []Decision{}}
			if kind == KindSolved {
				made.From = FromTrusted
				if slices.ContainsFunc(alike, func(v Preview) bool { return !v.Trusted }) {
					made.From = FromAnyone
				}
			}
			out.Proposals = append(out.Proposals, RuleProposal{made, alike})
		}
	}
	return out, nil
}

// SetRule makes a rule, changes it, or switches it. Only a person does.
func (s *Store) SetRule(ctx context.Context, who Actor, p *Project, r Rule) error {
	if who.Kind != Human {
		return problem("Rules are made, changed and switched by people only.")
	}
	if _, ok := RuleKinds[r.Kind][r.Answer]; !ok {
		return problem("There is no such rule. A release, deleting data and the rules themselves are always a person's to decide.")
	}
	if r.Kind == KindSolved && r.From != FromAnyone && r.From != FromTrusted {
		return problem("Say whose reports it is about.")
	} else if r.Kind != KindSolved {
		r.From = ""
	}
	except := []string{}
	for _, x := range r.Except {
		if r.Kind != KindSolved || Excepts[x] == "" || x == ExceptOurs && r.From == FromTrusted {
			return problem("A rule cannot have this exception.")
		}
		if !slices.Contains(except, x) {
			except = append(except, x)
		}
	}
	r.Except = except
	excepts, _ := json.Marshal(except)
	return s.write(ctx, who, p, func(t *tx) error {
		if err := t.exec(`INSERT INTO rules (project_id, kind, answer, source, switched_on, by, made_from, at, excepts, made) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
		  ON CONFLICT (project_id, kind) DO UPDATE SET answer = excluded.answer, source = excluded.source, switched_on = excluded.switched_on, by = excluded.by,
		  made_from = iif(excluded.made_from = '', made_from, excluded.made_from), at = excluded.at, excepts = excluded.excepts, made = 1`, p.ID, r.Kind, r.Answer, r.From, r.On, who.Name, r.Made, t.now, string(excepts)); err != nil {
			return err
		}
		if r.Kind == KindMerge {
			if err := t.exec("UPDATE projects SET agents_merge = ? WHERE id = ?", r.On, p.ID); err != nil {
				return err
			}
		}
		return t.note(map[bool]string{true: "rule on", false: "rule off"}[r.On], "", p.Name, r.Says())
	})
}

// NoRule says that a person wants no rule of the answers so far: it is proposed again after as many new ones.
func (s *Store) NoRule(ctx context.Context, who Actor, p *Project, kind string) error {
	if who.Kind != Human || RuleKinds[kind] == nil {
		return problem("Rules are a person's.")
	}
	return s.write(ctx, who, p, func(t *tx) error {
		return t.exec("INSERT INTO rules (project_id, kind, by, at) VALUES (?, ?, ?, ?) ON CONFLICT (project_id, kind) DO UPDATE SET at = excluded.at", p.ID, kind, who.Name, t.now+1)
	})
}

// merges keeps that the rule for merging decided about a change: it is in review with all done, and an agent merges it, or its
// pull request is merged and no person was asked, which is how it goes when the last task is to see it live.
func (t *tx) merges(c *row) error {
	p := t.project
	if t.who.Kind == Human || !p.AgentsMerge || p.Closed != "" {
		return nil
	}
	ref := p.ref(c.num)
	var tasks, stage, by string
	var ok, merged bool
	if err := t.QueryRowContext(t.ctx, `SELECT tasks, stage, check_code = 0 AND words_only = 0 AND EXISTS (SELECT 1 FROM links WHERE change_id = c.id AND kind = 'pr')
	  AND NOT EXISTS (SELECT 1 FROM decisions d, json_each(d.refs) WHERE d.project_id = c.project_id AND d.kind = 'merge' AND value = ?),
	  EXISTS (SELECT 1 FROM links WHERE change_id = c.id AND kind = 'pr' AND state = 'merged') AND EXISTS (SELECT 1 FROM runs WHERE change_id = c.id),
	  coalesce((SELECT by FROM rules WHERE project_id = c.project_id AND kind = 'merge'), '') FROM changes c WHERE id = ?`, ref, c.id).Scan(&tasks, &stage, &ok, &merged, &by); err != nil {
		return err
	}
	done, all := spec.Tasks(tasks)
	ready := t.who.Kind == Agent && stage == Review && done == all
	if !ok || !ready && (!merged || stage == Proposed || stage == Dropped) {
		return nil
	}
	_, err := t.addDecision(Decision{Kind: KindMerge, Question: c.title, Refs: []string{ref}, Recommended: 0, State: Decided, Ruled: true, Decided: t.now,
		Options: []Option{{Label: "Merge it", Effect: "An agent merges it once its checks pass.", Is: "merge"}},
		Answer:  "Merge it", Chosen: "merge", DecidedBy: by, Place: Rule{Kind: KindMerge, Answer: "merge"}.Says()})
	return err
}

// Undo takes back what a rule decided: it waits for a person again, and the agent is told under what it is about. What went
// out already, such as a reply on GitHub, stays.
func (s *Store) Undo(ctx context.Context, who Actor, p *Project, ref string) error {
	if who.Kind != Human {
		return problem("Only a person takes back what a rule decided.")
	}
	n, err := ParseRef(p, ref)
	if err != nil {
		return err
	}
	ruled, err := s.Decisions(ctx, p, "ruled")
	if err != nil {
		return err
	}
	at := slices.IndexFunc(ruled, func(d Decision) bool { return d.Ref == p.ref(n) })
	if at < 0 {
		return ErrNotFound
	}
	d := ruled[at]
	return s.write(ctx, who, p, func(t *tx) error {
		state, says := Asked, "I took back what a rule decided here (“"+d.Answer+"”). Undo what can be undone, and wait for my answer to "+d.Ref+"."
		if d.Kind == KindMerge {
			c, err := t.change(d.Refs[0])
			if err != nil {
				return problem("%s is not there any more.", d.Refs[0])
			}
			var merged bool
			if err := t.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM links WHERE change_id = ? AND kind = 'pr' AND state = 'merged')", c.id).Scan(&merged); err != nil {
				return err
			}
			if merged || c.stage == Release || c.stage == Shipped {
				d.Options = []Option{{Label: "Leave it in", Effect: "The change stays as it is.", Is: "merge"}, {Label: "Take it out again", Effect: "An agent takes the change back out, with a pull request.", Is: outAgain}}
				says = "I took back the yes of the rule to merge this. It is in already: leave it, and wait for my answer to " + d.Ref + "."
			} else { // it waits as any change whose code a person wants to see
				state, says = Withdrawn, "I took back the yes of the rule to merge this. Do not merge it: I look at the code first."
				if err := t.exec("UPDATE changes SET check_code = 1 WHERE id = ?", c.id); err != nil {
					return err
				}
			}
		}
		question := d.Question
		if d.Kind == KindMerge && state == Asked {
			question = "A rule let agents merge “" + d.Question + "”. Shall it stay in?"
		}
		options, _ := json.Marshal(d.Options)
		r, err := t.ExecContext(ctx, "UPDATE decisions SET state = ?, answer = '', chosen = '', decided_by = '', place = '', decided_at = ?, undone_at = ?, options = ?, question = ? WHERE project_id = ? AND num = ? AND state = 'decided' AND undone_at = 0",
			state, map[bool]int64{true: t.now}[state == Withdrawn], t.now, string(options), question, p.ID, n)
		if err != nil {
			return err
		}
		if done, err := r.RowsAffected(); err != nil || done == 0 {
			return problem("It is taken back already.")
		}
		for _, about := range d.Refs {
			num, err := ParseRef(p, about)
			if err != nil {
				continue
			}
			if d.Kind == KindSolved {
				if err := t.waitsAgain(num); err != nil {
					return err
				}
			}
			if err := t.say(num, says, "", ""); err != nil {
				return err
			}
		}
		return t.note("undid", d.Ref, d.Question, d.Answer)
	})
}

// takeOut hands the change that a rule merged to an agent, to be taken out again.
func (t *tx) takeOut(d *Decision) error {
	c, err := t.change(d.Refs[0])
	if err != nil {
		return err
	}
	ref, err := t.addInput(t.who, "feedback", "", "Take "+d.Refs[0]+" out again: "+c.title, "", true)
	if err != nil {
		return err
	}
	num, err := ParseRef(t.project, ref)
	if err != nil {
		return err
	}
	return t.say(num, "", "go", "")
}
