// Package store keeps everything Factory knows in one SQLite file. Every write goes through Store.write, which notes who
// did what and tells the pages that are open.
package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite" // the "sqlite" driver
)

var (
	// ErrNotFound says that there is no such row.
	ErrNotFound = errors.New("not found")
	// ErrTaken says that a name or an address is in use.
	ErrTaken = errors.New("taken")
)

// Problems are what keeps a write from being done, in words an agent or a person can act on. Nothing was written.
type Problems []string

func (p Problems) Error() string { return "Nothing was written:\n- " + strings.Join(p, "\n- ") }

func problem(format string, a ...any) error { return Problems{fmt.Sprintf(format, a...)} }

// Kinds of actor.
const (
	Human  = "human"
	Agent  = "agent"
	System = "system"
)

// Actor is who does something: a person in the app, an agent with a person's token, or the server itself.
type Actor struct {
	UserID int64
	Name   string
	Kind   string
}

// Store is safe for use by several goroutines.
type Store struct {
	// db is the one writer; rd are query-only connections that read a consistent snapshot meanwhile (as in OpenTodo).
	db, rd *sql.DB
	dir    string
	// Now is the clock.
	Now func() time.Time
	// Changed is told of the project every committed write touched.
	Changed func(project int64)
}

// migrations run in order, once each. Add after the last one on main; never change one that is there.
var migrations = []string{`
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','member')), created_at INTEGER NOT NULL) STRICT;
CREATE TABLE sessions (
  hash BLOB PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER NOT NULL) STRICT;
CREATE TABLE invites (
  hash BLOB PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, role TEXT NOT NULL,
  made_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, until INTEGER NOT NULL) STRICT;
CREATE TABLE tokens (
  id INTEGER PRIMARY KEY, hash BLOB NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, read_only INTEGER NOT NULL DEFAULT 0, client TEXT NOT NULL DEFAULT '', -- an OAuth client's id
  created_at INTEGER NOT NULL, used_at INTEGER NOT NULL DEFAULT 0, until INTEGER NOT NULL DEFAULT 0,
  refresh BLOB UNIQUE, refresh_until INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE TABLE oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
CREATE TABLE oauth_codes (
  hash BLOB PRIMARY KEY, client TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect TEXT NOT NULL, challenge TEXT NOT NULL, read_only INTEGER NOT NULL, until INTEGER NOT NULL) STRICT;
CREATE TABLE projects (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '', guide TEXT NOT NULL DEFAULT '', hue TEXT NOT NULL DEFAULT 'teal',
  repo TEXT NOT NULL DEFAULT '', agents_accept INTEGER NOT NULL DEFAULT 0, ship_on_merge INTEGER NOT NULL DEFAULT 1,
  issues TEXT NOT NULL DEFAULT 'off' CHECK (issues IN ('off','trusted','all')), trusted TEXT NOT NULL DEFAULT '',
  auto TEXT NOT NULL DEFAULT 'off' CHECK (auto IN ('off','discuss','propose')),
  synced_at INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL) STRICT;
CREATE TABLE members (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','editor','viewer')), PRIMARY KEY (project_id, user_id)) STRICT, WITHOUT ROWID;
CREATE TABLE features (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  slug TEXT NOT NULL, title TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (project_id, slug)) STRICT;
CREATE TABLE requirements ( -- what is built; what is planned is in the changes
  id INTEGER PRIMARY KEY, feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, evidence TEXT NOT NULL DEFAULT '',
  UNIQUE (feature_id, name)) STRICT;
CREATE TABLE changes (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  num INTEGER NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', design TEXT NOT NULL DEFAULT '',
  tasks TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0, rank REAL NOT NULL,
  origin TEXT NOT NULL DEFAULT '', by TEXT NOT NULL, by_kind TEXT NOT NULL, created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, shipped_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (project_id, num), UNIQUE (project_id, slug)) STRICT;
CREATE INDEX changes_stage ON changes(project_id, stage, rank);
CREATE TABLE deltas (
  id INTEGER PRIMARY KEY, change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  op TEXT NOT NULL, name TEXT NOT NULL, new_name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '') STRICT;
CREATE INDEX deltas_change ON deltas(change_id);
CREATE INDEX deltas_feature ON deltas(feature_id);
CREATE TABLE tests (
  id INTEGER PRIMARY KEY, feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE,
  requirement TEXT NOT NULL, scenario TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '',
  ref TEXT NOT NULL DEFAULT '', -- where it is: path::name
  state TEXT NOT NULL CHECK (state IN ('planned','written','passing','failing')), updated_at INTEGER NOT NULL) STRICT;
CREATE INDEX tests_feature ON tests(feature_id);
CREATE TABLE waits (
  change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  on_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE, PRIMARY KEY (change_id, on_id)) STRICT, WITHOUT ROWID;
CREATE TABLE links (
  id INTEGER PRIMARY KEY, change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
  UNIQUE (change_id, url)) STRICT;
CREATE TABLE runs ( -- an agent or a person at work on a change
  id INTEGER PRIMARY KEY, change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  who TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', started_at INTEGER NOT NULL, beat_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX runs_change ON runs(change_id, ended_at);
CREATE TABLE inputs ( -- what people say, as they said it: ideas, and feedback on a feature
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, num INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('idea','feedback')), feature_id INTEGER REFERENCES features(id) ON DELETE SET NULL,
  text TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','done','dismissed')),
  outcome TEXT NOT NULL DEFAULT '', by TEXT NOT NULL, by_kind TEXT NOT NULL, created_at INTEGER NOT NULL,
  closed_at INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT '', -- the address of the issue it was
  trust INTEGER NOT NULL DEFAULT 1, -- 0: a stranger wrote it, and nobody let it in
  tended INTEGER NOT NULL DEFAULT 0, UNIQUE (project_id, num)) STRICT;
CREATE UNIQUE INDEX inputs_source ON inputs(project_id, source) WHERE source <> '';
CREATE TABLE notes ( -- the talk about an input
  id INTEGER PRIMARY KEY, input_id INTEGER NOT NULL REFERENCES inputs(id) ON DELETE CASCADE,
  by TEXT NOT NULL, by_kind TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL) STRICT;
CREATE INDEX notes_input ON notes(input_id);
CREATE TABLE input_changes (
  input_id INTEGER NOT NULL REFERENCES inputs(id) ON DELETE CASCADE,
  change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE, PRIMARY KEY (input_id, change_id)) STRICT, WITHOUT ROWID;
CREATE TABLE findings (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, num INTEGER NOT NULL,
  kind TEXT NOT NULL, severity TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  refs TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','resolved','dismissed')),
  outcome TEXT NOT NULL DEFAULT '', print TEXT NOT NULL DEFAULT '', -- of the server's own checks: the same thing is found once
  by TEXT NOT NULL, by_kind TEXT NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (project_id, num)) STRICT;
CREATE UNIQUE INDEX findings_print ON findings(project_id, print) WHERE print <> '';
CREATE TABLE docs (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, slug TEXT NOT NULL,
  title TEXT NOT NULL, section TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', features TEXT NOT NULL DEFAULT '[]',
  origin TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, UNIQUE (project_id, slug)) STRICT;
CREATE TABLE revisions ( -- a feature as it was before a write changed it
  id INTEGER PRIMARY KEY, feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE, rev INTEGER NOT NULL,
  body TEXT NOT NULL, by TEXT NOT NULL, by_kind TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX revisions_feature ON revisions(feature_id, rev);
CREATE TABLE events (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, at INTEGER NOT NULL,
  by TEXT NOT NULL, by_kind TEXT NOT NULL, verb TEXT NOT NULL, ref TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '') STRICT;
CREATE INDEX events_project ON events(project_id, id);
CREATE INDEX events_ref ON events(project_id, ref, id);
CREATE TABLE found (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, ref TEXT NOT NULL, part TEXT NOT NULL) STRICT;
CREATE INDEX found_ref ON found(project_id, kind, ref);
CREATE VIRTUAL TABLE words USING fts5(title, body, tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER found_delete AFTER DELETE ON found BEGIN DELETE FROM words WHERE rowid = old.id; END;
`, `
ALTER TABLE changes ADD COLUMN summary TEXT NOT NULL DEFAULT ''; -- what changes for who uses the product, in plain words
ALTER TABLE changes ADD COLUMN trial TEXT NOT NULL DEFAULT ''; -- what a person still has to try, though it is out
ALTER TABLE projects ADD COLUMN after_merge TEXT NOT NULL DEFAULT 'shipped' CHECK (after_merge IN ('stay','release','shipped'));
UPDATE projects SET after_merge = 'stay' WHERE ship_on_merge = 0;
ALTER TABLE projects DROP COLUMN ship_on_merge;
CREATE TABLE decisions ( -- a question for a person, with its answer; or a choice made elsewhere
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, num INTEGER NOT NULL,
  question TEXT NOT NULL, context TEXT NOT NULL DEFAULT '', options TEXT NOT NULL DEFAULT '[]', recommended INTEGER NOT NULL DEFAULT -1,
  reason TEXT NOT NULL DEFAULT '', refs TEXT NOT NULL DEFAULT '[]', accepts TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL CHECK (state IN ('open','heard','decided','withdrawn')), answer TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', decided_at INTEGER NOT NULL DEFAULT 0,
  by TEXT NOT NULL, by_kind TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (project_id, num)) STRICT;
CREATE INDEX decisions_state ON decisions(project_id, state);
CREATE TABLE images (
  id INTEGER PRIMARY KEY AUTOINCREMENT, -- never one that was: browsers keep pictures
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ref TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '' CHECK (kind IN ('','before','after','variant')), label TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, body BLOB NOT NULL, by TEXT NOT NULL, by_kind TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
CREATE INDEX images_ref ON images(project_id, ref);
`, `
ALTER TABLE changes ADD COLUMN base TEXT NOT NULL DEFAULT '{}'; -- prints of what the repository said when it was last read
`, `
CREATE TABLE messages ( -- the talk under an input or a change; num is the number of either
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, num INTEGER NOT NULL,
  by TEXT NOT NULL, by_kind TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL,
  wish TEXT NOT NULL DEFAULT '' CHECK (wish IN ('','go','look','note')), -- what the person pressed: build it, look into it first, no agent needed
  was TEXT NOT NULL DEFAULT '', -- the stage of the change before it was handed over
  waits INTEGER NOT NULL DEFAULT 0, -- a person wrote it, and no agent answered yet
  read_at INTEGER NOT NULL DEFAULT 0, read_by TEXT NOT NULL DEFAULT '') STRICT;
INSERT INTO messages (project_id, num, by, by_kind, at, text, waits)
  SELECT i.project_id, i.num, n.by, n.by_kind, n.at, n.text, n.by_kind = 'human' AND i.state = 'new' AND NOT EXISTS (SELECT 1 FROM notes o WHERE o.input_id = n.input_id AND o.id > n.id AND o.by_kind = 'agent')
  FROM notes n JOIN inputs i ON i.id = n.input_id ORDER BY n.id;
DROP TABLE notes;
CREATE INDEX messages_num ON messages(project_id, num);
CREATE INDEX messages_waits ON messages(project_id) WHERE waits = 1;
ALTER TABLE projects ADD COLUMN starts INTEGER NOT NULL DEFAULT 1; -- agents take what is accepted without being asked for it
ALTER TABLE projects ADD COLUMN at_once INTEGER NOT NULL DEFAULT 0; -- how many changes agents build at the same time; 0 is no limit
UPDATE inputs SET trust = 1, kind = 'feedback' WHERE by = '@github-actions[bot]';
ALTER TABLE projects ADD COLUMN checked_at INTEGER NOT NULL DEFAULT 0; -- when an agent last asked what waits
ALTER TABLE projects ADD COLUMN checked_by TEXT NOT NULL DEFAULT '';
`, `
ALTER TABLE projects ADD COLUMN agents_merge INTEGER NOT NULL DEFAULT 0; -- agents merge what was accepted, once its checks pass
`, `
ALTER TABLE changes ADD COLUMN words_only INTEGER NOT NULL DEFAULT 0; -- corrects how built requirements read; the product stays as it is
`, `
ALTER TABLE inputs ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE inputs ADD COLUMN refs TEXT NOT NULL DEFAULT '[]'; -- other entries it is linked to
ALTER TABLE inputs ADD COLUMN links TEXT NOT NULL DEFAULT '[]'; -- addresses of pages elsewhere
`, `
ALTER TABLE changes ADD COLUMN repo_tasks TEXT NOT NULL DEFAULT ''; -- the checklist as the repository had it when it was last read
`, `
ALTER TABLE changes ADD COLUMN check_code INTEGER NOT NULL DEFAULT 0; -- a person wants to look at the code before it is merged
`, `
ALTER TABLE runs ADD COLUMN hold TEXT NOT NULL DEFAULT ''; -- why what is built waits, and where it is, as JSON
ALTER TABLE runs ADD COLUMN over_at INTEGER NOT NULL DEFAULT 0; -- when what it waited for was there
`, `
ALTER TABLE projects ADD COLUMN closed_why TEXT NOT NULL DEFAULT ''; -- why nothing goes to the main branch now, empty while it is open
ALTER TABLE projects ADD COLUMN closed_by TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN closed_at INTEGER NOT NULL DEFAULT 0;
`, `
CREATE TABLE rules ( -- questions of a kind that are answered without asking a person
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, kind TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '', -- whose reports it is about
  switched_on INTEGER NOT NULL DEFAULT 0, by TEXT NOT NULL, made_from TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
  made INTEGER NOT NULL DEFAULT 0, -- 0 when a person only said that they want none
  PRIMARY KEY (project_id, kind)) STRICT;
ALTER TABLE decisions ADD COLUMN kind TEXT NOT NULL DEFAULT ''; -- of question, when a rule can answer it
ALTER TABLE decisions ADD COLUMN chosen TEXT NOT NULL DEFAULT ''; -- which answer of that kind was given
ALTER TABLE decisions ADD COLUMN ruled INTEGER NOT NULL DEFAULT 0; -- a rule answered it
ALTER TABLE decisions ADD COLUMN undone_at INTEGER NOT NULL DEFAULT 0; -- when a person took back what the rule decided
`, `
ALTER TABLE messages ADD COLUMN marks TEXT NOT NULL DEFAULT 'null'; -- places on a picture it is about, or the answers to them, as JSON
`, `
ALTER TABLE inputs ADD COLUMN pieces TEXT NOT NULL DEFAULT 'null'; -- what its message is divided into, as JSON
`, `
ALTER TABLE messages ADD COLUMN points TEXT NOT NULL DEFAULT ''; -- what an agent understood, one by one, as JSON
`, `
CREATE TABLE looks ( -- when agents asked what waits, of the last days, to know when they usually do
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  at INTEGER NOT NULL, PRIMARY KEY (project_id, at)) STRICT, WITHOUT ROWID;
`, `
ALTER TABLE decisions ADD COLUMN takes TEXT NOT NULL DEFAULT ''; -- what answering takes of the person, when the agent said it
CREATE TABLE answers ( -- the last answer of each person that they can take back, and what it changed, as JSON
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL, refs TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (project_id, user_id)) STRICT;
`, `
ALTER TABLE rules ADD COLUMN excepts TEXT NOT NULL DEFAULT '[]'; -- of those the server can check
ALTER TABLE decisions ADD COLUMN reply TEXT NOT NULL DEFAULT ''; -- what whoever reported it said after a rule had answered
`, `
-- What agents merged without asking was not kept when a task was left for after the merge. It is known since the settings of
-- the project were last saved: since then they are as they are now.
CREATE TEMP TABLE merged AS
  SELECT c.project_id, c.num, c.title, p.key || '-' || c.num AS ref, iif(c.shipped_at > 0, c.shipped_at, c.updated_at) AS at,
    p.seq + row_number() OVER (PARTITION BY c.project_id ORDER BY iif(c.shipped_at > 0, c.shipped_at, c.updated_at), c.num) AS seq,
    coalesce((SELECT by FROM rules WHERE project_id = p.id AND kind = 'merge'), '') AS by
  FROM changes c JOIN projects p ON p.id = c.project_id
  WHERE p.agents_merge = 1 AND c.check_code = 0 AND c.words_only = 0 AND c.stage NOT IN ('proposed','dropped')
    AND EXISTS (SELECT 1 FROM links WHERE change_id = c.id AND kind = 'pr' AND state = 'merged') AND EXISTS (SELECT 1 FROM runs WHERE change_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM decisions d, json_each(d.refs) WHERE d.project_id = p.id AND d.kind = 'merge' AND value = p.key || '-' || c.num)
    AND iif(c.shipped_at > 0, c.shipped_at, c.updated_at) > (SELECT coalesce(max(at), p.created_at) FROM events WHERE project_id = p.id AND verb IN ('project','rule on','rule off'));
INSERT INTO decisions (project_id, num, question, options, recommended, refs, state, answer, decided_by, place, decided_at, by, by_kind, created_at, kind, chosen, ruled)
  SELECT project_id, seq, title, '[{"label":"Merge it","effect":"An agent merges it once its checks pass.","is":"merge"}]', 0, json_array(ref), 'decided', 'Merge it', by,
    'When the checks of a change pass: merge it without asking.', at, 'Factory', 'system', at, 'merge', 'merge', 1 FROM merged;
UPDATE projects SET seq = (SELECT max(seq) FROM merged WHERE project_id = projects.id) WHERE id IN (SELECT project_id FROM merged);
DROP TABLE merged;
`, `
ALTER TABLE messages ADD COLUMN calm INTEGER NOT NULL DEFAULT 0; -- an agent said that nothing is needed from the person
UPDATE messages SET calm = 1 WHERE by_kind = 'agent' AND text LIKE 'nothing needed from you%';
`, `
ALTER TABLE decisions ADD COLUMN step TEXT NOT NULL DEFAULT ''; -- what only a person can do, with its pages, as JSON
`, `
ALTER TABLE decisions ADD COLUMN picked INTEGER NOT NULL DEFAULT -1; -- the answer that a person is said to have chosen elsewhere
`}

