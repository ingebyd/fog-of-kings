package arena

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
)

const localOrigin = "http://localhost:8091"

func withGoogle(t *testing.T) *Server {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "auth.sqlite"), testKey(1))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	if err = s.ConfigureGoogle(localOrigin, "local-client", "local-secret"); err != nil {
		t.Fatal(err)
	}
	return s
}

func form(t *testing.T, s *Server, path, origin, body string, cookie *http.Cookie, expected int) *httptest.ResponseRecorder {
	t.Helper()
	method := "GET"
	if origin != "" {
		method = "POST"
	}
	r := httptest.NewRequest(method, localOrigin+path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("Origin", origin)
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	s.Handler().ServeHTTP(w, r)
	if w.Code != expected || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("unexpected response for %s: %d", path, w.Code)
	}
	return w
}

func TestGoogleSignIn(t *testing.T) {
	s := withGoogle(t)
	for _, origin := range []string{"http://game.example.com", "http://localhost:8091/", "https://me@host", "https://game.example.com/path", ""} {
		if s.ConfigureGoogle(origin, "id", "secret") == nil {
			t.Fatal(origin)
		}
	}
	if s.ConfigureGoogle(localOrigin, "", "secret") == nil {
		t.Fatal("partial config")
	}
	start := form(t, s, "/connect", "", "", nil, 200)
	if start.Header().Get("Referrer-Policy") != "same-origin" {
		t.Fatal("the browser must retain Origin on form posts")
	}
	page := start.Body.String()
	if !strings.Contains(page, "Continue with Google") || strings.Contains(page, "npx") {
		t.Fatal("setup visible before sign-in")
	}
	form(t, s, "/api/auth/google", "https://evil.invalid", "", nil, 403)
	form(t, s, "/api/auth/google", "null", "", nil, 403)
	form(t, s, "/connect/battle", localOrigin, "", nil, 401)
	for _, valid := range []bool{false, true} {
		login := form(t, s, "/api/auth/google", localOrigin, "", nil, 303).Result()
		location, err := login.Location()
		if err != nil {
			t.Fatal(err)
		}
		state := login.Cookies()[0]
		q := location.Query()
		if location.Scheme != "https" || location.Host != "accounts.google.com" || location.Path != "/o/oauth2/v2/auth" {
			t.Fatal("incorrect Google authorization endpoint")
		}
		if !state.HttpOnly || state.SameSite != http.SameSiteLaxMode || q.Get("code_challenge_method") != "S256" || q.Get("redirect_uri") != localOrigin+"/api/auth/google/callback" || q.Get("scope") != "openid" || q.Get("nonce") == "" || strings.Contains(location.String(), "local-secret") {
			t.Fatal("login request")
		}
		provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			challenge := sha256.Sum256([]byte(r.FormValue("code_verifier")))
			if base64.RawURLEncoding.EncodeToString(challenge[:]) != q.Get("code_challenge") || r.FormValue("redirect_uri") != q.Get("redirect_uri") || r.FormValue("code") != "one" {
				t.Error("invalid exchange")
			}
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"access_token":"access","id_token":"identity","token_type":"Bearer"}`)
		}))
		t.Cleanup(provider.Close)
		s.google.oauth.Endpoint.TokenURL = provider.URL
		s.google.verify = func(_ context.Context, raw string) (*oidc.IDToken, error) {
			if raw != "identity" {
				t.Fatal("missing ID token")
			}
			nonce := q.Get("nonce")
			if !valid {
				nonce = "wrong"
			}
			return &oidc.IDToken{Subject: "subject", Nonce: nonce}, nil
		}
		path := "/api/auth/google/callback?code=one&state="
		form(t, s, path+"wrong", "", "", state, 401)
		path += url.QueryEscape(q.Get("state"))
		form(t, s, path, "", "", nil, 401)
		if !valid {
			form(t, s, path, "", "", state, 401)
			continue
		}
		res := form(t, s, path, "", "", state, 303).Result()
		form(t, s, path, "", "", state, 401)
		session := res.Cookies()[1]
		if !session.HttpOnly || session.Name != "le_session" {
			t.Fatal("session cookie")
		}
		if !strings.Contains(form(t, s, "/connect", "", "", session, 200).Body.String(), "npx fog-of-kings@latest setup --origin "+localOrigin) {
			t.Fatal("local installer instructions missing")
		}
		form(t, s, "/connect/code", "https://evil.invalid", "", session, 403)
		request := "side=random&visibility=private&request=" + randomToken()
		account, err := s.account(t.Context(), "session", session.Value)
		if err != nil {
			t.Fatal(err)
		}
		connectAgent(t, s, account, "other")
		battle := func(c *http.Cookie) string {
			path := form(t, s, "/connect/battle", localOrigin, request, c, 303).Header().Get("Location")
			return form(t, s, path, "", "", c, 200).Body.String()
		}
		extract := regexp.MustCompile(`Play battle [2-9A-Z]{6} in Fog of Kings`)
		prompts := extract.FindAllString(battle(session), -1)
		other := browserSession(t, s, "other")
		if len(prompts) != 1 || !strings.Contains(battle(session), prompts[0]) || strings.Contains(battle(other), prompts[0]) {
			t.Fatal("creation namespace")
		}
		form(t, s, "/connect/logout", localOrigin, "", session, 303)
		form(t, s, "/connect/code", localOrigin, "", session, 401)
	}
}

func browserSession(t *testing.T, s *Server, account string) *http.Cookie {
	t.Helper()
	key, err := s.issue(t.Context(), "session", account, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return s.google.cookie("session", key, time.Hour)
}

func connectAgent(t *testing.T, s *Server, accounts ...string) {
	t.Helper()
	for _, account := range accounts {
		if _, err := s.issue(t.Context(), "device", account, time.Hour); err != nil {
			t.Fatal(err)
		}
	}
}

func setupCode(t *testing.T, s *Server, session *http.Cookie) string {
	t.Helper()
	html := form(t, s, "/connect/code", localOrigin, "", session, 200).Body.String()
	match := regexp.MustCompile(`<span id="code">([0-9a-f]{64})</span>`).FindStringSubmatch(html)
	if match == nil {
		t.Fatal("missing pairing code")
	}
	return match[1]
}

func TestSetupCodeOnOpeningInstructions(t *testing.T) {
	s := withGoogle(t)
	session := browserSession(t, s, "newcomer")
	request := func(origin string, cookie *http.Cookie, want int) string {
		t.Helper()
		r := httptest.NewRequest("POST", localOrigin+"/connect/code", nil)
		r.Header.Set("Origin", origin)
		r.Header.Set("Accept", "text/plain")
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected code response: %d", w.Code)
		}
		return w.Body.String()
	}
	request(localOrigin, nil, 401)
	request("https://other.invalid", session, 403)
	code := request(localOrigin, session, 200)
	if !validKey(code) {
		t.Fatal("expected a single setup code")
	}
	var ttl int
	if err := s.db.QueryRow("SELECT expires-unixepoch() FROM grants WHERE kind='code' AND token=?", digest(code)).Scan(&ttl); err != nil || ttl < 1795 || ttl > 1800 {
		t.Fatalf("expected a 30-minute code, got %ds: %v", ttl, err)
	}
	for range 2 {
		body := form(t, s, "/connect", "", "", session, 200).Body.String()
		if strings.Contains(body, code) || !strings.Contains(body, `id="pairing"`) {
			t.Fatal("arena poll exposed a code or omitted the setup instructions")
		}
	}
	var count int
	if err := s.db.QueryRow("SELECT count(*) FROM grants WHERE kind='code'").Scan(&count); err != nil || count != 1 {
		t.Fatalf("unexpected setup code count %d: %v", count, err)
	}
	if account, err := s.account(t.Context(), "code", code); err != nil || account != "newcomer" {
		t.Fatal("polling invalidated the setup code")
	}
}

func TestAuthBoundaries(t *testing.T) {
	s := withGoogle(t)
	f := &fixture{server: s, http: httptest.NewServer(s.Handler())}
	defer f.http.Close()
	a, b := browserSession(t, s, "a"), browserSession(t, s, "b")
	pair := func(code string, status int) string {
		c := client{url: f.http.URL, key: code, http: f.http.Client()}
		res := c.call("/api/auth/pair", "", struct{}{}).expect(t, status)
		var out struct{ Device string }
		if json.Unmarshal([]byte(res.data), &out) != nil {
			t.Fatal("invalid device response")
		}
		return out.Device
	}
	expired, err := s.issue(t.Context(), "code", "a", -time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	pair(expired, 401)
	pair(a.Value, 401)
	code := setupCode(t, s, a)
	device := pair(code, 200)
	if !validKey(device) {
		t.Fatal("bad device")
	}
	pair(code, 401)
	room := create(t, f, "bound")
	c := f.client(room.ID, 2)
	claim := claim{Side: nov, Invitation: room.Invitations[nov]}
	c.call("/join", "", claim).expect(t, 401)
	c.key = device + "." + testKey(2)
	c.call("/join", "", claim).expect(t, 200)
	c.call("/join", "", claim).expect(t, 200)
	c.call("/wait", "", nil).expect(t, 200)
	other := c
	other.key = pair(setupCode(t, s, b), 200) + "." + testKey(2)
	other.call("/state", "", nil).expect(t, 401)
	other.call("/join", "", claim).expect(t, 409)
	other.key = device + "." + testKey(3)
	other.call("/join", "", claim).expect(t, 409)
	unused := setupCode(t, s, a)
	form(t, s, "/connect/revoke", localOrigin, "", a, 200)
	pair(unused, 401)
	c.call("/state", "", nil).expect(t, 401)
	c.call("/assignments", "setup", army(nov)).expect(t, 401)
	c.key = pair(setupCode(t, s, a), 200) + "." + testKey(2)
	c.call("/state", "", nil).expect(t, 200)
}

func TestConcurrentRedemption(t *testing.T) {
	s := withGoogle(t)
	h := httptest.NewServer(s.Handler())
	defer h.Close()
	code := setupCode(t, s, browserSession(t, s, "paired"))
	c := client{url: h.URL, key: code, http: h.Client()}
	const contenders = 8
	results := make(chan int, contenders)
	for range contenders {
		go func() { results <- c.call("/api/auth/pair", "", struct{}{}).status }()
	}
	accepted := 0
	for range contenders {
		switch status := <-results; status {
		case 200:
			accepted++
		case 401:
		default:
			t.Fatalf("pairing status %d", status)
		}
	}
	if accepted != 1 {
		t.Fatalf("paired %d devices with one code", accepted)
	}
}
