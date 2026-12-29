package store

import (
	"regexp"
	"slices"
	"strings"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/spec"
)

// What does not fit between what an agent reports, the tasks and the links.
const (
	SaysFinished = "finished"    // its note says that all is done, and tasks of agents are open
	NothingLeft  = "nothingLeft" // all is done, and it is still being built without a pull request or a reason to wait
	PullLinked   = "pullLinked"  // a pull request is linked, and the task to open it is not ticked
)

// Amiss is one thing that does not fit, with the tasks it is about, by number or first words.
type Amiss struct {
	Kind  string   `json:"kind"`
	Tasks []string `json:"tasks"`
}

const doneWords = `(?:done|built|tested|finished|complete|completed|implemented|pass|passes|passed|green|archived|fatt[oaie]|finit[oaie]|costruit[oaie]|testat[oaie]|completat[oaie]|complet[oaie]|terminat[oaie]|passat[oaie]|passano|verd[ei]|archiviat[oaie])`

var (
	clauses = regexp.MustCompile(`[,;:!?\n]+|\.(?:\s|$)`)
	// claims is a part of a sentence that speaks of the whole work: "all checks passed", "it is done", "finished".
	claims = regexp.MustCompile(`^(?:now |and |ora |e )?(?:is |è )?` + doneWords + `(?: (?:and|e) ` + doneWords + `| locally| in locale)*$` +
		`|\b(?:all|every|everything|tutt[oaie]|ogni|it|this|change|work|checks|cambio|lavoro|controlli)\b.*\b` + doneWords + `\b`)
	// doubts is one that takes it back, or speaks of a part.
	doubts    = regexp.MustCompile(`\d\.\d|(?:^|\s)(?:not|never|no|cannot|almost|nearly|until|till|when|once|before|after|if|unless|first|part|half|some|most|but|except|only|to be|will|non|mai|quasi|finché|quando|appena|prima|dopo|se|parte|metà|alcun[ie]|manca|mancano|tranne|solo|ma|sarà|da)(?:\s|$)|n['’]t\b`)
	opensPull = regexp.MustCompile(`(?i)\b(?:open|create|aprire|apri|creare|crea)\b.*\b(?:pull request|PR)\b`)
)

func saysFinished(note string) bool {
	return slices.ContainsFunc(clauses.Split(strings.ToLower(note), -1), func(part string) bool {
		part = strings.TrimSpace(part)
		return claims.MatchString(part) && !doubts.MatchString(part)
	})
}

// amiss names what does not fit. It only points something out: words are guessed at, so nothing is refused for it.
func amiss(c *Change, taskList, note string) []Amiss {
	var all []Amiss
	open := spec.Open(taskList)
	waits := c.Work != nil && c.Work.Hold.Waits()
	left := slices.DeleteFunc(slices.Clone(open), func(o spec.OpenTask) bool { return waits && opensPull.MatchString(o.Text) })
	if len(left) > 0 && saysFinished(note) {
		all = append(all, Amiss{SaysFinished, names(left)})
	}
	if c.Stage != Building && c.Stage != Review {
		return all
	}
	pull := slices.ContainsFunc(c.Links, func(l Link) bool { return l.Kind == "pr" && l.State != "closed" })
	if c.Stage == Building && c.Tasks > 0 && c.Done == c.Tasks && !pull && !waits && len(c.Waits) == 0 {
		all = append(all, Amiss{NothingLeft, []string{}})
	}
	if pull {
		if left := slices.DeleteFunc(slices.Clone(open), func(o spec.OpenTask) bool { return !opensPull.MatchString(o.Text) }); len(left) > 0 {
			all = append(all, Amiss{PullLinked, names(left)})
		}
	}
	return all
}

func names(open []spec.OpenTask) []string {
	all := []string{}
	for _, o := range open {
		all = append(all, o.Name())
	}
	return all
}
