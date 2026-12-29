// Command opentodofactory serves OpenTodo Factory: what a product does, what is to be built, and who is building it.
package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/OpenTodoApp/OpenTodo-Factory/internal/secrets"
	"github.com/OpenTodoApp/OpenTodo-Factory/internal/server"
	"github.com/OpenTodoApp/OpenTodo-Factory/internal/store"
	"github.com/OpenTodoApp/OpenTodo-Factory/web"
)

// version is set by the release build with -ldflags "-X main.version=…".
var version = "dev"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Getenv, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "opentodofactory:", err)
		stop()
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string, out io.Writer) error {
	set, err := readSettings(getenv)
	if err != nil {
		return err
	}
	command := strings.Join(args, " ")
	switch {
	case command == "":
		return serve(ctx, set)
	case command == "healthcheck":
		return healthcheck(ctx, set)
	case command == "version":
		_, err = fmt.Fprintln(out, version)
		return err
	case command == "backup":
		return withStore(ctx, set, func(st *store.Store) error {
			name, err := backup(ctx, st, set)
			_, _ = fmt.Fprintln(out, name)
			return err
		})
	case len(args) == 2 && args[0] == "reset-password":
		return withStore(ctx, set, func(st *store.Store) error {
			password := code(5)
			if err := st.ResetPassword(ctx, args[1], password); err != nil {
				return err
			}
			_, err := fmt.Fprintf(out, "New password: %s\nEvery device is signed out. Sign in with it, then choose your own in the settings.\n", password)
			return err
		})
	}
	return errors.New("usage: opentodofactory [healthcheck | version | backup | reset-password EMAIL]")
}

type settings struct {
	addr, dataDir, cliDir, setupCode string
	publicURL                        *url.URL
	backups                          int
	logJSON                          bool
	fixed                            map[string]string
}

func readSettings(getenv func(string) string) (settings, error) {
	or := func(name, other string) string {
		if v := getenv("OTFACTORY_" + name); v != "" {
			return v
		}
		return other
	}
	s := settings{addr: or("ADDR", ":8080"), dataDir: or("DATA_DIR", ".data"), cliDir: or("CLI_DIR", "/cli"), setupCode: or("SETUP_CODE", ""), logJSON: or("LOG_FORMAT", "text") == "json",
		fixed: map[string]string{"github": or("GITHUB_TOKEN", ""), "anthropic": or("ANTHROPIC_API_KEY", "")}}
	var err error
	if s.backups, err = strconv.Atoi(or("BACKUPS", "7")); err != nil || s.backups < 0 {
		return s, errors.New("OTFACTORY_BACKUPS is a number of days, 0 for none")
	}
	if at := or("PUBLIC_URL", ""); at != "" {
		s.publicURL, err = url.Parse(strings.TrimSuffix(at, "/"))
		if err != nil || s.publicURL.Host == "" || s.publicURL.Path != "" || (s.publicURL.Scheme != "https" && s.publicURL.Scheme != "http") {
			return s, errors.New("OTFACTORY_PUBLIC_URL is an address such as https://factory.example.com, without a path")
		}
	}
	return s, nil
}

func withStore(ctx context.Context, set settings, do func(*store.Store) error) error {
	st, err := store.Open(ctx, set.dataDir)
	if err != nil {
		return err
	}
	defer func() { _ = st.Close() }()
	return do(st)
}

func serve(ctx context.Context, set settings) error {
	var h slog.Handler = slog.NewTextHandler(os.Stderr, nil)
	if set.logJSON {
		h = slog.NewJSONHandler(os.Stderr, nil)
	}
	log := slog.New(h)
	return withStore(ctx, set, func(st *store.Store) error {
		setup := set.setupCode
		if setup == "" {
			setup = code(4)
		}
		app := server.New(server.Config{PublicURL: set.publicURL, Version: version, SetupCode: setup, Store: st, Keys: secrets.Open(set.dataDir, "keys"),
			Fixed: set.fixed, App: web.App(), CLI: os.DirFS(set.cliDir), Log: log, Now: time.Now})
		srv := &http.Server{Handler: app, ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 5 * time.Minute, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 32 << 10,
			ErrorLog: slog.NewLogLogger(log.Handler(), slog.LevelDebug)}
		listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", set.addr)
		if err != nil {
			return err
		}
		log.Info("ready", "version", version, "listening", listener.Addr().String())
		if has, err := st.HasUsers(ctx); err != nil {
			return err
		} else if !has {
			if set.setupCode == "" {
				log.Warn("open the address and make the owner's account with this code", "code", setup)
			} else {
				log.Warn("open the address and make the owner's account with the code in OTFACTORY_SETUP_CODE")
			}
		}
		work, stopWork := context.WithCancel(ctx)
		var workers sync.WaitGroup
		defer func() {
			stopWork()
			workers.Wait()
		}()
		workers.Go(func() { app.Run(work) })
		workers.Go(func() { daily(work, st, set, log) })
		failed := make(chan error, 1)
		go func() { failed <- srv.Serve(listener) }()
		select {
		case err := <-failed:
			return err
		case <-ctx.Done():
		}
		grace, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return srv.Shutdown(grace)
	})
}

// daily makes a backup when the last is a day old, and removes the oldest.
func daily(ctx context.Context, st *store.Store, set settings, log *slog.Logger) {
	if set.backups == 0 {
		return
	}
	for tick := time.NewTicker(time.Hour); ; {
		all, _ := filepath.Glob(filepath.Join(set.dataDir, "backups", "factory-*.db"))
		slices.Sort(all)
		today := "factory-" + time.Now().UTC().Format(time.DateOnly)
		if len(all) == 0 || !strings.HasPrefix(filepath.Base(all[len(all)-1]), today) {
			if _, err := backup(ctx, st, set); err != nil && ctx.Err() == nil {
				log.Error("no backup was made", "error", err)
			} else if len(all)+1 > set.backups {
				for _, old := range all[:len(all)+1-set.backups] {
					_ = os.Remove(old)
				}
			}
		}
		select {
		case <-ctx.Done():
			tick.Stop()
			return
		case <-tick.C:
		}
	}
}

func backup(ctx context.Context, st *store.Store, set settings) (string, error) {
	dir := filepath.Join(set.dataDir, "backups")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	name := filepath.Join(dir, "factory-"+time.Now().UTC().Format("2006-01-02T150405")+".db")
	return name, st.Backup(ctx, name)
}

func healthcheck(ctx context.Context, set settings) error {
	_, port, err := net.SplitHostPort(set.addr)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/healthz", nil)
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		return err
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return errors.New(res.Status)
	}
	return nil
}

// code is groups of four letters and digits that are not mistaken for one another.
func code(groups int) string {
	const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	b := make([]byte, groups*4)
	_, _ = rand.Read(b) // never fails
	var out strings.Builder
	for i, c := range b {
		if i > 0 && i%4 == 0 {
			out.WriteByte('-')
		}
		out.WriteByte(letters[int(c)%len(letters)])
	}
	return out.String()
}
