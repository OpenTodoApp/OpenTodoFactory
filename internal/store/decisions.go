package store

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// The states of a decision.
const (
	Asked     = "open"      // a person has to answer
	Heard     = "heard"     // an agent says that a person chose this elsewhere; a person confirms it here
	Decided   = "decided"   //
	Withdrawn = "withdrawn" // it needs no answer any more, or it was never chosen
)

// Option is one answer to a question.
type Option struct {
	Label  string `json:"label"`
	Effect string `json:"effect"` // what happens when it is chosen, in a sentence
	Image  int64  `json:"image,omitempty"`
	// Is names the answer it gives, of those of the question's kind.
	Is string `json:"is,omitempty"`
	// Accepts and Drops are the proposed changes that choosing it accepts and gives up.
	Accepts []string `json:"accepts,omitempty"`
	Drops   []string `json:"drops,omitempty"`
}

// Decision is a question for a person with its answer, or a choice someone made elsewhere.
type Decision struct {
	Ref      string   `json:"ref"`
	Question string   `json:"question"`
	Context  string   `json:"context"`
	Options  []Option `json:"options"`
	// Recommended is the option whoever asks would take, and Reason why; -1 for a choice made elsewhere.
	Recommended int      `json:"recommended"`
	Reason      string   `json:"reason"`
	Refs        []string `json:"refs"`    // the inputs, changes and features it is about
	Accepts     []string `json:"accepts"` // the proposed changes a choice made elsewhere accepts
	State       string   `json:"state"`
	Answer      string   `json:"answer"`
	DecidedBy   string   `json:"decidedBy"`
	Place       string   `json:"place"` // where it was chosen, when not here: an address or a few words
	Decided     int64    `json:"decided"`
	// Picked is the option that a person is said to have chosen elsewhere, -1 for their own words.
	Picked  int    `json:"picked"`
	By      string `json:"by"`
	ByKind  string `json:"byKind"`
	Created int64  `json:"created"`
	// Takes is what answering takes of the person, one of Takes, or empty when the agent did not say.
	Takes string `json:"takes"`
	// Kind is what sort of question it is, when a rule can answer it, and Chosen which answer of the kind was given. Ruled says
	// that a rule answered it, and Undone when a person took that back.
	Kind   string `json:"kind"`
	Chosen string `json:"chosen"`
	Ruled  bool   `json:"ruled"`
	Undone int64  `json:"undone"`
	// Reply is what whoever reported it said after the rule had answered, which brought it back.
	Reply *Reply `json:"reply,omitempty"`
	// Step says that it is something to do on a page elsewhere, and not a choice.
	Step *Step `json:"step,omitempty"`
}

// entryRef is the number of an entry, and no feature.
var entryRef = regexp.MustCompile(`^[A-Z][A-Z0-9]*-\d+$`)

// About says whether a question is about one of these entries, or its answers are.
func (d Decision) About(refs []string) bool {
	mine := append(append([]string{}, d.Refs...), d.Accepts...)
	for _, o := range d.Options {
		mine = append(append(mine, o.Accepts...), o.Drops...)
	}
	return slices.ContainsFunc(refs, func(r string) bool { return entryRef.MatchString(r) && slices.Contains(mine, r) })
}

// Takes are a yes or no in a minute, a try on a phone, one at a computer, and something to look at in peace.
var Takes = []string{"minute", "phone", "computer", "calm"}

