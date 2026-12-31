package store

import "context"

// Thing is an idea, feedback or a change with the last that happened to it.
type Thing struct {
	Event int64  `json:"event"` // of its last event: where the page before this one begins
	Ref   string `json:"ref"`
	Kind  string `json:"kind"`  // idea, feedback or change
	Title string `json:"title"` // of an input: how its text begins
	Stage string `json:"stage"` // of a change
	At    int64  `json:"at"`
}

// things is each open input and each change once, by its last event that is news: an edit is none. An input that became
// a change is seen in the change. ?1 is the project.
const things = `WITH last AS (SELECT ref, max(id) AS id, max(at) AS at FROM events WHERE project_id = ?1 AND verb <> 'edited' GROUP BY ref),
  things AS (
    SELECT l.id, l.ref, 'change' AS kind, c.title, c.stage, l.at FROM changes c JOIN projects p ON p.id = c.project_id JOIN last l ON l.ref = p.key || '-' || c.num
      WHERE c.project_id = ?1 AND c.stage <> 'dropped'
    UNION ALL
    SELECT l.id, l.ref, i.kind, substr(i.text, 1, 600), '', l.at FROM inputs i JOIN projects p ON p.id = i.project_id JOIN last l ON l.ref = p.key || '-' || i.num
      WHERE i.project_id = ?1 AND i.state = 'new' AND NOT EXISTS (SELECT 1 FROM input_changes x WHERE x.input_id = i.id))
  SELECT id, ref, kind, title, stage, at FROM things `

func scanThing(r scanner) (t Thing, err error) {
	err = r.Scan(&t.Event, &t.Ref, &t.Kind, &t.Title, &t.Stage, &t.At)
	return
}

// Latest is each thing once, the last touched first; before is the event the page before ended with.
func (s *Store) Latest(ctx context.Context, project, before int64, limit int) ([]Thing, error) {
	return list(ctx, s.rd, scanThing, things+"WHERE ?2 = 0 OR id < ?2 ORDER BY id DESC LIMIT ?3", project, before, limit)
}

// Flow is what came in and what went out since a moment, each with the newest of it.
type Flow struct {
	Came    int    `json:"came"`
	Newest  string `json:"newest"` // how the text of the newest input begins
	Out     int    `json:"out"`
	Shipped string `json:"shipped"` // the title of the last change that shipped
}

// Flow counts what came in and what was released since a moment.
func (s *Store) Flow(ctx context.Context, project, since int64) (f Flow, err error) {
	err = s.rd.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM inputs WHERE project_id = ?1 AND created_at >= ?2),
	  coalesce((SELECT substr(text, 1, 600) FROM inputs WHERE project_id = ?1 AND created_at >= ?2 ORDER BY id DESC LIMIT 1), ''),
	  (SELECT count(*) FROM changes WHERE project_id = ?1 AND stage = 'shipped' AND shipped_at >= ?2),
	  coalesce((SELECT title FROM changes WHERE project_id = ?1 AND stage = 'shipped' AND shipped_at >= ?2 ORDER BY shipped_at DESC, id DESC LIMIT 1), '')`,
		project, since).Scan(&f.Came, &f.Newest, &f.Out, &f.Shipped)
	return f, err
}

// Run is the time somebody was at work on a change.
type Run struct {
	Ref     string `json:"ref"`
	Title   string `json:"title"`
	Who     string `json:"who"`
	Started int64  `json:"started"`
	Beat    int64  `json:"beat"`  // the last they said
	Ended   int64  `json:"ended"` // 0 while they are on it; what is built and waits ended when it began to
}

const runEnd = "iif(r.ended_at = 0 AND r.hold <> '', json_extract(r.hold, '$.since'), r.ended_at)"

// Runs is who is at work and who was since a moment, the first to begin first.
func (s *Store) Runs(ctx context.Context, project, since int64) ([]Run, error) {
	return list(ctx, s.rd, func(r scanner) (x Run, err error) {
		err = r.Scan(&x.Ref, &x.Title, &x.Who, &x.Started, &x.Beat, &x.Ended)
		return
	}, `SELECT p.key || '-' || c.num, c.title, r.who, r.started_at, r.beat_at, `+runEnd+`
	  FROM runs r JOIN changes c ON c.id = r.change_id JOIN projects p ON p.id = c.project_id
	  WHERE c.project_id = ?1 AND (`+runEnd+` = 0 OR `+runEnd+` >= ?2) ORDER BY r.started_at, r.id`, project, since)
}
