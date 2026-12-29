package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
)

// How long things last.
const (
	SessionLasts = 90 * 24 * time.Hour
	InviteLasts  = 7 * 24 * time.Hour
	AccessLasts  = 8 * time.Hour
	RefreshLasts = 180 * 24 * time.Hour
	codeLasts    = time.Minute
)

// Roles, on the server and in a project.
const (
	Owner  = "owner"
	Member = "member"
	Admin  = "admin"
	Editor = "editor"
	Viewer = "viewer"
)

// TokenPrefix starts every token, so that one pasted by mistake is easy to recognise.
const TokenPrefix = "otf_"

// User is a person with an account.
type User struct {
	ID    int64  `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
	Role  string `json:"role"`
}

func scanUser(r scanner) (User, error) {
	var u User
	err := r.Scan(&u.ID, &u.Email, &u.Name, &u.Role)
	return u, err
}

const userColumns = "SELECT u.id, u.email, u.name, u.role FROM users u "

func argon(password string, salt []byte) []byte {
	return argon2.IDKey([]byte(password), salt, 2, 19<<10, 1, 32)
}

func hashPassword(password string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	e := base64.RawStdEncoding
	return e.EncodeToString(salt) + "$" + e.EncodeToString(argon(password, salt))
}

func passwordIs(password, kept string) bool {
	s, h, _ := strings.Cut(kept, "$")
	salt, err1 := base64.RawStdEncoding.DecodeString(s)
	want, err2 := base64.RawStdEncoding.DecodeString(h)
	return err1 == nil && err2 == nil && len(want) == 32 && subtle.ConstantTimeCompare(argon(password, salt), want) == 1
}

// HasUsers says whether the server has an owner yet.
func (s *Store) HasUsers(ctx context.Context) (bool, error) {
	var n int
	err := s.db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM users)").Scan(&n)
	return n == 1, err
}

// AddOwner makes the first account; ErrTaken when there is one.
func (s *Store) AddOwner(ctx context.Context, email, name, password string) (User, error) {
	r, err := s.db.ExecContext(ctx, "INSERT INTO users (email, name, password, role, created_at) SELECT ?, ?, ?, 'owner', ? WHERE NOT EXISTS (SELECT 1 FROM users)",
		email, name, hashPassword(password), s.Now().Unix())
	if err != nil {
		return User{}, err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return User{}, ErrTaken
	}
	id, err := r.LastInsertId()
	return User{id, email, name, Owner}, err
}

var noPassword = hashPassword(Secret())

// SignIn finds the person an address and a password belong to. It takes as long when there is no such address.
func (s *Store) SignIn(ctx context.Context, email, password string) (User, error) {
	var id int64
	kept := noPassword
	err := s.rd.QueryRowContext(ctx, "SELECT id, password FROM users WHERE email = ?", email).Scan(&id, &kept)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return User{}, err
	}
	if !passwordIs(password, kept) || id == 0 {
		return User{}, ErrNotFound
	}
	return s.User(ctx, id)
}

// User is one person.
func (s *Store) User(ctx context.Context, id int64) (User, error) {
	return one(scanUser(s.db.QueryRowContext(ctx, userColumns+"WHERE u.id = ?", id)))
}

// Users are all the people of the server.
func (s *Store) Users(ctx context.Context) ([]User, error) {
	return list(ctx, s.rd, scanUser, userColumns+"ORDER BY u.name COLLATE NOCASE")
}

// SetPassword changes a password and signs every other device out.
func (s *Store) SetPassword(ctx context.Context, user int64, password string, keep []byte) error {
	if _, err := s.db.ExecContext(ctx, "UPDATE users SET password = ? WHERE id = ?", hashPassword(password), user); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE user_id = ? AND hash IS NOT ?", user, keep)
	return err
}

// StartSession signs a browser in and returns its secret.
func (s *Store) StartSession(ctx context.Context, user int64, device string) (string, error) {
	secret, now := Secret(), s.Now()
	_, err := s.db.ExecContext(ctx, "INSERT INTO sessions VALUES (?, ?, ?, ?, ?)", hash(secret), user, device, now.Unix(), now.Unix())
	if err == nil {
		_, err = s.db.ExecContext(ctx, "DELETE FROM sessions WHERE used_at < ?", now.Add(-SessionLasts).Unix())
	}
	return secret, err
}

// Session is the person a browser is signed in as.
func (s *Store) Session(ctx context.Context, secret string) (User, []byte, error) {
	h, now := hash(secret), s.Now()
	var id, used int64
	err := s.rd.QueryRowContext(ctx, "SELECT user_id, used_at FROM sessions WHERE hash = ? AND used_at > ?", h, now.Add(-SessionLasts).Unix()).Scan(&id, &used)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, nil, ErrNotFound
	} else if err != nil {
		return User{}, nil, err
	}
	if now.Unix()-used > 3600 {
		if _, err := s.db.ExecContext(ctx, "UPDATE sessions SET used_at = ? WHERE hash = ?", now.Unix(), h); err != nil {
			return User{}, nil, err
		}
	}
	u, err := s.User(ctx, id)
	return u, h, err
}

// EndSession signs a browser out.
func (s *Store) EndSession(ctx context.Context, h []byte) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE hash = ?", h)
	return err
}

// Invite makes a link that lets someone in, to one project.
func (s *Store) Invite(ctx context.Context, by, project int64, role string) (string, error) {
	secret, now := Secret(), s.Now()
	_, err := s.db.ExecContext(ctx, "INSERT INTO invites VALUES (?, ?, ?, ?, ?)", hash(secret), project, role, by, now.Add(InviteLasts).Unix())
	return secret, err
}

// Accept takes an invitation, once. With user 0 it makes a new account from the name, address and password.
func (s *Store) Accept(ctx context.Context, secret string, user int64, email, name, password string) (User, error) {
	raw, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return User{}, err
	}
	defer func() { _ = raw.Rollback() }()
	var project int64
	var role string
	err = raw.QueryRowContext(ctx, "DELETE FROM invites WHERE hash = ? AND until > ? RETURNING project_id, role", hash(secret), s.Now().Unix()).Scan(&project, &role)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	} else if err != nil {
		return User{}, err
	}
	if user == 0 {
		r, err := raw.ExecContext(ctx, "INSERT INTO users (email, name, password, role, created_at) VALUES (?, ?, ?, 'member', ?) ON CONFLICT DO NOTHING",
			email, name, hashPassword(password), s.Now().Unix())
		if err != nil {
			return User{}, err
		}
		if n, _ := r.RowsAffected(); n == 0 {
			return User{}, ErrTaken
		}
		if user, err = r.LastInsertId(); err != nil {
			return User{}, err
		}
	}
	// An invitation never takes away what someone may do already.
	if _, err := raw.ExecContext(ctx, "INSERT INTO members VALUES (?, ?, ?) ON CONFLICT DO NOTHING", project, user, role); err != nil {
		return User{}, err
	}
	if err := raw.Commit(); err != nil {
		return User{}, err
	}
	return s.User(ctx, user)
}

// Token is a named key for the CLI and agents. Its secret is shown once.
type Token struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	ReadOnly bool   `json:"readOnly"`
	Created  int64  `json:"created"`
	Used     int64  `json:"used"`
	// App says that an app connected itself through a sign-in, such as Claude.
	App bool `json:"app"`
}

// AddToken makes a token and returns its secret.
func (s *Store) AddToken(ctx context.Context, user int64, name string, readOnly bool) (string, error) {
	secret := TokenPrefix + Secret()
	_, err := s.db.ExecContext(ctx, "INSERT INTO tokens (hash, user_id, name, read_only, created_at) VALUES (?, ?, ?, ?, ?)",
		hash(secret), user, name, readOnly, s.Now().Unix())
	return secret, err
}

// Tokens are a person's tokens, newest first.
func (s *Store) Tokens(ctx context.Context, user int64) ([]Token, error) {
	return list(ctx, s.rd, func(r scanner) (Token, error) {
		var t Token
		err := r.Scan(&t.ID, &t.Name, &t.ReadOnly, &t.Created, &t.Used, &t.App)
		return t, err
	}, "SELECT id, name, read_only, created_at, used_at, client <> '' FROM tokens WHERE user_id = ? ORDER BY id DESC", user)
}

// DeleteToken ends a person's token.
func (s *Store) DeleteToken(ctx context.Context, user, id int64) error {
	r, err := s.db.ExecContext(ctx, "DELETE FROM tokens WHERE id = ? AND user_id = ?", id, user)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// UseToken is the person a token belongs to, and what the token is called.
func (s *Store) UseToken(ctx context.Context, secret string) (User, Token, error) {
	var t Token
	var user, until int64
	now := s.Now().Unix()
	err := s.rd.QueryRowContext(ctx, "SELECT id, user_id, name, read_only, used_at, until FROM tokens WHERE hash = ?", hash(secret)).
		Scan(&t.ID, &user, &t.Name, &t.ReadOnly, &t.Used, &until)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && until > 0 && until < now) {
		return User{}, t, ErrNotFound
	} else if err != nil {
		return User{}, t, err
	}
	if now-t.Used > 300 {
		if _, err := s.db.ExecContext(ctx, "UPDATE tokens SET used_at = ? WHERE id = ?", now, t.ID); err != nil {
			return User{}, t, err
		}
	}
	u, err := s.User(ctx, user)
	return u, t, err
}

// Client is an app that asked to connect itself (OAuth dynamic registration). It is public: PKCE is its proof.
type Client struct {
	ID, Name  string
	Redirects []string
}

// maxClients bounds what anonymous registration can fill.
const maxClients = 200

// AddClient registers an app, after removing those nobody let in within a day.
func (s *Store) AddClient(ctx context.Context, name string, redirects []string) (Client, error) {
	now := s.Now()
	if _, err := s.db.ExecContext(ctx, "DELETE FROM oauth_clients WHERE created_at < ? AND id NOT IN (SELECT client FROM tokens)", now.Add(-24*time.Hour).Unix()); err != nil {
		return Client{}, err
	}
	var n int
	if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM oauth_clients").Scan(&n); err != nil {
		return Client{}, err
	}
	if n >= maxClients {
		return Client{}, ErrTaken
	}
	c := Client{Secret()[:24], name, redirects}
	raw, err := json.Marshal(redirects)
	if err != nil {
		return c, err
	}
	_, err = s.db.ExecContext(ctx, "INSERT INTO oauth_clients VALUES (?, ?, ?, ?)", c.ID, name, string(raw), now.Unix())
	return c, err
}

// Client is a registered app.
func (s *Store) Client(ctx context.Context, id string) (Client, error) {
	c := Client{ID: id}
	var raw string
	if _, err := one(0, s.rd.QueryRowContext(ctx, "SELECT name, redirects FROM oauth_clients WHERE id = ?", id).Scan(&c.Name, &raw)); err != nil {
		return c, err
	}
	return c, json.Unmarshal([]byte(raw), &c.Redirects)
}

// Grant is what a person allowed an app.
type Grant struct {
	Client, Redirect, Challenge string
	User                        int64
	ReadOnly                    bool
}

// AddCode keeps a grant until the app comes for it, for a minute.
func (s *Store) AddCode(ctx context.Context, g Grant) (string, error) {
	code, now := Secret(), s.Now()
	if _, err := s.db.ExecContext(ctx, "DELETE FROM oauth_codes WHERE until < ?", now.Unix()); err != nil {
		return "", err
	}
	_, err := s.db.ExecContext(ctx, "INSERT INTO oauth_codes VALUES (?, ?, ?, ?, ?, ?, ?)", hash(code), g.Client, g.User, g.Redirect, g.Challenge, g.ReadOnly, now.Add(codeLasts).Unix())
	return code, err
}

// UseCode gives a code's tokens, once, to the app that has the PKCE verifier. A wrong try ends the code.
func (s *Store) UseCode(ctx context.Context, code, client, redirect, verifier string) (access, refresh string, err error) {
	var g Grant
	var until int64
	_, err = one(0, s.db.QueryRowContext(ctx, "DELETE FROM oauth_codes WHERE hash = ? RETURNING client, user_id, redirect, challenge, read_only, until", hash(code)).
		Scan(&g.Client, &g.User, &g.Redirect, &g.Challenge, &g.ReadOnly, &until))
	if err != nil {
		return "", "", err
	}
	sum := sha256.Sum256([]byte(verifier))
	if g.Client != client || g.Redirect != redirect || until < s.Now().Unix() ||
		subtle.ConstantTimeCompare([]byte(base64.RawURLEncoding.EncodeToString(sum[:])), []byte(g.Challenge)) != 1 {
		return "", "", ErrNotFound
	}
	c, err := s.Client(ctx, client)
	if err != nil {
		return "", "", err
	}
	access, refresh = TokenPrefix+Secret(), Secret()
	now := s.Now()
	_, err = s.db.ExecContext(ctx, `INSERT INTO tokens (hash, user_id, name, read_only, client, created_at, until, refresh, refresh_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		hash(access), g.User, c.Name, g.ReadOnly, client, now.Unix(), now.Add(AccessLasts).Unix(), hash(refresh), now.Add(RefreshLasts).Unix())
	return access, refresh, err
}

// Refresh changes an app's tokens for new ones; the old ones end.
func (s *Store) Refresh(ctx context.Context, old, client string) (access, refresh string, err error) {
	access, refresh = TokenPrefix+Secret(), Secret()
	now := s.Now()
	r, err := s.db.ExecContext(ctx, "UPDATE tokens SET hash = ?, until = ?, refresh = ?, refresh_until = ? WHERE refresh = ? AND client = ? AND refresh_until > ?",
		hash(access), now.Add(AccessLasts).Unix(), hash(refresh), now.Add(RefreshLasts).Unix(), hash(old), client, now.Unix())
	if err != nil {
		return "", "", err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return "", "", ErrNotFound
	}
	return access, refresh, nil
}

// ResetPassword gives a person a new password from the command line.
func (s *Store) ResetPassword(ctx context.Context, email, password string) error {
	var id int64
	if _, err := one(0, s.db.QueryRowContext(ctx, "SELECT id FROM users WHERE email = ?", email).Scan(&id)); err != nil {
		return fmt.Errorf("%s: %w", email, err)
	}
	return s.SetPassword(ctx, id, password, nil)
}