// Decisions are a project's in a state, the last first: those about one of refs when there are any. The state ruled is what
// rules decided; what the rule for merging did is only there, since every change has one.
func (s *Store) Decisions(ctx context.Context, p *Project, state string, refs ...string) ([]Decision, error) {
	about, err := json.Marshal(append([]string{}, refs...))
	if err != nil {
		return nil, err
	}
	return list(ctx, s.rd, func(r scanner) (Decision, error) {
		var d Decision
		var num int64
		var options, refs, accepts, reply, step string
		if err := r.Scan(&num, &d.Question, &d.Context, &options, &d.Recommended, &d.Reason, &refs, &accepts, &d.State, &d.Answer, &d.DecidedBy, &d.Place, &d.Decided, &d.By, &d.ByKind, &d.Created, &d.Kind, &d.Chosen, &d.Ruled, &d.Undone, &d.Takes, &reply, &step, &d.Picked); err != nil {
			return d, err
		}
		d.Ref = p.ref(num)
		for _, one := range []struct {
			from string
			into any
		}{{options, &d.Options}, {refs, &d.Refs}, {accepts, &d.Accepts}} {
			if err := json.Unmarshal([]byte(one.from), one.into); err != nil {
				return d, err
			}
		}
		if step != "" {
			if err := json.Unmarshal([]byte(step), &d.Step); err != nil {
				return d, err
			}
		}
		if reply != "" {
			return d, json.Unmarshal([]byte(reply), &d.Reply)
		}
		return d, nil
	}, `SELECT num, question, context, options, recommended, reason, refs, accepts, state, answer, decided_by, place, decided_at, by, by_kind, created_at, kind, chosen, ruled, undone_at, takes, reply, step, picked FROM decisions
	  WHERE project_id = ?1 AND (?2 = 'ruled' AND ruled = 1 OR ?2 <> 'ruled' AND (kind <> 'merge' OR ruled = 0 OR undone_at > 0)) AND (?2 IN ('','ruled') OR state = ?2 OR (?2 = 'waiting' AND state IN ('open','heard')))
	  AND (?3 = '[]' OR EXISTS (SELECT 1 FROM json_each(refs) a JOIN json_each(?3) b ON a.value = b.value) OR EXISTS (SELECT 1 FROM json_each(accepts) a JOIN json_each(?3) b ON a.value = b.value))
	  ORDER BY max(created_at, decided_at) DESC, id DESC LIMIT 500`, p.ID, state, string(about))
}

// refs brings what a decision or an image is about into one form, and says what is not there.
func (t *tx) refs(all []string) ([]string, error) {
	out := []string{}
	var bad Problems
	for _, ref := range all {
		name := strings.TrimSpace(ref)
		if n, err := ParseRef(t.project, name); err == nil {
			var there bool
			if err := t.QueryRowContext(t.ctx, `SELECT EXISTS (SELECT 1 FROM changes WHERE project_id = ?1 AND num = ?2 UNION SELECT 1 FROM inputs WHERE project_id = ?1 AND num = ?2
			  UNION SELECT 1 FROM findings WHERE project_id = ?1 AND num = ?2 UNION SELECT 1 FROM decisions WHERE project_id = ?1 AND num = ?2)`, t.project.ID, n).Scan(&there); err != nil {
				return nil, err
			} else if !there {
				bad = append(bad, fmt.Sprintf("There is no %s here.", ref))
				continue
			}
			name = t.project.ref(n)
		} else if _, err := t.feature(name); err != nil {
			c, err := t.change(name)
			if err != nil {
				bad = append(bad, ref+" is no feature, change, input or finding here.")
				continue
			}
			name = t.project.ref(c.num)
		}
		if !slices.Contains(out, name) {
			out = append(out, name)
		}
	}
	if bad != nil {
		return nil, bad
	}
	return out, nil
}

func (t *tx) onlyChanges(all []string) ([]string, error) {
	found, err := t.changesOf(all)
	if err != nil {
		return nil, err
	}
	out := []string{}
	for _, c := range found {
		out = append(out, t.project.ref(c.num))
	}
	return out, nil
}

// How long the parts of a question may be: a person has to be able to answer without looking anything up.
const (
	maxQuestion = 160
	maxContext  = 500
	maxLabel    = 60
	maxEffect   = 240
)

// Ask puts a question before the people of a project. It answers with its number.
func (s *Store) Ask(ctx context.Context, who Actor, p *Project, d Decision) (string, error) {
	out, _, err := s.AskOrRule(ctx, who, p, d)
	return out.Ref, err
}

