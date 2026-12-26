package main

import (
	"context"
	"crypto/rand"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"lastenclave/internal/arena"
)

func main() {
	addr := flag.String("listen", "127.0.0.1:8091", "HTTP listen address")
	googleEnv := flag.String("google-env", "", "Read just the two Google settings from a local dotenv file for localhost:8091")
	path := flag.String("db", "lastenclave.sqlite", "SQLite file")
	check := flag.Bool("check-db", false, "Validate an offline database and replay every match")
	probe := flag.Bool("healthcheck", false, "Check the arena on container loopback")
	generate := flag.Bool("keygen", false, "Generate a new host or client key and exit")
	create := flag.String("create", "", "Create a battle via loopback port 8091 using this idempotency key")
	flag.Parse()
	if *probe {
		client := http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		resp, err := client.Get("http://127.0.0.1:8091/healthz")
		if err != nil || resp.StatusCode != http.StatusNoContent {
			log.Fatal("arena unavailable")
		}
		resp.Body.Close()
		return
	}
	if *check {
		n, err := arena.CheckDatabase(context.Background(), *path)
		if err != nil {
			log.Fatal("database verification failed")
		}
		log.Printf("database verified battles=%d", n)
		return
	}
	if *generate {
		var key [32]byte
		rand.Read(key[:])
		fmt.Printf("%x\n", key)
		return
	}
	if *create != "" {
		if err := createBattle(*create); err != nil {
			log.Fatal(err)
		}
		return
	}
	if err := run(*addr, *path, *googleEnv); err != nil {
		log.Fatal(err)
	}
}

// Keep host credentials inside the container. Never follow a redirect with them.
func createBattle(id string) error {
	req, err := http.NewRequest(http.MethodPost, "http://127.0.0.1:8091/v1/battles", strings.NewReader("{}"))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+os.Getenv("LAST_ENCLAVE_HOST_KEY"))
	req.Header.Set("Idempotency-Key", id)
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("creation failed with HTTP %d", resp.StatusCode)
	}
	_, err = io.Copy(os.Stdout, resp.Body)
	return err
}

// assets finds a public folder beside the binary, or in the working directory
// when running from source.
func assets(name string) string {
	if exe, err := os.Executable(); err == nil {
		adjacent := filepath.Join(filepath.Dir(exe), name)
		if _, err := os.Stat(filepath.Join(adjacent, "index.html")); err == nil {
			return adjacent
		}
	}
	return name
}

func run(addr, path, googleEnv string) error {
	s, err := arena.Open(path, os.Getenv("LAST_ENCLAVE_HOST_KEY"))
	if err != nil {
		return err
	}
	defer s.Close()
	origin, id, secret, err := googleSettings(googleEnv)
	if err != nil {
		return err
	}
	if err := s.ConfigureGoogle(origin, id, secret); err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	srv := &http.Server{
		ErrorLog: log.New(transportLog{}, "", 0),
		Addr:     addr, Handler: s.WithSite(os.DirFS(assets("web")), os.DirFS(assets("site"))), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 35 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384,
	}
	srv.RegisterOnShutdown(s.Drain)
	go s.KeepTime(ctx)
	done := make(chan error, 1)
	go func() { done <- srv.ListenAndServe() }()
	log.Printf("Fog of Kings arena listening on %s", addr)
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		log.Print("arena draining")
		timeout, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := srv.Shutdown(timeout); err != nil {
			return err
		}
		if err := <-done; !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		log.Print("arena stopped")
		return nil
	}
}

// net/http diagnostics can contain raw request data, including a panic value.
type transportLog struct{}

func (transportLog) Write(p []byte) (int, error) {
	log.Print("arena transport_error")
	return len(p), nil
}