// Open opens the database of a data folder, making both when they are not there.
func Open(ctx context.Context, dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	file := "file:" + (&url.URL{Path: filepath.Join(dir, "factory.db")}).EscapedPath()
	pragmas := "?_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)"
	db, err := sql.Open("sqlite", file+pragmas+"&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{db: db, dir: dir, Now: time.Now, Changed: func(int64) {}}
	if err := s.migrate(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("open the database: %w", err)
	}
	if s.rd, err = sql.Open("sqlite", file+pragmas+"&_pragma=query_only(1)"); err != nil {
		_ = db.Close()
		return nil, err
	}
	s.rd.SetMaxOpenConns(8)
	return s, nil
}

func (s *Store) migrate(ctx context.Context) error {
	var at int
	if err := s.db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&at); err != nil {
		return err
	}
	if at > len(migrations) {
		return fmt.Errorf("the data is from a newer version (%d, this one knows %d)", at, len(migrations))
	}
	for i := at; i < len(migrations); i++ {
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, migrations[i])
		if err == nil {
			_, err = tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", i+1))
		}
		if err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// Close closes the database.
func (s *Store) Close() error { return errors.Join(s.rd.Close(), s.db.Close()) }

// Ping says whether the data can be read.
func (s *Store) Ping(ctx context.Context) error { return s.rd.PingContext(ctx) }

// Backup writes a consistent copy of the database to a new file.
func (s *Store) Backup(ctx context.Context, to string) error {
	_, err := s.db.ExecContext(ctx, "VACUUM INTO ?", to)
	return err
}

// Setting is a value of the server's own, "" when unset.
func (s *Store) Setting(ctx context.Context, name string) (string, error) {
	var v string
	err := s.rd.QueryRowContext(ctx, "SELECT value FROM settings WHERE name = ?", name).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

// SetSetting keeps a value of the server's own.
func (s *Store) SetSetting(ctx context.Context, name, value string) error {
	_, err := s.db.ExecContext(ctx, "INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", name, value)
	return err
}

type querier interface {
	QueryContext(ctx context.Context, q string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, q string, args ...any) *sql.Row
}

type scanner interface{ Scan(...any) error }

func list[T any](ctx context.Context, q querier, scan func(scanner) (T, error), query string, args ...any) ([]T, error) {
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	all := []T{}
	for rows.Next() {
		one, err := scan(rows)
		if err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return all, rows.Err()
}

func one[T any](v T, err error) (T, error) {
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return v, err
}

func text(r scanner) (string, error) {
	var v string
	err := r.Scan(&v)
	return v, err
}

// tx is a write under way in one project.
type tx struct {
	*sql.Tx
	ctx     context.Context
	who     Actor
	project *Project
	now     int64
	// touched are the features whose words the search has to read again.
	touched map[int64]bool
}

func (t *tx) exec(q string, args ...any) error {
	_, err := t.ExecContext(t.ctx, q, args...)
	return err
}

func (t *tx) insert(q string, args ...any) (int64, error) {
	r, err := t.ExecContext(t.ctx, q, args...)
	if err != nil {
		return 0, err
	}
	return r.LastInsertId()
}

// next is the next number of the project; ideas, changes and findings share the count, so that a number names one thing.
func (t *tx) next() (n int64, err error) {
	err = t.QueryRowContext(t.ctx, "UPDATE projects SET seq = seq + 1 WHERE id = ? RETURNING seq", t.project.ID).Scan(&n)
	return n, err
}

// note says in the project's history what was done.
func (t *tx) note(verb, ref, title, note string) error {
	return t.exec("INSERT INTO events (project_id, at, by, by_kind, verb, ref, title, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		t.project.ID, t.now, t.who.Name, t.who.Kind, verb, ref, title, note)
}

// write does one change to a project, whole or not at all.
func (s *Store) write(ctx context.Context, who Actor, p *Project, do func(*tx) error) error {
	raw, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = raw.Rollback() }()
	t := &tx{Tx: raw, ctx: ctx, who: who, project: p, now: s.Now().Unix(), touched: map[int64]bool{}}
	keep := who.Kind == Human && ctx.Value(keeping{}) != nil
	var before map[string]map[int64]cells
	var message int64
	if keep {
		if before, err = t.look(); err != nil {
			return err
		}
		if message, err = t.lastMessage(); err != nil {
			return err
		}
	}
	if err := do(t); err != nil {
		return err
	}
	if keep {
		if err := t.remember(before, message); err != nil {
			return err
		}
	}
	for id := range t.touched {
		if err := t.indexFeature(id); err != nil {
			return err
		}
	}
	if err := raw.Commit(); err != nil {
		return err
	}
	s.Changed(p.ID)
	return nil
}

// Secret is 256 random bits, in letters safe in an address.
func Secret() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // never fails (crypto/rand)
	return base64.RawURLEncoding.EncodeToString(b)
}

func hash(secret string) []byte { h := sha256.Sum256([]byte(secret)); return h[:] }

// Slug makes a name fit for an address and a folder: "Time sectors" is time-sectors.
func Slug(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(plain.Replace(name)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			dash = false
			b.WriteRune(r)
			if b.Len() >= 60 {
				break
			}
			continue
		}
		if r != '\'' && r != '’' {
			dash = true
		}
	}
	return b.String()
}

var plain = strings.NewReplacer("à", "a", "á", "a", "ä", "a", "è", "e", "é", "e", "ì", "i", "í", "i", "ò", "o", "ó", "o", "ö", "o",
	"ù", "u", "ú", "u", "ü", "u", "ñ", "n", "ç", "c", "ß", "ss", "À", "a", "È", "e", "É", "e", "Ì", "i", "Ò", "o", "Ù", "u")