// AskOrRule puts a question before the people of a project, unless a rule that a person switched on answers it. Why says what
// kept a rule that is on from answering it.
func (s *Store) AskOrRule(ctx context.Context, who Actor, p *Project, d Decision) (out Decision, why string, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		var bad Problems
		for name, v := range map[string]struct {
			s   *string
			max int
		}{"question": {&d.Question, maxQuestion}, "context": {&d.Context, maxContext}, "reason": {&d.Reason, maxEffect}} {
			*v.s = strings.TrimSpace(*v.s)
			if n := len([]rune(*v.s)); n == 0 {
				bad = append(bad, "The "+name+" is missing: a person answers from what is written here, without looking anything up.")
			} else if n > v.max {
				bad = append(bad, fmt.Sprintf("The %s has %d characters; the most is %d.", name, n, v.max))
			}
		}
		if len(d.Options) < 2 || len(d.Options) > 4 {
			bad = append(bad, "Give two to four options.")
		}
		if d.Recommended < 0 || d.Recommended >= len(d.Options) {
			bad = append(bad, "“recommended” is the number of the option you would take, counted from 0.")
		}
		if d.Takes != "" && !slices.Contains(Takes, d.Takes) {
			bad = append(bad, "“takes” is one of "+strings.Join(Takes, ", ")+".")
		}
		for i := range d.Options {
			o := &d.Options[i]
			if n := len([]rune(o.Label)); n == 0 || n > maxLabel {
				bad = append(bad, fmt.Sprintf("Option %d needs a label of up to %d characters.", i, maxLabel))
			}
			if n := len([]rune(o.Effect)); n == 0 || n > maxEffect {
				bad = append(bad, fmt.Sprintf("Option %d needs an effect, what happens when it is chosen, of up to %d characters.", i, maxEffect))
			}
			for _, refs := range []*[]string{&o.Accepts, &o.Drops} {
				got, err := t.onlyChanges(*refs)
				if err != nil {
					bad = append(bad, err.(Problems)...)
				}
				*refs = got
			}
			if o.Image != 0 {
				var there bool
				if err := t.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM images WHERE id = ? AND project_id = ?)", o.Image, p.ID).Scan(&there); err != nil {
					return err
				} else if !there {
					bad = append(bad, fmt.Sprintf("Option %d shows image %d, which is not there.", i, o.Image))
				}
			}
		}
		refs, err := t.refs(d.Refs)
		if some, ok := err.(Problems); ok {
			bad = append(bad, some...)
		} else if err != nil {
			return err
		}
		said := d.Context + "\n" + d.Reason
		for _, o := range d.Options {
			said += "\n" + o.Effect
		}
		if at := spec.Unlinked(said); at != "" {
			bad = append(bad, spec.WholeAddress(at))
		}
		bad = append(bad, d.checkKind()...)
		if bad != nil {
			slices.Sort(bad)
			return bad
		}
		d.Refs, d.State, d.Ruled, d.Chosen, d.Picked = refs, Asked, false, "", -1
		rule, option, no, err := t.ruling(&d)
		if err != nil {
			return err
		}
		why = no
		verb := "asked"
		if rule != nil {
			verb, d.State, d.Ruled, d.Decided = "ruled", Decided, true, t.now
			d.Answer, d.Chosen, d.DecidedBy, d.Place = d.Options[option].Label, rule.Answer, rule.By, rule.Says()
		}
		if d.Ref, err = t.addDecision(d); err != nil {
			return err
		}
		out = d
		return t.note(verb, d.Ref, d.Question, d.Answer)
	})
	return out, why, err
}

