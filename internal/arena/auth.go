package arena

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"errors"
	"html/template"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"

	"lastenclave/engine"
)

const grants = `
CREATE TABLE IF NOT EXISTS grants (
 kind TEXT NOT NULL, token BLOB NOT NULL, account TEXT NOT NULL,
 expires INTEGER NOT NULL, PRIMARY KEY(kind,token)
);
CREATE INDEX IF NOT EXISTS grant_expiry ON grants(expires);
`

type googleLogin struct {
	origin string
	oauth  oauth2.Config
	verify func(context.Context, string) (*oidc.IDToken, error)
}

// ConfigureGoogle must run before Handler. Never infer redirects from proxy headers.
func (s *Server) ConfigureGoogle(origin, id, secret string) error {
	if origin == "" && id == "" && secret == "" {
		return nil
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || origin != u.Scheme+"://"+u.Host ||
		!(u.Scheme == "https" || u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1")) ||
		strings.TrimSpace(id) == "" || strings.TrimSpace(secret) == "" {
		return errors.New("set LAST_ENCLAVE_ORIGIN (HTTPS or loopback, no trailing slash), GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together")
	}
	if _, err = s.db.Exec(grants); err != nil {
		return err
	}
	keyContext := oidc.ClientContext(context.Background(), &http.Client{Timeout: 10 * time.Second})
	keys := oidc.NewRemoteKeySet(keyContext, "https://www.googleapis.com/oauth2/v3/certs")
	s.google = &googleLogin{
		origin: origin,
		oauth: oauth2.Config{ClientID: id, ClientSecret: secret, RedirectURL: origin + "/api/auth/google/callback",
			Scopes:   []string{oidc.ScopeOpenID},
			Endpoint: oauth2.Endpoint{AuthURL: "https://accounts.google.com/o/oauth2/v2/auth", TokenURL: "https://oauth2.googleapis.com/token", AuthStyle: oauth2.AuthStyleInParams}},
		verify: oidc.NewVerifier("https://accounts.google.com", keys, &oidc.Config{ClientID: id}).Verify,
	}
	return nil
}

func randomToken() string {
	var raw [32]byte
	rand.Read(raw[:])
	return hex.EncodeToString(raw[:])
}

func (s *Server) issue(ctx context.Context, kind, account string, ttl time.Duration) (string, error) {
	key := randomToken()
	if _, err := s.db.ExecContext(ctx, "DELETE FROM grants WHERE expires<=unixepoch()"); err != nil {
		return "", err
	}
	_, err := s.db.ExecContext(ctx, "INSERT INTO grants VALUES(?,?,?,?)", kind, digest(key), account, time.Now().Add(ttl).Unix())
	return key, err
}

func (s *Server) account(ctx context.Context, kind, key string) (string, error) {
	if !validKey(key) {
		return "", errUnauthorized
	}
	query := "SELECT account FROM grants WHERE kind=? AND token=? AND expires>unixepoch()"
	if kind == "login" {
		query = "DELETE FROM grants WHERE kind=? AND token=? AND expires>unixepoch() RETURNING account"
	}
	var account string
	err := s.db.QueryRowContext(ctx, query, kind, digest(key)).Scan(&account)
	if errors.Is(err, sql.ErrNoRows) {
		return "", errUnauthorized
	}
	return account, err
}

func (g *googleLogin) cookie(name, value string, ttl time.Duration) *http.Cookie {
	secure := strings.HasPrefix(g.origin, "https://")
	name = "le_" + name
	if secure {
		name = "__Host-" + name
	}
	return &http.Cookie{Name: name, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: secure, MaxAge: int(ttl.Seconds())}
}

func (g *googleLogin) readCookie(r *http.Request, name string) string {
	c, err := r.Cookie(g.cookie(name, "", 0).Name)
	if err != nil {
		return ""
	}
	return c.Value
}

func proof(label, key string) string { return hex.EncodeToString(digest(label + "/" + key)) }

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	const ttl = 5 * time.Minute
	key, err := s.issue(r.Context(), "login", "", ttl)
	if err != nil {
		http.Error(w, "Sign-in unavailable.", 503)
		return
	}
	g := s.google
	http.SetCookie(w, g.cookie("login", key, ttl))
	redirect := g.oauth.AuthCodeURL(proof("state", key), oidc.Nonce(proof("nonce", key)), oauth2.S256ChallengeOption(proof("pkce", key)))
	http.Redirect(w, r, redirect, http.StatusSeeOther)
}

func (s *Server) callback(w http.ResponseWriter, r *http.Request) {
	g := s.google
	key := g.readCookie(r, "login")
	q := r.URL.Query()
	fail := func() { http.Error(w, "Google sign-in failed. Start again at /connect.", 401) }
	if !validKey(key) || q.Get("code") == "" || q.Get("error") != "" || subtle.ConstantTimeCompare([]byte(q.Get("state")), []byte(proof("state", key))) != 1 {
		fail()
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	if _, err := s.account(ctx, "login", key); err != nil {
		fail()
		return
	}
	http.SetCookie(w, g.cookie("login", "", -time.Second))
	token, err := g.oauth.Exchange(ctx, q.Get("code"), oauth2.VerifierOption(proof("pkce", key)))
	if err != nil {
		fail()
		return
	}
	raw, _ := token.Extra("id_token").(string)
	identity, err := g.verify(ctx, raw)
	if err != nil || identity.Subject == "" || identity.Nonce != proof("nonce", key) {
		fail()
		return
	}
	const ttl = 7 * 24 * time.Hour
	session, err := s.issue(ctx, "session", proof("google", identity.Subject), ttl)
	if err != nil {
		fail()
		return
	}
	http.SetCookie(w, g.cookie("session", session, ttl))
	http.Redirect(w, r, s.next(w, r), http.StatusSeeOther)
}

const setupCodeTTL = 30 * time.Minute

//go:embed arena.html
var arenaHTML string
var arenaPage = template.Must(template.New("arena").Funcs(template.FuncMap{
	"the": armyName, "initial": initial, "words": words,
	"setupMinutes": func() int { return int(setupCodeTTL / time.Minute) },
}).Parse(arenaHTML))

type page struct {
	View                     string // arena, new, battle, invite, signin, missing, gone or taken.
	SignedIn, Paired         bool
	Name, Rival              string // Chosen by the players themselves.
	Alone                    bool   // Nobody has come yet, not even an agent.
	Against                  string // The opponent chosen on the way to a new battle.
	Pace                     string // The time limits in words.
	Minutes, Limits          []int
	Origin, SiteURL, Code    string
	RequestID, Message       string
	Battle, Link, Path       string
	Visibility               string
	Waiting, Accepted, Guest bool
	Mine, Open               []duel
	Era, Army                string   // Army is empty until a draw.
	Prompts                  []prompt // The viewer's own agents.
	Eras                     []era
}

// signed fills in what every signed-in page shows about its reader.
func (s *Server) signed(ctx context.Context, view, account string) (page, error) {
	p := page{View: view, SignedIn: true, Origin: s.google.origin, Eras: eras}
	err := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM grants WHERE kind='device' AND account=? AND expires>unixepoch()), coalesce((SELECT name FROM players WHERE account=?),'')", account, account).Scan(&p.Paired, &p.Name)
	if err == nil && p.Name == "" {
		p.Name, err = s.christen(ctx, account, false)
	}
	return p, err
}

func (s *Server) connect(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	key := s.google.readCookie(r, "session")
	account, err := s.account(ctx, "session", key)
	if err != nil && !errors.Is(err, errUnauthorized) {
		http.Error(w, "Session unavailable.", 503)
		return
	}
	if err != nil {
		if r.Method == http.MethodPost {
			http.Error(w, "Sign in again.", 401)
			return
		}
		s.render(w, http.StatusOK, page{View: "signin"})
		return
	}
	p, err := s.signed(ctx, "arena", account)
	if err != nil {
		http.Error(w, "Session unavailable.", 503)
		return
	}
	p.RequestID = randomToken()
	// A battle needs an agent, so a new player connects one first.
	if !p.Paired && (r.URL.Path == "/connect/new" || r.URL.Path == "/connect/battle") {
		http.Redirect(w, r, "/connect", http.StatusSeeOther)
		return
	}
	if r.URL.Path == "/connect/new" {
		p.View, p.Minutes, p.Limits = "new", battleMinutes, moveMinutes
		if p.Against = r.URL.Query().Get("against"); p.Against != open && p.Against != own {
			p.Against = private
		}
	}
	if r.Method == http.MethodPost {
		switch r.URL.Path {
		case "/connect/logout":
			_, err = s.db.ExecContext(ctx, "DELETE FROM grants WHERE kind='session' AND token=?", digest(key))
			if err == nil {
				http.SetCookie(w, s.google.cookie("session", "", -time.Second))
				http.Redirect(w, r, "/connect", http.StatusSeeOther)
				return
			}
		case "/connect/code":
			p.Code, err = s.issue(ctx, "code", account, setupCodeTTL)
			if err == nil && r.Header.Get("Accept") == "text/plain" {
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
				_, _ = w.Write([]byte(p.Code))
				return
			}
		case "/connect/revoke":
			p.Paired = false
			_, err = s.db.ExecContext(ctx, "DELETE FROM grants WHERE account=? AND kind IN ('device','code')", account)
			p.Message = "Disconnected all MCP clients and canceled unused setup codes."
		case "/connect/name":
			if r.PostFormValue("random") != "" {
				_, err = s.christen(ctx, account, true)
			} else {
				err = s.rename(ctx, account, r.PostFormValue("name"))
			}
			if err == nil {
				http.Redirect(w, r, "/connect", http.StatusSeeOther)
				return
			}
			if errors.Is(err, errName) || errors.Is(err, errNamed) {
				p.Message, err = err.Error(), nil
			}
		case "/connect/battle":
			id := r.PostFormValue("request")
			if !validKey(id) {
				http.Error(w, "Invalid battle request.", 400)
				return
			}
			period := r.PostFormValue("era")
			if !r.PostForm.Has("era") {
				period = "peipus"
			} // Forms opened before the selector shipped.
			if len(r.PostForm["era"]) > 1 || len(r.PostForm["side"]) != 1 {
				http.Error(w, "Choose one era and one army.", 400)
				return
			}
			id, err = s.createBattle(ctx, id, account, choice{
				Era:  period,
				Side: r.PostFormValue("side"), Visibility: r.PostFormValue("visibility"),
				Minutes: formInt(r, "minutes", 30), Limit: formInt(r, "limit", 1),
				ArmySize: formInt(r, "armySize", engine.ArmySize),
			})
			if errors.Is(err, errInput) {
				http.Error(w, "Choose an era, an army from that era, its size, an opponent and the time limits.", 400)
				return
			}
			if err == nil {
				http.Redirect(w, r, "/battle/"+id, http.StatusSeeOther)
				return
			}
			if errors.Is(err, errWaiting) {
				p.Message, err = "Five of your battles are still waiting. Cancel one before creating another.", nil
			}
		}
		if err != nil {
			http.Error(w, "Request unavailable.", 503)
			return
		}
	}
	if p.View == "arena" {
		if p.Mine, p.Open, err = s.arena(ctx, account); err != nil {
			http.Error(w, "Arena unavailable.", 503)
			return
		}
	}
	if p.View == "arena" && !p.Paired {
		p.View = "setup"
	}
	s.render(w, http.StatusOK, p)
}

func formInt(r *http.Request, field string, usual int) int {
	v := r.PostFormValue(field)
	if v == "" {
		return usual
	}
	n, _ := strconv.Atoi(v)
	return n
}

func (s *Server) browser(fn http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		// Same-origin form posts need a non-null Origin. The callback
		// redirects immediately and must never forward its query string.
		w.Header().Set("Referrer-Policy", "same-origin")
		if r.URL.Path == "/api/auth/google/callback" {
			w.Header().Set("Referrer-Policy", "no-referrer")
		}
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Method == http.MethodPost && (len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != s.google.origin) {
			http.Error(w, "Invalid origin.", 403)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		fn(w, r)
	}
}

func (s *Server) pair(r *http.Request, _, code string) (any, error) {
	// Keep redemption atomic with revocation. There must be no window in
	// which the code is gone but a new device has yet to be inserted.
	device := randomToken()
	result, err := s.db.ExecContext(r.Context(), `
UPDATE grants SET kind='device', token=?, expires=unixepoch()+90*86400
WHERE kind='code' AND token=? AND expires>unixepoch()`, digest(device), digest(code))
	if err != nil {
		return nil, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n != 1 {
		return nil, errUnauthorized
	}
	return map[string]string{"device": device}, nil
}

func validSeatPair(value string) bool {
	device, key, ok := strings.Cut(value, ".")
	return ok && validKey(device) && validKey(key)
}

// Check revocation in the same transaction as the read or mutation. Knowledge
// of an account alone never identifies a seat, even in a two-agent household.
func (s *Server) seatCredential(ctx context.Context, tx *sql.Tx, value string) (credential []byte, account string, err error) {
	if s.google == nil {
		if !validKey(value) {
			return nil, "", errUnauthorized
		}
		return digest(value), "", nil
	}
	if !validSeatPair(value) {
		return nil, "", errUnauthorized
	}
	device, key, _ := strings.Cut(value, ".")
	err = tx.QueryRowContext(ctx, "SELECT account FROM grants WHERE kind='device' AND token=? AND expires>unixepoch()", digest(device)).Scan(&account)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", errUnauthorized
	}
	if err != nil {
		return nil, "", err
	}
	return digest("seat/" + account + "/" + key), account, nil
}
