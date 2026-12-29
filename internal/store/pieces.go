package store

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// Split is an idea or feedback divided into the things its message holds.
type Split struct {
	By string `json:"by"`
	At int64  `json:"at"`
	// Version grows with every step, so that nobody changes what they did not see.
	Version int     `json:"version"`
	Pieces  []Piece `json:"pieces"`
	// Text is the whole message in order, cut where a piece begins or ends. It is made when read, never kept.
	Text []Stretch `json:"text,omitempty"`
}

// Piece is one thing to do, with the words it comes from.
type Piece struct {
	ID    int    `json:"id"`
	Title string `json:"title"`
	// State is empty, talk (not clear enough to build) or off (not wanted). Ask is what an agent wants to know.
	State string `json:"state"`
	Ask   string `json:"ask"`
	// Became is the entry it is since a person's yes.
	Became string   `json:"became"`
	Places [][2]int `json:"places"` // of its words, in bytes
	// Words and Divides, that it has more than one part, are made when read.
	Words   []string `json:"words,omitempty"`
	Divides bool     `json:"divides,omitempty"`
}

// Stretch is a part of the message; ID is its piece, 0 when it belongs to none.
type Stretch struct {
	ID   int    `json:"id"`
	Text string `json:"text"`
}

// PieceIn is a piece as an agent gives it.
type PieceIn struct {
	Title string   `json:"title"`
	Words []string `json:"words"`
	Ask   string   `json:"ask"`
}

const (
	maxPieces = 30
	maxTitle  = 120 // letters
)

func (p *Piece) open() bool { return p.State == "" && p.Became == "" }

// Open is how many pieces wait for a person's yes.
func (s *Split) Open() (n int) {
	if s != nil {
		for i := range s.Pieces {
			if s.Pieces[i].open() {
				n++
			}
		}
	}
	return n
}

// fill makes what is not kept, from the message.
func (s *Split) fill(words string) {
	type cut struct{ from, to, id int }
	var cuts []cut
	for i := range s.Pieces {
		p := &s.Pieces[i]
		p.Words = nil
		for _, at := range p.Places {
			if at[0] < 0 || at[1] > len(words) || at[0] >= at[1] {
				continue
			}
			p.Words = append(p.Words, words[at[0]:at[1]])
			cuts = append(cuts, cut{at[0], at[1], p.ID})
		}
		p.Divides = len(parts(words, p.Places)) > 1
	}
	slices.SortFunc(cuts, func(a, b cut) int { return a.from - b.from })
	s.Text = nil
	add := func(id int, text string) {
		if text = shown.ReplaceAllString(text, ""); text != "" {
			s.Text = append(s.Text, Stretch{id, text})
		}
	}
	at := 0
	for _, c := range cuts {
		add(0, words[at:max(at, c.from)])
		add(c.id, words[max(at, c.from):c.to])
		at = c.to
	}
	add(0, words[at:])
}

// Left are the stretches with words that belong to no piece.
func (s *Split) Left() (out []string) {
	for _, x := range s.Text {
		if x.ID == 0 && said(x.Text) {
			out = append(out, strings.TrimSpace(x.Text))
		}
	}
	return out
}

func said(s string) bool {
	return strings.ContainsFunc(s, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) })
}

var sentence = regexp.MustCompile(`[.!?…]+\s+|\s*\n\s*`)

// parts are what the words of a piece can be divided into: the places it has, or the sentences of its only one.
func parts(words string, places [][2]int) [][2]int {
	if len(places) != 1 {
		return places
	}
	from, to := places[0][0], places[0][1]
	var out [][2]int
	add := func(a, b int) {
		if x := words[a:b]; said(x) {
			a += len(x) - len(strings.TrimLeftFunc(x, unicode.IsSpace))
			out = append(out, [2]int{a, a + len(strings.TrimSpace(x))})
		}
	}
	at := from
	for _, m := range sentence.FindAllStringIndex(words[from:to], -1) {
		add(at, from+m[1])
		at = from + m[1]
	}
	add(at, to)
	return out
}

