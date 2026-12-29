package tools

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"image/png"
	"math"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// maxDots is the largest picture that is drawn on, in dots: each takes four bytes of memory.
const maxDots = 40 << 20

var (
	red   = color.RGBA{0xd9, 0x2d, 0x35, 0xff}
	white = color.RGBA{0xff, 0xff, 0xff, 0xff}
)

// Marked is a picture with what a person put on it in a message, drawn in; the one that is kept stays as it is.
func (s *Set) Marked(ctx context.Context, project, message int64) (id int64, kind string, body []byte, err error) {
	m, err := s.Store.Marks(ctx, project, message)
	if err != nil {
		return 0, "", nil, err
	}
	if kind, body, err = s.Store.ImageBody(ctx, project, m.Image); err != nil {
		return 0, "", nil, err
	}
	kind, body, err = marked(kind, body, m)
	return m.Image, kind, body, err
}

var errDraw = errors.New("this picture cannot be drawn on")

func marked(kind string, body []byte, m *store.Marks) (string, []byte, error) {
	at, _, err := image.DecodeConfig(bytes.NewReader(body))
	if err != nil || at.Width*at.Height > maxDots {
		return "", nil, errDraw
	}
	from, format, err := image.Decode(bytes.NewReader(body))
	if err != nil {
		return "", nil, errDraw
	}
	to := image.NewRGBA(image.Rect(0, 0, from.Bounds().Dx(), from.Bounds().Dy()))
	if format == "webp" {
		from = brighter(from)
	}
	draw.Draw(to, to.Bounds(), image.White, image.Point{}, draw.Src) // under what is see-through
	draw.Draw(to, to.Bounds(), from, from.Bounds().Min, draw.Over)
	w, h := float64(to.Rect.Dx()), float64(to.Rect.Dy())
	size := max(10, max(w, h)/70) // of a point, from its middle to its edge
	for _, under := range []bool{true, false} {
		for _, s := range m.Strokes {
			for i := 0; i+3 < len(s); i += 2 {
				if under {
					line(to, s[i]*w, s[i+1]*h, s[i+2]*w, s[i+3]*h, size*.24, white)
				} else {
					line(to, s[i]*w, s[i+1]*h, s[i+2]*w, s[i+3]*h, size*.14, red)
				}
			}
		}
	}
	for i, p := range m.Points {
		// The whole number stays on the picture, also of a point at its edge.
		x, y := min(max(p.X*w, size), max(w-size, size)), min(max(p.Y*h, size), max(h-size, size))
		line(to, x, y, x, y, size, white)
		line(to, x, y, x, y, size*.86, red)
		number(to, i+1, x, y, size*.42)
	}
	var out bytes.Buffer
	if kind != "image/jpeg" {
		if err := (&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(&out, to); err != nil {
			return "", nil, err
		}
		if out.Len() <= maxBytes {
			return "image/png", out.Bytes(), nil
		}
		out.Reset()
	}
	err = jpeg.Encode(&out, to, &jpeg.Options{Quality: 88})
	return "image/jpeg", out.Bytes(), err
}

// brighter puts right the light of a lossy WebP: it is kept from 16 to 235, and is read as if it were from 0 to 255.
func brighter(from image.Image) image.Image {
	var y []uint8
	switch v := from.(type) {
	case *image.YCbCr:
		y = v.Y
	case *image.NYCbCrA:
		y = v.Y
	}
	for i, v := range y {
		y[i] = uint8(min(max((int(v)-16)*255+109, 0)/219, 255))
	}
	return from
}

// line draws from one place to another with round ends; from a place to itself it is a disc.
func line(to *image.RGBA, x1, y1, x2, y2, half float64, c color.RGBA) {
	dx, dy := x2-x1, y2-y1
	long := dx*dx + dy*dy
	box := image.Rect(int(min(x1, x2)-half-1), int(min(y1, y2)-half-1), int(max(x1, x2)+half+2), int(max(y1, y2)+half+2)).Intersect(to.Rect)
	for y := box.Min.Y; y < box.Max.Y; y++ {
		for x := box.Min.X; x < box.Max.X; x++ {
			px, py := float64(x)+.5-x1, float64(y)+.5-y1
			along := 0.0
			if long > 0 {
				along = min(max((px*dx+py*dy)/long, 0), 1)
			}
			in := min(half+.5-math.Hypot(px-along*dx, py-along*dy), 1)
			if in <= 0 {
				continue
			}
			o := to.PixOffset(x, y)
			for i, v := range []uint8{c.R, c.G, c.B} {
				to.Pix[o+i] = uint8(float64(to.Pix[o+i])*(1-in) + float64(v)*in + .5)
			}
		}
	}
}

// digits are drawn as on a clock: each has the lines it needs of these, in a box of 1 to 2.
var (
	bars   = [7][4]float64{{0, 0, 1, 0}, {1, 0, 1, 1}, {1, 1, 1, 2}, {0, 2, 1, 2}, {0, 1, 0, 2}, {0, 0, 0, 1}, {0, 1, 1, 1}}
	digits = [10]string{"012345", "12", "01643", "01623", "5612", "05623", "056432", "012", "0123456", "012356"}
)

func number(to *image.RGBA, n int, x, y, half float64) {
	all := []int{n}
	if n > 9 {
		all = []int{n / 10, n % 10}
	}
	wide := half * .9
	left := x - (float64(len(all))*wide+float64(len(all)-1)*half*.55)/2
	for _, d := range all {
		from := left
		if d == 1 {
			from -= wide / 2 // its lines are at the right of the box
		}
		for _, b := range digits[d] {
			l := bars[b-'0']
			line(to, from+l[0]*wide, y+(l[1]-1)*half, from+l[2]*wide, y+(l[3]-1)*half, half*.17, white)
		}
		left += wide + half*.55
	}
}
