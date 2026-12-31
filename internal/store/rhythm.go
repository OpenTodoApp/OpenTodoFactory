package store

import "slices"

const (
	lookKept = 9 * 86400 // seconds a look is remembered: enough to know a rhythm of a day
	lookOnce = 90        // looks closer than this are one
	lookSure = 4         // looks in step that make a rhythm
)

// nextLook says about when agents look next, from when they looked until now, or 0 when their looks have no rhythm.
//
// A schedule leaves looks at even distances. Others fall between them, when somebody sends an agent by hand; with too many
// of those, looks in step may be chance, and nothing is promised. Neither is it once a look of the schedule is overdue.
func nextLook(looks []int64, now int64) int64 {
	slices.Sort(looks)
	looks = slices.CompactFunc(looks, func(a, b int64) bool { return max(b-a, a-b) < lookOnce })
	for _, minutes := range []int64{15, 20, 30, 60, 120, 180, 240, 360, 480, 720, 1440} {
		every := minutes * 60
		slack := min(every/10, 300)
		for _, last := range slices.Backward(looks) {
			if now-last > every+slack {
				break
			}
			in, all := 1, 0
			for n := int64(1); n < lookSure; n++ {
				if slices.ContainsFunc(looks, func(at int64) bool { d := last - n*every - at; return -slack <= d && d <= slack }) {
					in++
				}
			}
			for _, at := range looks {
				if at >= last-(lookSure-1)*every-slack {
					all++
				}
			}
			if in == lookSure && all <= 2*lookSure {
				return max(last+every, now)
			}
		}
	}
	return 0
}