func (t *tx) addDecision(d Decision) (string, error) {
	n, err := t.next()
	if err != nil {
		return "", err
	}
	if d.Options == nil {
		d.Options = []Option{}
	}
	if d.Accepts == nil {
		d.Accepts = []string{}
	}
	options, _ := json.Marshal(d.Options)
	refs, _ := json.Marshal(d.Refs)
	accepts, _ := json.Marshal(d.Accepts)
	step := ""
	if d.Step != nil {
		raw, _ := json.Marshal(d.Step)
		step = string(raw)
	}
	return t.project.ref(n), t.exec(`INSERT INTO decisions (project_id, num, question, context, options, recommended, reason, refs, accepts, state, answer, decided_by, place, decided_at, by, by_kind, created_at, kind, chosen, ruled, takes, step)
	  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.project.ID, n, d.Question, d.Context, string(options), d.Recommended, d.Reason, string(refs), string(accepts),
		d.State, d.Answer, d.DecidedBy, d.Place, d.Decided, t.who.Name, t.who.Kind, t.now, d.Kind, d.Chosen, d.Ruled, d.Takes, step)
}

// Record keeps a choice that was made elsewhere: what was asked, what was chosen, by whom and where. When an agent says
// so and the choice accepts proposed changes, a person confirms it here, unless the project lets agents accept.
func (s *Store) Record(ctx context.Context, who Actor, p *Project, d Decision) (out Decision, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		d.Question, d.Answer, d.DecidedBy, d.Place = strings.TrimSpace(d.Question), strings.TrimSpace(d.Answer), strings.TrimSpace(d.DecidedBy), strings.TrimSpace(d.Place)
		if d.Question == "" || d.Answer == "" || d.DecidedBy == "" || d.Place == "" {
			return problem("Say what was asked (question), what was chosen (answer), by whom (who) and where (where: an address, or a few words).")
		}
		if len(d.Question)+len(d.Answer)+len(d.Context) > 10_000 {
			return problem("Keep it short: up to 10,000 characters in all.")
		}
		var err error
		if d.Accepts, err = t.onlyChanges(d.Accepts); err != nil {
			return err
		}
		if d.Refs, err = t.refs(append(d.Refs, d.Accepts...)); err != nil {
			return err
		}
		waits := false
		for _, ref := range d.Accepts {
			c, err := t.change(ref)
			if err != nil {
				return err
			}
			waits = waits || c.stage == Proposed
		}
		d.Recommended, d.Picked, d.State, d.Decided = -1, -1, Decided, t.now
		if waits && who.Kind == Agent && !p.AgentsAccept {
			d.State = Heard
		}
		if d.Ref, err = t.addDecision(d); err != nil {
			return err
		}
		if d.State == Decided {
			if err := t.apply(d.Accepts, nil); err != nil {
				return err
			}
		}
		out = d
		return t.note("recorded", d.Ref, d.Question, d.DecidedBy+": "+short(d.Answer))
	})
	return out, err
}

// apply accepts proposed changes and gives others up.
func (t *tx) apply(accepts, drops []string) error {
	for _, ref := range accepts {
		c, err := t.change(ref)
		if err != nil {
			return problem("%s is not there any more.", ref)
		}
		if c.stage == Proposed || c.stage == Backlog {
			if err := t.moveTo(&c, Next, ""); err != nil {
				return err
			}
		}
	}
	for _, ref := range drops {
		c, err := t.change(ref)
		if err != nil {
			continue // gone already
		}
		if c.stage != Shipped {
			if err := t.moveTo(&c, Dropped, ""); err != nil {
				return err
			}
		}
	}
	return nil
}

// find is a decision as it is now.
func (s *Store) find(ctx context.Context, p *Project, ref string) (d Decision, num int64, err error) {
	if num, err = ParseRef(p, ref); err != nil {
		return d, 0, err
	}
	all, err := s.Decisions(ctx, p, "")
	if err != nil {
		return d, 0, err
	}
	at := slices.IndexFunc(all, func(d Decision) bool { return d.Ref == p.ref(num) })
	if at < 0 {
		return d, 0, ErrNotFound
	}
	return all[at], num, nil
}

// Decide is a person's answer: one of the options by its number, or, with -1, in their own words. On what was heard, -1
// without words confirms it. The answer does what the option says it does, and goes under the inputs it is about.
func (s *Store) Decide(ctx context.Context, who Actor, p *Project, ref string, option int, words string) error {
	return s.write(ctx, who, p, func(t *tx) error {
		d, _, err := s.find(ctx, p, ref)
		if err != nil {
			return err
		}
		return t.decide(&d, option, strings.TrimSpace(words))
	})
}

// Seen is a recorded choice as a person had it in sight.
type Seen struct {
	Ref    string `json:"ref"`
	Answer string `json:"answer"`
}

// Confirm says of recorded choices that they were made, all or none. One that says something else by now was not in sight.
func (s *Store) Confirm(ctx context.Context, who Actor, p *Project, all []Seen) error {
	return s.write(ctx, who, p, func(t *tx) error {
		if len(all) == 0 {
			return problem("Name what you confirm.")
		}
		var ds []Decision
		for _, one := range all {
			d, _, err := s.find(ctx, p, one.Ref)
			if err != nil {
				return err
			}
			if d.State != Heard || d.Answer != one.Answer {
				return problem("%s has changed meanwhile. Nothing was confirmed: look again.", d.Ref)
			}
			if !slices.ContainsFunc(ds, func(x Decision) bool { return x.Ref == d.Ref }) {
				ds = append(ds, d)
			}
		}
		for i := range ds {
			if err := t.decide(&ds[i], -1, ""); err != nil {
				return err
			}
		}
		return nil
	})
}

func (t *tx) decide(d *Decision, option int, words string) error {
	p := t.project
	n, err := ParseRef(p, d.Ref)
	if err != nil {
		return err
	}
	if d.State == Decided {
		return problem("%s is decided: %s", d.Ref, d.Answer)
	}
	var accepts, drops []string
	by, chosen, place := t.who.Name, "", ""
	switch {
	case d.State == Heard && option == -1 && words == "":
		words, by, place, accepts = d.Answer, d.DecidedBy, d.Place, d.Accepts
		if d.Picked >= 0 && d.Picked < len(d.Options) {
			drops, chosen = d.Options[d.Picked].Drops, d.Options[d.Picked].Is
		}
	case option >= 0 && option < len(d.Options):
		o := d.Options[option]
		accepts, drops = o.Accepts, o.Drops
		if words != "" {
			words = o.Label + ". " + words
		} else {
			words, chosen = o.Label, o.Is
		}
	case words == "":
		return problem("Choose an option, or answer in your own words.")
	}
	if err := t.exec("UPDATE decisions SET state = 'decided', answer = ?, chosen = ?, decided_by = ?, place = ?, decided_at = ? WHERE project_id = ? AND num = ? AND state <> 'decided'", words, chosen, by, place, t.now, p.ID, n); err != nil {
		return err
	}
	if err := t.apply(accepts, drops); err != nil {
		return err
	}
	if chosen == outAgain {
		if err := t.takeOut(d); err != nil {
			return err
		}
	}
	for _, r := range d.Refs { // the talk goes on from here, and an agent takes it up
		num, err := ParseRef(p, r)
		if err != nil {
			continue
		}
		if d.Reply != nil && chosen != stay {
			if err := t.waitsAgain(num); err != nil {
				return err
			}
		}
		var there bool
		if err := t.QueryRowContext(t.ctx, "SELECT EXISTS (SELECT 1 FROM inputs WHERE project_id = ?1 AND num = ?2 AND state = 'new') OR EXISTS (SELECT 1 FROM changes WHERE project_id = ?1 AND num = ?2 AND stage IN "+open+")", p.ID, num).Scan(&there); err != nil {
			return err
		} else if !there {
			continue
		}
		if t.who.Kind == Agent { // it knows, and its word is no answer to what people wrote there
			if err := t.goOn(num, HoldPerson, words); err != nil {
				return err
			}
			continue
		}
		if err := t.say(num, d.Question+"\n\n**"+words+"**", "", ""); err != nil {
			return err
		}
		if err := t.exec("UPDATE inputs SET tended = 0 WHERE project_id = ? AND num = ?", p.ID, num); err != nil {
			return err
		}
	}
	return t.note("decided", d.Ref, d.Question, words)
}

// Withdraw takes a question back, or says that what was heard was never chosen: a question that was asked here is open again
// then.
func (s *Store) Withdraw(ctx context.Context, who Actor, p *Project, ref string) (again bool, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		n, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		q, err := text(t.QueryRowContext(ctx, `UPDATE decisions SET state = 'open', answer = '', decided_by = '', place = '', decided_at = 0, accepts = '[]', picked = -1
		  WHERE project_id = ? AND num = ? AND state = 'heard' AND options <> '[]' RETURNING question`, p.ID, n))
		if err == nil {
			again = true
			return t.note("not chosen", p.ref(n), q, "")
		} else if !noRows(err) {
			return err
		}
		q, err = one(text(t.QueryRowContext(ctx, "UPDATE decisions SET state = 'withdrawn', decided_at = ? WHERE project_id = ? AND num = ? AND state IN ('open','heard') RETURNING question", t.now, p.ID, n)))
		if err != nil {
			return err
		}
		return t.note("withdrew", p.ref(n), q, "")
	})
	return again, err
}

// Settle keeps on a question that is open what a person answered to it elsewhere. With an option it does what that says.
// What accepts or gives up changes, or answers a question that a rule may answer, waits for a person where agents may not
// accept.
func (s *Store) Settle(ctx context.Context, who Actor, p *Project, ref string, option int, said Decision) (d Decision, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		var n int64
		if d, n, err = s.find(ctx, p, ref); err != nil {
			return err
		}
		switch {
		case d.Step != nil:
			return problem("%s is a step a person does on a page elsewhere, and no choice. They say there how it went; take it back with “withdraw” when it is not needed.", d.Ref)
		case d.State == Heard:
			return problem("%s has an answer already, “%s” (%s), which waits for a person. When it is not what they said, take that back with “ref” and “withdraw” and record the right one.", d.Ref, d.Answer, d.DecidedBy)
		case d.State != Asked:
			return problem("%s is not open: it is %s.", d.Ref, d.State)
		case option < -1 || option >= len(d.Options):
			return problem("%s has the options 0 to %d.", d.Ref, len(d.Options)-1)
		}
		d.Answer, d.DecidedBy, d.Place = strings.TrimSpace(said.Answer), strings.TrimSpace(said.DecidedBy), strings.TrimSpace(said.Place)
		if d.DecidedBy == "" || d.Place == "" || d.Answer == "" && option < 0 {
			return problem("Say what was chosen (answer, or the number of the option), by whom (who) and where (where: an address, or a few words).")
		}
		if len(d.Answer) > 10_000 {
			return problem("Keep it short: up to 10,000 characters.")
		}
		accepts, drops := append([]string{}, said.Accepts...), []string{}
		if d.Picked = option; option >= 0 {
			o := d.Options[option]
			accepts, drops = append(accepts, o.Accepts...), o.Drops
			if d.Answer == "" || strings.EqualFold(d.Answer, o.Label) {
				d.Answer = o.Label
			} else {
				d.Answer = o.Label + ". " + d.Answer
			}
		}
		if d.Accepts, err = t.onlyChanges(accepts); err != nil {
			return err
		}
		waits := false
		for _, ref := range d.Accepts {
			c, err := t.change(ref)
			if err != nil {
				return err
			}
			waits = waits || c.stage == Proposed
		}
		for _, ref := range drops {
			if c, err := t.change(ref); err == nil {
				waits = waits || c.stage != Shipped && c.stage != Dropped
			}
		}
		raw, _ := json.Marshal(d.Accepts)
		d.State, d.Decided = Heard, t.now
		if err := t.exec("UPDATE decisions SET state = 'heard', answer = ?, decided_by = ?, place = ?, decided_at = ?, accepts = ?, picked = ? WHERE project_id = ? AND num = ?", d.Answer, d.DecidedBy, d.Place, t.now, string(raw), option, p.ID, n); err != nil {
			return err
		}
		if err := t.note("recorded", d.Ref, d.Question, d.DecidedBy+": "+short(d.Answer)); err != nil {
			return err
		}
		if who.Kind == Agent && (d.Kind != "" || waits && !p.AgentsAccept) {
			return nil
		}
		was := d
		d.State = Decided
		return t.decide(&was, -1, "")
	})
	return d, err
}

// Tried is what a person says of a change that is out: it works, or what is wrong, which comes back as feedback.
func (s *Store) Tried(ctx context.Context, who Actor, p *Project, ref string, works bool, words string) (feedback string, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		if !works {
			feature, err := text(t.QueryRowContext(ctx, "SELECT f.slug FROM deltas d JOIN features f ON f.id = d.feature_id WHERE d.change_id = ? ORDER BY d.pos LIMIT 1", c.id))
			if err != nil && !noRows(err) {
				return err
			}
			if strings.TrimSpace(words) == "" {
				return problem("Say what is wrong.")
			}
			if feedback, err = t.addInput(who, "feedback", feature, words+"\n\n("+p.ref(c.num)+")", "", true); err != nil {
				return err
			}
		}
		if err := t.exec("UPDATE changes SET trial = '' WHERE id = ?", c.id); err != nil {
			return err
		}
		return t.note(map[bool]string{true: "tried", false: "found wrong"}[works], p.ref(c.num), c.title, words)
	})
	return feedback, err
}

// Answer is what a person says of a task that was theirs.
type Answer struct {
	// Line is the task as it stands in the checklist.
	Line  string `json:"line"`
	Works bool   `json:"works"`
	// Text is what they saw; needed when it does not work.
	Text string `json:"text"`
	// Cant says that they are not able to try it, such as without a watch; Text may say why.
	Cant bool `json:"cant"`
}

// Answer keeps what a person found: a task that works is done; one that does not goes to the agents with what is wrong
// under it, and comes in as feedback, so that somebody takes it up.
func (s *Store) Answer(ctx context.Context, who Actor, p *Project, ref string, a Answer) error {
	a.Text = strings.Join(strings.Fields(a.Text), " ")
	return s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return err
		}
		tasks, err := text(t.QueryRowContext(ctx, "SELECT tasks FROM changes WHERE id = ?", c.id))
		if err != nil {
			return err
		}
		lines := strings.Split(tasks, "\n")
		at := slices.Index(lines, a.Line)
		asks := spec.Asks(tasks)
		found := slices.IndexFunc(asks, func(x spec.Ask) bool { return x.Line == a.Line })
		if at < 0 || found < 0 {
			return problem("The tasks have changed meanwhile. Look again.")
		}
		task, verb, note := asks[found], "tried", ""
		// back gives it to the agents, with what the person said under its steps.
		back := func(said string) {
			lines[at] = spec.Hand(a.Line, "agent")
			end := at + 1
			for end < len(lines) && strings.TrimSpace(lines[end]) != "" && strings.TrimLeft(lines[end], " \t") != lines[end] && len(spec.Around(lines[end], 1, 1)) == 0 {
				end++
			}
			lines = slices.Insert(lines, end, a.Line[:len(a.Line)-len(strings.TrimLeft(a.Line, " \t"))]+"  - "+said)
		}
		switch {
		case a.Cant:
			verb = "could not try"
			why := ""
			if a.Text != "" {
				why = " (" + a.Text + ")"
			}
			back(who.Name + " cannot try this" + why + ". Check it another way, or leave it out and say so in the note.")
		case a.Works:
			lines[at] = strings.Replace(a.Line, "[ ]", "[x]", 1)
		case a.Text == "":
			return problem("Say what is wrong.")
		default:
			verb = "found wrong"
			back("Found wrong by " + who.Name + ": " + a.Text)
			feature, err := text(t.QueryRowContext(ctx, "SELECT f.slug FROM deltas d JOIN features f ON f.id = d.feature_id WHERE d.change_id = ? ORDER BY d.pos LIMIT 1", c.id))
			if err != nil && !noRows(err) {
				return err
			}
			if _, err := t.addInput(who, "feedback", feature, a.Text+"\n\nTried: "+task.Text+"\n\n("+p.ref(c.num)+")", "", true); err != nil {
				return err
			}
		}
		if err := t.exec("UPDATE changes SET tasks = ?, updated_at = ? WHERE id = ?", strings.Join(lines, "\n"), t.now, c.id); err != nil {
			return err
		}
		if !a.Works || !slices.ContainsFunc(spec.Asks(strings.Join(lines, "\n")), func(x spec.Ask) bool { return x.Lacks == "" }) {
			if err := t.goOn(c.num, HoldPerson, task.Text); err != nil {
				return err
			}
		}
		if note = strings.TrimSpace(task.Number + " " + a.Text); note == "" {
			note = task.Text
		}
		if err := t.note(verb, p.ref(c.num), c.title, note); err != nil {
			return err
		}
		return t.finished(&c, tasks)
	})
}

// Replacement is a piece of a text and what takes its place.
type Replacement struct {
	Old string `json:"old"`
	New string `json:"new"`
}

// EditRequirement alters pieces of one requirement of a change and leaves the rest as it is. A requirement that is built,
// and that the change does not touch yet, becomes one it modifies. It returns the whole text as it is now.
func (s *Store) EditRequirement(ctx context.Context, who Actor, p *Project, ref, feature, name string, edits []Replacement) (whole string, err error) {
	err = s.write(ctx, who, p, func(t *tx) error {
		c, err := t.change(ref)
		if err != nil {
			return problem("%s is no change here. What is built is altered by a change: propose one, or name one that is open.", ref)
		}
		if c.stage == Shipped || c.stage == Dropped {
			return problem("%s is %s. Make a new change.", p.ref(c.num), c.stage)
		}
		type at struct {
			id, feature int64
			slug, text  string
		}
		scan := func(r scanner) (a at, err error) { err = r.Scan(&a.id, &a.feature, &a.slug, &a.text); return }
		found, err := list(ctx, t, scan, `SELECT d.id, f.id, f.slug, d.text FROM deltas d JOIN features f ON f.id = d.feature_id
		  WHERE d.change_id = ? AND d.op IN ('add','modify') AND d.name = ? AND (? = '' OR f.slug = ?)`, c.id, name, feature, feature)
		if err == nil && len(found) == 0 {
			found, err = list(ctx, t, scan, `SELECT 0, f.id, f.slug, r.text FROM requirements r JOIN features f ON f.id = r.feature_id
			  WHERE f.project_id = ? AND r.name = ? AND (f.slug = ? OR (? = '' AND f.id IN (SELECT feature_id FROM deltas WHERE change_id = ?)))`, p.ID, name, feature, feature, c.id)
		}
		if err != nil {
			return err
		}
		if len(found) == 0 {
			return problem("Neither %s nor what is built in its features has a requirement %s. Give its exact name, and the feature's slug when the change does not touch that feature yet.", p.ref(c.num), quote(name))
		}
		if len(found) > 1 {
			return problem("Several features have a requirement %s: name the feature.", quote(name))
		}
		whole = found[0].text
		var bad Problems
		for i, e := range edits {
			switch n := strings.Count(whole, e.Old); {
			case e.Old == "":
				whole = strings.TrimRight(whole, "\n") + "\n\n" + strings.TrimSpace(e.New)
			case n != 1:
				bad = append(bad, fmt.Sprintf("edits › %d: “old” is there %d times; it has to be there exactly once, letter by letter.", i, n))
			default:
				whole = strings.Replace(whole, e.Old, e.New, 1)
			}
		}
		if len(edits) == 0 {
			bad = append(bad, "Say what to replace in “edits”.")
		}
		if bad == nil {
			for _, wrong := range spec.Problems(whole) {
				bad = append(bad, quote(name)+" "+wrong+".")
			}
		}
		if bad != nil {
			return append(bad, "The text is now:\n\n"+found[0].text)
		}
		if found[0].id != 0 {
			err = t.exec("UPDATE deltas SET text = ? WHERE id = ?", whole, found[0].id)
		} else {
			err = t.exec("INSERT INTO deltas (change_id, feature_id, pos, op, name, text) VALUES (?1, ?, (SELECT coalesce(max(pos), -1) + 1 FROM deltas WHERE change_id = ?1), 'modify', ?, ?)", c.id, found[0].feature, name, whole)
		}
		if err != nil {
			return err
		}
		if err := t.exec("UPDATE changes SET updated_at = ? WHERE id = ?", t.now, c.id); err != nil {
			return err
		}
		if err := t.indexChange(c.id); err != nil {
			return err
		}
		return t.note("edited", p.ref(c.num), c.title, name)
	})
	return whole, err
}
