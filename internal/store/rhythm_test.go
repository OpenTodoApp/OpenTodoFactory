package store

import (
	"testing"
	"time"
)

func TestTheRhythmOfLooks(t *testing.T) {
	const m = 60
	for _, c := range []struct {
		name  string
		looks []int64 // minutes
		now   int64
		next  int64
	}{
		{"every hour", []int64{6, 66, 127, 186}, 200, 246},
		{"every hour, and twice by hand", []int64{6, 40, 66, 126, 150, 186}, 200, 246},
		{"every hour, the last by hand", []int64{6, 66, 126, 186, 199}, 200, 246},
		{"every day", []int64{0, 1440, 2882, 4320}, 5000, 5760},
		{"three are not enough", []int64{66, 126, 186}, 200, 0},
		{"no rhythm", []int64{3, 50, 71, 160, 260}, 270, 0},
		{"a long day by hand", []int64{0, 4, 9, 16, 21, 27, 33, 38, 44, 50, 57, 61, 68, 74, 81, 88, 93, 99, 106, 111, 118, 124, 131, 137, 142, 149, 155, 162, 168, 175, 181}, 182, 0},
		{"overdue", []int64{6, 66, 126, 186}, 260, 0},
		{"never", nil, 200, 0},
	} {
		at := make([]int64, len(c.looks))
		for i, l := range c.looks {
			at[i] = l * m
		}
		if got := nextLook(at, c.now*m); got/m != c.next {
			t.Errorf("%s: %d, not %d", c.name, got/m, c.next)
		}
	}
}

func TestTheQueueSaysWhenAgentsLookNext(t *testing.T) {
	s, p, _, claude := opened(t)
	ctx := t.Context()
	start := time.Date(2027, 1, 4, 9, 6, 0, 0, time.UTC)
	for h := range 4 {
		q, err := s.Queue(ctx, p)
		if err != nil || q.Next != 0 {
			t.Fatalf("after %d looks: %+v %v", h, q, err)
		}
		s.Now = func() time.Time { return start.Add(time.Duration(h) * time.Hour) }
		if err := s.Checked(ctx, claude, p); err != nil {
			t.Fatal(err)
		}
	}
	for _, late := range []time.Duration{0, 2 * time.Hour, 48 * time.Hour} { // a look that is missed stays missed until one comes
		s.Now = func() time.Time { return start.Add(3*time.Hour + late) }
		if q, _ := s.Queue(ctx, p); q.Next != start.Add(4*time.Hour).Unix() {
			t.Fatalf("%v later: %+v", late, q)
		}
	}
	if err := s.Checked(ctx, claude, p); err != nil {
		t.Fatal(err)
	}
	if q, _ := s.Queue(ctx, p); q.Next != 0 {
		t.Fatalf("one look long after is no rhythm: %+v", q)
	}
}