// places finds words in the text where no other piece has them. Spaces and line ends count as the same.
func places(text, words string, taken [][2]int) (at [2]int, there, free bool) {
	fields := strings.Fields(words)
	for i := range fields {
		fields[i] = regexp.QuoteMeta(fields[i])
	}
	re, err := regexp.Compile(strings.Join(fields, `[\s\p{Zs}]+`))
	if err != nil {
		return
	}
	for _, m := range re.FindAllStringIndex(text, -1) {
		there = true
		if !slices.ContainsFunc(taken, func(o [2]int) bool { return m[0] < o[1] && o[0] < m[1] }) {
			return [2]int{m[0], m[1]}, true, true
		}
	}
	return
}

func title(words string) string {
	s := strings.TrimRight(strings.Join(strings.Fields(words), " "), " .,;:")
	if r := []rune(s); len(r) > 80 {
		s = string(r[:79])
		if at := strings.LastIndex(s, " "); at > 40 {
			s = s[:at]
		}
		s = strings.TrimRight(s, " ,;:") + "…"
	}
	if r := []rune(s); len(r) > 0 {
		r[0] = unicode.ToUpper(r[0])
		return string(r)
	}
	return s
}

// split reads how an input is divided, nil when it is not.
func (t *tx) split(id int64) (*Split, error) {
	var raw string
	if err := t.QueryRowContext(t.ctx, "SELECT pieces FROM inputs WHERE id = ?", id).Scan(&raw); err != nil {
		return nil, err
	}
	var s *Split
	return s, json.Unmarshal([]byte(raw), &s)
}

func (t *tx) keepSplit(id int64, s *Split) error {
	if s != nil {
		s.Text = nil
		for i := range s.Pieces {
			s.Pieces[i].Words, s.Pieces[i].Divides = nil, false
		}
	}
	raw, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return t.exec("UPDATE inputs SET pieces = ? WHERE id = ?", string(raw), id)
}

// Split divides an idea or feedback into pieces, for a person to say yes to. Each has the exact words it comes from. It
// says everything that is wrong at once, and answers what waited there.
func (s *Store) Split(ctx context.Context, who Actor, p *Project, ref string, in []PieceIn) (*Split, error) {
	var made *Split
	err := s.write(ctx, who, p, func(t *tx) error {
		id, text, err := t.input(ref)
		if err != nil {
			return err
		}
		num, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		var state string
		var waits bool
		if err := t.QueryRowContext(ctx, "SELECT state, EXISTS (SELECT 1 FROM messages WHERE project_id = ?2 AND num = ?3 AND waits = 1) FROM inputs WHERE id = ?1", id, p.ID, num).Scan(&state, &waits); err != nil {
			return err
		}
		if state != "new" {
			return problem("%s is closed.", ref)
		}
		old, err := t.split(id)
		if err != nil {
			return err
		}
		if old != nil && slices.ContainsFunc(old.Pieces, func(x Piece) bool { return x.Became != "" }) {
			return problem("%s is divided, and a person said yes to pieces of it: they are entries of their own now.", ref)
		}
		if old != nil && old.Version > 1 && !waits {
			return problem("A person changed how %s is divided. Leave it to them, or write with discuss what you would do differently.", ref)
		}
		var bad Problems
		if len(in) < 2 || len(in) > maxPieces {
			bad = append(bad, fmt.Sprintf("Give 2 to %d pieces. One wish needs none: go on with the entry itself.", maxPieces))
		}
		made = &Split{By: who.Name, At: t.now, Version: 1}
		var taken [][2]int
		var asks []string
		for i, x := range in {
			one := Piece{ID: i + 1, Title: strings.Join(strings.Fields(x.Title), " "), Ask: strings.TrimSpace(x.Ask), Places: [][2]int{}}
			if n := len([]rune(one.Title)); n == 0 || n > maxTitle {
				bad = append(bad, fmt.Sprintf("Piece %d needs a title of up to %d letters.", i+1, maxTitle))
			}
			if len(one.Ask) > maxWords {
				bad = append(bad, fmt.Sprintf("What you ask about piece %d has up to %d characters.", i+1, maxWords))
			}
			if one.Ask != "" {
				one.State = "talk"
				asks = append(asks, "**"+one.Title+"**: "+one.Ask)
			}
			if len(x.Words) == 0 {
				bad = append(bad, fmt.Sprintf("Piece %d needs the words of the message it comes from.", i+1))
			}
			for _, w := range x.Words {
				if !said(w) {
					bad = append(bad, fmt.Sprintf("Piece %d has words that say nothing: %q.", i+1, w))
					continue
				}
				at, there, free := places(text, w, taken)
				switch {
				case !there:
					bad = append(bad, fmt.Sprintf("Piece %d: “%s” is not in the message. Copy the words as they are written there, each stretch by itself.", i+1, short(w)))
				case !free:
					bad = append(bad, fmt.Sprintf("Piece %d: “%s” belongs to another piece already. Every word belongs to one.", i+1, short(w)))
				default:
					taken = append(taken, at)
					one.Places = append(one.Places, at)
				}
			}
			slices.SortFunc(one.Places, func(a, b [2]int) int { return a[0] - b[0] })
			made.Pieces = append(made.Pieces, one)
		}
		if len(bad) > 0 {
			return bad
		}
		if err := t.keepSplit(id, made); err != nil {
			return err
		}
		if len(asks) > 0 {
			err = t.say(num, strings.Join(asks, "\n\n"), "", "")
		} else {
			err = t.exec("UPDATE messages SET waits = 0 WHERE project_id = ? AND num = ? AND waits = 1 AND marks = 'null'", p.ID, num)
		}
		if err != nil {
			return err
		}
		made.fill(text)
		return t.note("split", p.ref(num), short(text), "")
	})
	return made, err
}

