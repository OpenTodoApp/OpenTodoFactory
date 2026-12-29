package store

import (
	"strings"
	"testing"
)

const seven = "Starting from Home: I want the menu at the side. Sections can have colours.\nEvery icon explains itself on hover. The button \"check it\" repeats the link. " +
	"Links open at the side. \"It is out\" says nothing. The requirements page tires me, I cannot say it better."

func sevenPieces() []PieceIn {
	return []PieceIn{
		{Title: "The menu at the side", Words: []string{"I want the menu at the side."}},
		{Title: "Sections with colour", Words: []string{"Sections can have colours."}},
		{Title: "Icons that explain themselves", Words: []string{"Every icon explains itself  on hover."}},
		{Title: "No button that repeats the link", Words: []string{`The button "check it" repeats the link.`}},
		{Title: "Links open at the side", Words: []string{"Links open at the side."}},
		{Title: "A clear name for “It is out”", Words: []string{`"It is out" says nothing.`}},
		{Title: "Requirements one wants to read", Words: []string{"The requirements page tires me, I cannot say it better."}},
	}
}

// Seven wishes in one message: a person drops one and says yes, and six go on by themselves, linked to the message.
func TestSevenWishesInOneMessage(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	ref, err := s.HandInput(ctx, ada, p, "idea", seven, About{Tags: []string{"look"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Split(ctx, claude, p, ref, sevenPieces()); err != nil {
		t.Fatal(err)
	}
	if q, _ := s.Queue(ctx, p); len(q.Items) != 0 {
		t.Fatalf("it is a person's turn, and still in line: %+v", q.Items)
	}
	if _, err := s.SplitStep(ctx, claude, p, ref, 1, "yes", 0); err == nil {
		t.Fatal("an agent said yes to its own pieces")
	}
	if _, err := s.SplitStep(ctx, ada, p, ref, 1, "off", 2); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SplitStep(ctx, ada, p, ref, 1, "yes", 0); err == nil {
		t.Fatal("a yes to pieces that changed was taken")
	}
	if _, err := s.Split(ctx, claude, p, ref, sevenPieces()); err == nil {
		t.Fatal("an agent divided anew what a person changed")
	}
	made, err := s.SplitStep(ctx, ada, p, ref, 2, "yes", 0)
	if err != nil || len(made) != 6 {
		t.Fatal(made, err)
	}
	q, _ := s.Queue(ctx, p)
	if len(q.Items) != 6 {
		t.Fatalf("six pieces go on, not %d", len(q.Items))
	}
	for i, x := range q.Items {
		all, _ := s.Inputs(ctx, p.ID, InputFilter{Ref: made[i]})
		one := all[0]
		if x.Ref != one.Ref || one.State != "new" || one.By != ada.Name || len(one.Refs) != 1 || one.Refs[0] != ref || len(one.Tags) != 1 || one.Notes[0].Wish != "go" {
			t.Fatalf("%+v %+v", x, one)
		}
	}
	all, _ := s.Inputs(ctx, p.ID, InputFilter{Ref: ref})
	if one := all[0]; one.State != "done" || one.Split.Pieces[1].Became != "" || one.Split.Pieces[2].Became != made[1] {
		t.Fatalf("%+v", one)
	}
}

// Words left over: what belongs to no piece is seen as not taken up, and can become a piece.
func TestWordsLeftOver(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	ref, _ := s.AddInput(ctx, ada, p, "idea", seven, About{})
	got, err := s.Split(ctx, claude, p, ref, sevenPieces()[1:])
	if err != nil {
		t.Fatal(err)
	}
	const first = "Starting from Home: I want the menu at the side."
	if left := got.Left(); len(left) != 1 || left[0] != first {
		t.Fatalf("%q", left)
	}
	whole := ""
	for _, x := range got.Text {
		whole += x.Text
	}
	if whole != seven {
		t.Fatalf("the text is not whole: %q", whole)
	}
	if _, err := s.SplitStep(ctx, ada, p, ref, 1, "rest", 0); err != nil {
		t.Fatal(err)
	}
	all, _ := s.Inputs(ctx, p.ID, InputFilter{Ref: ref})
	v := all[0].Split
	if len(v.Left()) != 0 || len(v.Pieces) != 7 || v.Pieces[6].Words[0] != first {
		t.Fatalf("%+v", v)
	}
}

func TestPiecesAreCheckedAgainstTheText(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	ref, _ := s.AddInput(ctx, ada, p, "idea", "Darker at night. Larger by day.", About{})
	_, err := s.Split(ctx, claude, p, ref, []PieceIn{
		{Title: "Dark", Words: []string{"Darker at night"}},
		{Title: "", Words: []string{"Darker in winter"}},
		{Title: "Again", Words: []string{"at night"}},
		{Title: "None"},
	})
	if err == nil {
		t.Fatal("wrong pieces were taken")
	}
	for _, want := range []string{"Piece 2 needs a title", "“Darker in winter” is not in the message", "“at night” belongs to another piece", "Piece 4 needs the words"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("%q is not in %v", want, err)
		}
	}
}

func TestAPersonShapesThePieces(t *testing.T) {
	s, p, ada, claude := opened(t)
	ctx := t.Context()
	ref, _ := s.HandInput(ctx, ada, p, "idea", "Darker at night. Larger by day. And the rest is odd.", About{})
	if _, err := s.Split(ctx, claude, p, ref, []PieceIn{
		{Title: "Dark", Words: []string{"Darker at night."}},
		{Title: "Large", Words: []string{"Larger by day."}},
		{Title: "Odd", Words: []string{"the rest is odd."}, Ask: "What is odd?"},
	}); err != nil {
		t.Fatal(err)
	}
	version := 1
	step := func(do string, piece int) []string {
		t.Helper()
		made, err := s.SplitStep(ctx, ada, p, ref, version, do, piece)
		if err != nil {
			t.Fatal(do, err)
		}
		version++
		return made
	}
	now := func() Input {
		t.Helper()
		all, err := s.Inputs(ctx, p.ID, InputFilter{Ref: ref})
		if err != nil {
			t.Fatal(err)
		}
		return all[0]
	}
	if i := now(); len(i.Notes) != 2 || !strings.Contains(i.Notes[1].Text, "What is odd?") || i.Split.Open() != 2 {
		t.Fatalf("the question is not in the talk: %+v", i)
	}
	step("join", 2)
	if x := now().Split.Pieces; len(x) != 2 || len(x[0].Words) != 2 || !x[0].Divides {
		t.Fatalf("%+v", x)
	}
	step("divide", 1)
	if x := now().Split.Pieces; len(x) != 3 || x[0].Title != "Darker at night" || x[1].Words[0] != "Larger by day." || x[1].Divides {
		t.Fatalf("%+v", x)
	}
	if made := step("yes", 0); len(made) != 2 {
		t.Fatal(made)
	}
	if i := now(); i.State != "new" || i.Split.Open() != 0 {
		t.Fatalf("a piece is still to be talked about: %+v", i)
	}
	step("on", 3)
	step("yes", 0)
	if i := now(); i.State != "done" {
		t.Fatalf("%+v", i)
	}
}
