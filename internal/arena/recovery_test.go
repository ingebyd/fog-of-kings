package arena

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"lastenclave/engine"
)

func TestStoredCompactReplay(t *testing.T) {
	// Payloads from a synthetic game played by the engine at 5ab6f19.
	raw, err := os.ReadFile("testdata/compact-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var events []json.RawMessage
	if err := json.Unmarshal(raw, &events); err != nil {
		t.Fatal(err)
	}
	f := start(t, "")
	// The old server always wrote an explicit version, even before deployment.
	if _, err := f.server.db.Exec("INSERT INTO battles(id,creation,version) VALUES(?,?,?)", newCode(), digest("old-game"), 1); err != nil {
		t.Fatal(err)
	}
	b, err := f.server.create(t.Context(), "old-game", 20)
	if err != nil {
		t.Fatal(err)
	}
	join(t, f, b, nov, 2)
	join(t, f, b, order, 3)
	for i, data := range events {
		var e engine.Event
		if err := json.Unmarshal(data, &e); err != nil {
			t.Fatal(err)
		}
		if _, err := f.server.db.Exec("INSERT INTO events(battle,seq,side,request_id,fingerprint,payload) VALUES(?,?,?,?,?,?)",
			b.ID, i+1, e.Side, testKey(i+10), digest(string(data)), []byte(data)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.server.db.Exec("UPDATE battles SET head=? WHERE id=?", len(events), b.ID); err != nil {
		t.Fatal(err)
	}
	f.close()
	f = start(t, f.path)
	for _, seat := range []client{f.client(b.ID, 2), f.client(b.ID, 3)} {
		s := decoded[snapshot](t, seat.call("/state", "", nil))
		v := s.View
		if s.Phase != "finished" || v.ArmySize != 20 || len(v.Pieces) != 36 || v.Played != 3 ||
			len(s.History) != 3 || v.Result.Winner != nov || v.Result.Reason != engine.FlagCaptured {
			t.Fatalf("bad compact replay: %+v", v)
		}
		scout, hidden := false, false
		for _, p := range v.Pieces {
			if p.ID == "novgorod-E2" {
				scout = p.At == "E10" && p.Public && p.Role == "Scout"
			}
			if p.Side != s.Seat && !p.Public {
				hidden = true
				if p.Role != "" || p.Strength != 0 {
					t.Fatal("private role exposed")
				}
			}
		}
		if !scout || !hidden {
			t.Fatal("wrong visibility in compact replay")
		}
	}
}

// Simulate an agent that stays offline beyond the real wait deadline.
// Keep SQLite, its pool and all wait goroutines inside the test clock.
func TestStalledSeat(t *testing.T) {
	path := t.TempDir() + "/stall.sqlite"
	synctest.Test(t, func(t *testing.T) {
		s, err := Open(path, testKey(1))
		if err != nil {
			t.Fatal(err)
		}
		defer s.Close()
		b, err := s.create(t.Context(), "stall", 40)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = s.join(t.Context(), b.ID, testKey(2), claim{Side: nov, Invitation: b.Invitations[nov]}); err != nil {
			t.Fatal(err)
		}
		h := s.Handler()
		request := func(ctx context.Context, path string, body any) *httptest.ResponseRecorder {
			method := "GET"
			if body != nil {
				method = "POST"
			}
			data, _ := json.Marshal(body)
			req := httptest.NewRequestWithContext(ctx, method, "/v1/battles/"+b.ID+path, bytes.NewReader(data))
			req.Header.Set("Authorization", "Bearer "+testKey(2))
			req.Header.Set("Idempotency-Key", "setup")
			w := httptest.NewRecorder()
			h.ServeHTTP(w, req)
			return w
		}
		if request(t.Context(), "/assignments", army(nov)).Code != 200 {
			t.Fatal("assignment failed")
		}
		before := request(t.Context(), "/state", nil)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go func() { time.Sleep(time.Second); cancel() }()
		request(ctx, "/wait", nil)
		begin := time.Now()
		w := request(t.Context(), "/wait", nil)
		if w.Code != 200 || strings.TrimSpace(w.Body.String()) != "null" || time.Since(begin) != 20*time.Second || len(s.turns.rooms) != 0 {
			t.Fatal("stalled seat did not time out cleanly")
		}
		if after := request(t.Context(), "/state", nil); before.Code != 200 || after.Code != 200 || before.Body.String() != after.Body.String() {
			t.Fatal("stall changed match")
		}
	})
}

func TestLostMoveResponse(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "lost")
	a, other := join(t, f, b, nov, 2), join(t, f, b, order, 3)
	a.call("/assignments", "setup", army(nov)).expect(t, 200)
	other.call("/assignments", "setup", army(order)).expect(t, 200)
	if decoded[snapshot](t, a.call("/state", "", nil)).View.Active == order {
		a, other = other, a
	}
	before := a.call("/state", "", nil)
	p := decoded[snapshot](t, before).View.Legal[0]
	move := moveInput{p.Turn, p.ID, p.To}
	data, _ := json.Marshal(move)
	for _, invalid := range []string{
		`{"turn":999,` + string(data[1:]), `{"Turn":0,` + string(data[1:]),
		`{"\u0074urn":null,` + string(data[1:]), string(data) + "{}", string(data[:len(data)-1]),
		"null", strings.Repeat("[", 1000) + strings.Repeat("]", 1000),
	} {
		r := httptest.NewRequest("POST", a.url+"/moves", strings.NewReader(invalid))
		r.Header.Set("Authorization", "Bearer "+a.key)
		r.Header.Set("Idempotency-Key", "move")
		w := httptest.NewRecorder()
		f.server.Handler().ServeHTTP(w, r)
		if w.Code != 400 {
			t.Fatalf("malformed command status %d", w.Code)
		}
	}
	if before != a.call("/state", "", nil) {
		t.Fatal("malformed input changed state")
	}

	// Commit to the real database but break the connection before any bytes
	// reach the client. A fresh transport prevents transparent HTTP retries.
	committed := make(chan int, 1)
	lost := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		w := httptest.NewRecorder()
		f.server.Handler().ServeHTTP(w, r)
		committed <- w.Code
		panic(http.ErrAbortHandler)
	}))
	defer lost.Close()
	drop := client{lost.URL + "/v1/battles/" + b.ID, a.key, lost.Client(), nil}
	if drop.call("/moves", "move", move).status != 0 || <-committed != 200 {
		t.Fatal("expected lost acknowledgement")
	}
	f.close()
	f = start(t, f.path)
	a.url, other.url = f.http.URL+"/v1/battles/"+b.ID, f.http.URL+"/v1/battles/"+b.ID
	if decoded[receipt](t, a.call("/moves", "move", move)).Sequence != 3 {
		t.Fatal("retry receipt changed")
	}
	a.call("/moves", "different", move).expect(t, 409)
	state := decoded[snapshot](t, other.call("/wait?after=0", "", nil))
	if state.View.Played != 1 || len(state.History) != 1 || state.Insignia != nil || state.View.Active != state.Seat {
		t.Fatal("incorrect recovery")
	}
	for _, piece := range state.View.Pieces {
		if piece.Side != state.Seat && !piece.Public && (piece.Role != "" || piece.Strength != 0) {
			t.Fatal("private rank leaked")
		}
	}
}