// SplitStep is one step of a person on the pieces of an input: join (with the open one above), divide, talk, off, on,
// rest (a piece of the words left over), whole (no pieces) or yes. Yes makes an entry of its own of each piece that is
// open, handed to the agents, and answers with their numbers.
func (s *Store) SplitStep(ctx context.Context, who Actor, p *Project, ref string, version int, do string, piece int) (made []string, err error) {
	if who.Kind != Human {
		return nil, problem("Only a person decides about the pieces.")
	}
	err = s.write(ctx, who, p, func(t *tx) error {
		id, text, err := t.input(ref)
		if err != nil {
			return err
		}
		num, err := ParseRef(p, ref)
		if err != nil {
			return err
		}
		v, err := t.split(id)
		if err != nil {
			return err
		}
		if v == nil || v.Version != version {
			return problem("The pieces changed in the meantime. Look at them again.")
		}
		var state string
		if err := t.QueryRowContext(ctx, "SELECT state FROM inputs WHERE id = ?", id).Scan(&state); err != nil {
			return err
		}
		if state != "new" {
			return problem("%s is closed. Open it again first.", ref)
		}
		v.Version++
		last := 0
		for _, x := range v.Pieces {
			last = max(last, x.ID)
		}
		at := slices.IndexFunc(v.Pieces, func(x Piece) bool { return x.ID == piece })
		if slices.Contains([]string{"join", "divide", "talk", "off", "on"}, do) && (at < 0 || v.Pieces[at].Became != "") {
			return problem("There is no such piece to change.")
		}
		switch do {
		case "join":
			if at == 0 || !v.Pieces[at].open() || !v.Pieces[at-1].open() {
				return problem("Only two pieces that are to be built can be joined.")
			}
			up := &v.Pieces[at-1]
			up.Places = append(up.Places, v.Pieces[at].Places...)
			slices.SortFunc(up.Places, func(a, b [2]int) int { return a[0] - b[0] })
			v.Pieces = slices.Delete(v.Pieces, at, at+1)
		case "divide":
			all := parts(text, v.Pieces[at].Places)
			if len(all) < 2 || len(v.Pieces)+len(all)-1 > maxPieces {
				return problem("It cannot be divided further.")
			}
			var out []Piece
			for _, x := range all {
				last++
				out = append(out, Piece{ID: last, Title: title(text[x[0]:x[1]]), Places: [][2]int{x}})
			}
			v.Pieces = slices.Replace(v.Pieces, at, at+1, out...)
		case "talk", "off":
			v.Pieces[at].State = do
		case "on":
			v.Pieces[at].State = ""
		case "rest":
			v.fill(text)
			from, rest := 0, Piece{ID: last + 1}
			var taken [][2]int
			for _, x := range v.Pieces {
				taken = append(taken, x.Places...)
			}
			slices.SortFunc(taken, func(a, b [2]int) int { return a[0] - b[0] })
			for _, x := range append(taken, [2]int{len(text), len(text)}) {
				if w := text[from:max(from, x[0])]; said(shown.ReplaceAllString(w, "")) {
					a := from + len(w) - len(strings.TrimLeftFunc(w, unicode.IsSpace))
					rest.Places = append(rest.Places, [2]int{a, a + len(strings.TrimSpace(w))})
				}
				from = x[1]
			}
			if len(rest.Places) == 0 || len(v.Pieces) >= maxPieces {
				return problem("No words are left over.")
			}
			rest.Title = title(shown.ReplaceAllString(text[rest.Places[0][0]:rest.Places[0][1]], ""))
			v.Pieces = append(v.Pieces, rest)
		case "whole":
			if slices.ContainsFunc(v.Pieces, func(x Piece) bool { return x.Became != "" }) {
				return problem("Pieces of it are entries of their own already.")
			}
			return t.keepSplit(id, nil)
		case "yes":
			if v.Open() == 0 {
				return problem("There is no piece to build.")
			}
			if made, err = t.takePieces(id, p.ref(num), text, v); err != nil {
				return err
			}
			// What a person wants to talk about, and no agent asked anything yet, is looked into.
			if slices.ContainsFunc(v.Pieces, func(x Piece) bool { return x.State == "talk" && x.Ask == "" }) {
				if err := t.say(num, "", "look", ""); err != nil {
					return err
				}
			}
		default:
			return problem("There is no such step.")
		}
		if err := t.keepSplit(id, v); err != nil {
			return err
		}
		var became []string
		for _, x := range v.Pieces {
			if x.open() || x.State == "talk" && x.Became == "" {
				return nil
			}
			if x.Became != "" {
				became = append(became, x.Became)
			}
		}
		if len(became) == 0 {
			return nil
		}
		return t.closeInput(ref, "done", strings.Join(became, ", "))
	})
	return made, err
}

// takePieces makes an entry of its own of each open piece, in the words of who wrote the message, and hands them over.
func (t *tx) takePieces(id int64, ref, text string, v *Split) (made []string, err error) {
	var by Actor
	var kind, feature, tags string
	if err := t.QueryRowContext(t.ctx, "SELECT i.by, i.by_kind, i.kind, coalesce(f.slug, ''), i.tags FROM inputs i LEFT JOIN features f ON f.id = i.feature_id WHERE i.id = ?", id).Scan(&by.Name, &by.Kind, &kind, &feature, &tags); err != nil {
		return nil, err
	}
	about := About{Feature: feature, Refs: []string{ref}}
	if err := json.Unmarshal([]byte(tags), &about.Tags); err != nil {
		return nil, err
	}
	for i := range v.Pieces {
		p := &v.Pieces[i]
		if !p.open() {
			continue
		}
		words := p.Title
		for _, at := range p.Places {
			words += "\n\n" + text[at[0]:at[1]]
		}
		if p.Became, err = t.addInput(by, kind, feature, words, "", true); err != nil {
			return nil, err
		}
		if err := t.setAbout(p.Became, about); err != nil {
			return nil, err
		}
		made = append(made, p.Became)
	}
	return made, t.discuss(made, "", "go", nil)
}