func TestFailureLog(t *testing.T) {
	var out bytes.Buffer
	old := log.Writer()
	log.SetOutput(&out)
	defer log.SetOutput(old)
	m := http.NewServeMux()
	m.HandleFunc("POST /test/{id}", handle(commandAccess, func(*http.Request, string, string) (any, error) { return nil, errors.New("private-error") }))
	r := httptest.NewRequest("POST", "/test/"+testKey(3)[:32]+"?code=private-code", strings.NewReader("private-roster"))
	r.Header.Set("Authorization", "Bearer "+testKey(2))
	r.Header.Set("Idempotency-Key", "private-request")
	r.Header.Set("Cookie", "session=private-cookie")
	w := httptest.NewRecorder()
	m.ServeHTTP(w, r)
	if w.Code != 500 || !strings.Contains(out.String(), "POST /test/{id}") || strings.ContainsAny(out.String(), "\r") {
		t.Fatal("missing safe error report")
	}
	for _, secret := range []string{"private-", testKey(3)[:32], testKey(2)} {
		if strings.Contains(out.String()+w.Body.String(), secret) {
			t.Fatal("sensitive error report")
		}
	}
}

func TestOfflineRestore(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "backup")
	a, other := join(t, f, b, nov, 2), join(t, f, b, order, 3)
	a.call("/assignments", "setup", army(nov)).expect(t, 200)
	other.call("/assignments", "setup", army(order)).expect(t, 200)
	if decoded[snapshot](t, a.call("/state", "", nil)).View.Active == order {
		a, other = other, a
	}
	p := decoded[snapshot](t, a.call("/state", "", nil)).View.Legal[0]
	move := moveInput{p.Turn, p.ID, p.To}
	ack := a.call("/moves", "saved", move).expect(t, 200)
	before := other.call("/state", "", nil).expect(t, 200)
	probe := func(status int) {
		w := httptest.NewRecorder()
		f.server.Handler().ServeHTTP(w, httptest.NewRequest("GET", "/healthz", nil))
		if w.Code != status || w.Body.Len() != 0 {
			t.Fatalf("health %d", w.Code)
		}
	}
	probe(204)
	dir := t.TempDir()
	path := filepath.Join(dir, filepath.Base(f.path))
	if _, err := CheckDatabase(t.Context(), path); err == nil {
		t.Fatal("missing database accepted")
	}
	f.close()
	probe(503)
	if err := os.CopyFS(dir, os.DirFS(filepath.Dir(f.path))); err != nil {
		t.Fatal(err)
	}
	if n, err := CheckDatabase(t.Context(), path); err != nil || n != 1 {
		t.Fatalf("check failed: %d %v", n, err)
	}
	restored := start(t, path)
	a.url = restored.client(b.ID, 0).url
	other.url = a.url
	if a.call("/moves", "saved", move) != ack || other.call("/state", "", nil) != before {
		t.Fatal("restore changed retry or opponent state")
	}
	if _, err := restored.server.db.Exec("UPDATE battles SET head=head+1"); err != nil {
		t.Fatal(err)
	}
	restored.close()
	if _, err := CheckDatabase(t.Context(), path); err == nil {
		t.Fatal("accepted incomplete journal")
	}
}
