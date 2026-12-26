package arena

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"lastenclave/engine"
)

const nov = engine.Novgorod
const order = engine.Order

func testKey(n int) string { return fmt.Sprintf("%064x", n) }

type fixture struct {
	path   string
	server *Server
	http   *httptest.Server
}

func start(t *testing.T, path string) *fixture {
	t.Helper()
	if path == "" {
		path = filepath.Join(t.TempDir(), "test match #1.sqlite")
	}
	s, err := Open(path, testKey(1))
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{path, s, httptest.NewServer(s.Handler())}
	t.Cleanup(f.close)
	return f
}

func (f *fixture) close() { f.http.Close(); f.server.Close() }

type client struct {
	url, key string
	http     *http.Client
	cookie   *http.Cookie
}

func (f *fixture) client(id string, n int) client {
	c := client{url: f.http.URL + "/v1/battles", http: &http.Client{Timeout: 10 * time.Second}}
	if n != 0 {
		c.key = testKey(n)
	}
	if id != "" {
		c.url += "/" + id
	}
	return c
}

type response struct {
	status int
	data   string
}

func (c client) call(path, key string, body any) response {
	method := "GET"
	var raw []byte
	if body != nil {
		method = "POST"
		var err error
		raw, err = json.Marshal(body)
		if err != nil {
			panic(err)
		}
	}
	req, err := http.NewRequest(method, c.url+path, bytes.NewReader(raw))
	if err != nil {
		panic(err)
	}
	if c.key != "" {
		req.Header.Set("Authorization", "Bearer "+c.key)
	}
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return response{0, err.Error()}
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil || resp.Header.Get("Cache-Control") != "no-store" {
		return response{0, "invalid response"}
	}
	return response{resp.StatusCode, string(data)}
}

func (r response) expect(t *testing.T, status int) response {
	t.Helper()
	if r.status != status {
		t.Fatalf("want %d got %d: %.120s", status, r.status, r.data)
	}
	return r
}
func decoded[T any](t *testing.T, r response) T {
	t.Helper()
	r.expect(t, 200)
	var out T
	if err := json.Unmarshal([]byte(r.data), &out); err != nil {
		t.Fatal(err)
	}
	return out
}
func create(t *testing.T, f *fixture, id string) room {
	t.Helper()
	return decoded[room](t, f.client("", 1).call("", id, struct{}{}))
}
func join(t *testing.T, f *fixture, b room, side engine.Side, n int) client {
	t.Helper()
	c := f.client(b.ID, n)
	c.call("/join", "", claim{Side: side, Invitation: b.Invitations[side]}).expect(t, 200)
	return c
}

type roster struct {
	Assignments []assignment `json:"assignments"`
}

func army(side engine.Side) roster {
	var a roster
	for _, p := range exhibitionArmy(side) {
		a.Assignments = append(a.Assignments, assignment{p.ID, p.Role.Name()})
	}
	return a
}

func TestKingRosterCompatibility(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "king")
	c := join(t, f, b, nov, 2)
	old := army(nov)
	for i, a := range old.Assignments {
		if a.Role == "King" {
			old.Assignments[i].Role = "Marshal"
		}
	}
	ack := c.call("/assignments", "setup", old).expect(t, 200)
	if c.call("/assignments", "setup", army(nov)) != ack {
		t.Fatal("renamed role changed retry identity")
	}
	view := decoded[snapshot](t, c.call("/state", "", nil)).View
	kings := 0
	for _, p := range view.Pieces {
		if p.Role == "King" && p.Strength == 10 && p.Side == nov {
			kings++
		}
	}
	if kings != 1 {
		t.Fatalf("expected one King of strength 10, got %d", kings)
	}
}

func TestTwoClientsRestartAndFinish(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "create")
	if !reflect.DeepEqual(b, create(t, f, "create")) {
		t.Fatal("room creation not idempotent")
	}
	audience := f.client(b.ID, 1)
	if state := decoded[snapshot](t, audience.call("/watch", "", nil)); state.Phase != "waiting" || len(state.View.Pieces) != 0 {
		t.Fatal(state)
	}
	n := join(t, f, b, nov, 2)
	a := army(nov)
	receipt1 := n.call("/assignments", "setup", a).expect(t, 200)
	slices.Reverse(a.Assignments)
	if receipt1 != n.call("/assignments", "setup", a) {
		t.Fatal("roster ordering affected retries")
	}
	if v := decoded[snapshot](t, n.call("/state", "", nil)); v.Phase != "assigning" || v.View.Active != "" || !v.View.NovgorodReady || v.View.OrderReady {
		t.Fatal("started too early")
	}
	n.call("/moves", "early", moveInput{1, "novgorod-E4", "E7"}).expect(t, 409)
	o := join(t, f, b, order, 3)
	if v := decoded[snapshot](t, o.call("/state", "", nil)); v.View.Pieces[0].Role != "" {
		t.Fatal("first assignment leaked")
	}
	o.call("/assignments", "setup", army(order)).expect(t, 200)
	v := decoded[snapshot](t, n.call("/state", "", nil))
	if v.Phase != "playing" || v.View.First != v.View.Active {
		t.Fatal("not started")
	}
	turn := 1
	if v.View.Active == order {
		o.call("/moves", "opening", moveInput{turn, "order-B7", "B6"}).expect(t, 200)
		turn++
	}
	move := moveInput{turn, "novgorod-E4", "E7"}
	ack := n.call("/moves", "attack", move).expect(t, 200)
	if got := decoded[receipt](t, ack); got.Sequence != turn+2 {
		t.Fatal(got)
	}
	beforeN := n.call("/state", "", nil).expect(t, 200)
	beforeO := o.call("/state", "", nil).expect(t, 200)
	beforeHost := audience.call("/watch", "", nil).expect(t, 200)
	if n.call("/watch?side=novgorod", "", nil).status != 401 {
		t.Fatal("seat key can open the host view")
	}
	if x := decoded[snapshot](t, beforeHost); x.Seat != "" || x.Insignia != nil || len(x.View.Pieces) != 0 || len(x.History) != 0 || x.View.Played != 0 || x.View.First != "" || x.View.Active != "" {
		t.Fatal("the host sees setup progress, never the battle")
	}
	if audience.call("/watch?after=99", "", nil) != beforeHost {
		t.Fatal("the cursor counts turns for the host")
	}
	for _, r := range []response{beforeN, beforeO} {
		x := decoded[snapshot](t, r)
		clash := x.History[turn-1]
		if x.Insignia != nil {
			t.Fatal("agents read their roles from the view")
		}
		if !clash.Actor.Public || clash.Actor.Role != "Scout" || clash.Defender.Role != "Spy" {
			t.Fatal("combat hidden")
		}
		for _, p := range x.View.Pieces {
			if p.Public != (p.ID == move.ID) || (p.Role != "") != (p.Side == x.Seat || p.Public) {
				t.Fatal("rank leak", p)
			}
		}
		if (len(x.View.Legal) > 0) != (x.Seat == order) {
			t.Fatal("wrong actions")
		}
	}
	f.close()
	f = start(t, f.path)
	n, o, audience = f.client(b.ID, 2), f.client(b.ID, 3), f.client(b.ID, 1)
	if beforeN != n.call("/state", "", nil) || beforeO != o.call("/state", "", nil) || beforeHost != audience.call("/watch", "", nil) {
		t.Fatal("state changed on restart")
	}
	if ack != n.call("/moves", "attack", move) {
		t.Fatal("lost response retry")
	}
	n.call("/moves", "stale", move).expect(t, 409)
	n.call("/moves", "attack", moveInput{turn, "novgorod-E4", "E6"}).expect(t, 409)
	n.call("/assignments", "new", army(nov)).expect(t, 409)
	o.call("/moves", "attack", moveInput{turn + 1, "order-A7", "A4"}).expect(t, 200)
	n.call("/moves", "capture", moveInput{turn + 2, "novgorod-E4", "E8"}).expect(t, 200)
	if ack != n.call("/moves", "attack", move) || receipt1 != n.call("/assignments", "setup", a) {
		t.Fatal("late retry diverged")
	}
	o.call("/moves", "late", moveInput{turn + 3, "order-D9", "D8"}).expect(t, 409)
	end := decoded[snapshot](t, o.call(fmt.Sprintf("/state?after=%d", turn), "", nil))
	if end.Enemy != nil {
		t.Fatal("only the players' boards open the deployments")
	}
	if end.Phase != "finished" || end.View.Result.Winner != nov || end.View.Result.Reason != engine.FlagCaptured || len(end.History) != 2 || end.History[0].Outcome != engine.BothFall {
		t.Fatal("wrong ending")
	}
	final := audience.call("/watch", "", nil)
	if x := decoded[snapshot](t, final); x.Phase != "finished" || x.View.Result != (engine.Result{}) || x.Insignia != nil || x.Enemy != nil || len(x.View.Pieces) != 0 || len(x.History) != 0 {
		t.Fatal("the end must not open the board to the host")
	}
	f.close()
	f = start(t, f.path)
	if f.client(b.ID, 1).call("/watch", "", nil) != final {
		t.Fatal("end not persistent")
	}
}

func TestBoundaries(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "a")
	other := create(t, f, "b")
	invite := claim{Side: nov, Invitation: b.Invitations[nov]}
	c := f.client(b.ID, 2)
	c.call("/join", "", claim{Side: order, Invitation: b.Invitations[nov]}).expect(t, 401)
	f.client(other.ID, 2).call("/join", "", invite).expect(t, 401)
	f.client("", 2).call("", "create", struct{}{}).expect(t, 401)
	f.client(b.ID, 0).call("/state", "", nil).expect(t, 401)
	f.client(b.ID, 0).call("/join", "", invite).expect(t, 401)
	c.call("/state", "", nil).expect(t, 401)
	claimed := c.call("/join", "", invite).expect(t, 200)
	if retry := c.call("/join", "", invite); retry != claimed {
		t.Fatal("lost join response")
	}
	f.client(b.ID, 3).call("/join", "", invite).expect(t, 409)
	c.call("/join", "", claim{Side: order, Invitation: b.Invitations[order]}).expect(t, 409)
	f.client(other.ID, 2).call("/state", "", nil).expect(t, 401)
	f.client(b.ID, 1).call("/state", "", nil).expect(t, 401)
	c.call("/assignments", "", army(nov)).expect(t, 400)
	c.call("/assignments", "setup", army(order)).expect(t, 422)
	bad := army(nov)
	bad.Assignments[0].Role = "General"
	c.call("/assignments", "setup", bad).expect(t, 422)
	c.call("/assignments", "setup", army(nov)).expect(t, 200)
	c.call("/moves", "tamper", map[string]any{"turn": 1, "id": "novgorod-E4", "to": "E7", "role": "King", "side": "order"}).expect(t, 400)
	c.call("/moves", "large", moveInput{1, engine.PieceID(strings.Repeat("x", 17000)), "E7"}).expect(t, 400)
	c.call("/state?after=1", "", nil).expect(t, 400)
	if s := decoded[snapshot](t, c.call("/state?side=order", "", nil)); s.Seat != nov || s.View.OrderReady {
		t.Fatal("side override")
	}
}

func race(n int, do func(int) response) []response {
	replies := make([]response, n)
	gate := make(chan struct{})
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() { <-gate; replies[i] = do(i) })
	}
	close(gate)
	wg.Wait()
	return replies
}

func TestConcurrentCommandsAcrossConnections(t *testing.T) {
	a := start(t, "")
	b := create(t, a, "race")
	// Two independent HTTP services sharing one database, no process-local lock.
	other := start(t, a.path)
	n := join(t, a, b, nov, 2)
	o := join(t, other, b, order, 3)
	replies := race(16, func(i int) response {
		if i%2 == 0 {
			return n.call("/assignments", "lock", army(nov))
		}
		return o.call("/assignments", "lock", army(order))
	})
	for i, r := range replies {
		r.expect(t, 200)
		if r != replies[i%2] {
			t.Fatal("duplicate start")
		}
	}
	if replies[0] == replies[1] {
		t.Fatal("identical sequence")
	}
	v := decoded[snapshot](t, n.call("/state", "", nil))
	owner, wrong := 2, 3
	if v.View.Active == order {
		owner, wrong = 3, 2
	}
	current := a.client(b.ID, owner)
	moves := decoded[snapshot](t, current.call("/state", "", nil)).View.Legal
	makeMove := func(i int) moveInput { m := moves[i]; return moveInput{m.Turn, m.ID, m.To} }
	a.client(b.ID, wrong).call("/moves", "wrong", makeMove(0)).expect(t, 409)
	peers := []client{current, other.client(b.ID, owner)}
	replies = race(16, func(i int) response { return peers[i%2].call("/moves", "same", makeMove((i/2)%2)) })
	successes := 0
	for _, r := range replies {
		if r.status == 200 {
			successes++
		} else {
			r.expect(t, 409)
		}
	}
	if successes != 8 {
		t.Fatal(successes)
	}
	next := a.client(b.ID, wrong)
	moves = decoded[snapshot](t, next.call("/state", "", nil)).View.Legal
	peers = []client{next, other.client(b.ID, wrong)}
	replies = race(16, func(i int) response { return peers[i%2].call("/moves", fmt.Sprintf("move%d", i), makeMove(i%2)) })
	successes = 0
	for _, r := range replies {
		if r.status == 200 {
			successes++
		} else {
			r.expect(t, 409)
		}
	}
	if successes != 1 {
		t.Fatal(successes)
	}
	if s := decoded[snapshot](t, next.call("/state", "", nil)); s.View.Played != 2 || len(s.History) != 2 {
		t.Fatal("duplicate moves")
	}
}

func TestRollbackAndJournalIntegrity(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "test")
	c := join(t, f, b, nov, 2)
	before := c.call("/state", "", nil)
	db := f.server.db
	if _, err := db.Exec("CREATE TRIGGER fail BEFORE UPDATE OF head ON battles BEGIN SELECT RAISE(ABORT,'private storage failure'); END"); err != nil {
		t.Fatal(err)
	}
	r := c.call("/assignments", "lock", army(nov)).expect(t, 500)
	if strings.Contains(r.data, "private") || c.call("/state", "", nil) != before {
		t.Fatal("partial commit or error leak")
	}
	if _, err := db.Exec("DROP TRIGGER fail"); err != nil {
		t.Fatal(err)
	}
	c.call("/assignments", "lock", army(nov)).expect(t, 200)
	for _, q := range []string{"DELETE FROM events", "UPDATE events SET seq=42"} {
		if _, err := db.Exec(q); err == nil {
			t.Fatal("mutable journal")
		}
	}
	if _, err := db.Exec("UPDATE battles SET head=2"); err != nil {
		t.Fatal(err)
	}
	c.call("/state", "", nil).expect(t, 500)
}

func TestConcurrentSeatClaimAndSetupRestart(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "setup")
	replies := race(12, func(i int) response {
		return f.client(b.ID, i+2).call("/join", "", claim{Side: nov, Invitation: b.Invitations[nov]})
	})
	winner := 0
	for i, r := range replies {
		if r.status == 200 && winner == 0 {
			winner = i + 2
			continue
		}
		r.expect(t, 409)
	}
	if winner == 0 {
		t.Fatal("no seat claimed")
	}
	f.client(b.ID, winner).call("/assignments", "setup", army(nov)).expect(t, 200)
	f.close()
	f = start(t, f.path)
	f.client(b.ID, winner).call("/join", "", claim{Side: nov, Invitation: b.Invitations[nov]}).expect(t, 200)
	for i := range replies {
		status := 401
		if i+2 == winner {
			status = 200
		}
		f.client(b.ID, i+2).call("/state", "", nil).expect(t, status)
	}
	if !reflect.DeepEqual(create(t, f, "setup"), b) {
		t.Fatal("lost invitations on restart")
	}
	join(t, f, b, order, 20).call("/assignments", "setup", army(order)).expect(t, 200)
	if got := decoded[snapshot](t, f.client(b.ID, winner).call("/state", "", nil)); got.Phase != "playing" || got.View.Played != 0 {
		t.Fatal(got.Phase)
	}
}

func TestInvalidRequests(t *testing.T) {
	if s, err := Open(filepath.Join(t.TempDir(), "invalid"), ""); err == nil {
		s.Close()
		t.Fatal("missing host key")
	}
	f := start(t, "")
	f.client("", 1).call("", "setup", map[string]bool{"extra": true}).expect(t, 400)
	f.client("invalid", 0).call("/watch", "", nil).expect(t, 404)
	f.client(strings.Repeat("a", 32), 1).call("/watch", "", nil).expect(t, 404)
	b := create(t, f, "test")
	c := join(t, f, b, nov, 2)
	c.call("/assignments", "setup", roster{}).expect(t, 422)
	a := army(nov)
	a.Assignments[0].Role = "Ghost"
	c.call("/assignments", "setup", a).expect(t, 422)
	c.call("/moves", "move", moveInput{1, "novgorod-A4", "Z1"}).expect(t, 400)
	c.call("/state?after=wrong", "", nil).expect(t, 400)
}

func TestHostArmySize(t *testing.T) {
	f := start(t, "")
	host := f.client("", 1)
	host.call("", "invalid-size", map[string]int{"size": 30}).expect(t, 400)
	b := decoded[room](t, host.call("", "compact-room", map[string]int{"size": 20}))
	c := join(t, f, b, nov, 2)
	s := decoded[snapshot](t, c.call("/state", "", nil))
	if s.View.ArmySize != 20 || len(s.View.Pieces) != 40 {
		t.Fatal("wrong formation")
	}
	c.call("/assignments", "invalid-roster", army(nov)).expect(t, 422)
}

func TestRejectedFlagCanBeReassigned(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "approach")
	c := join(t, f, b, nov, 2)
	a := army(nov)
	// Exchange three Traps for the guards west, east and south of E3.
	for i, j := range map[int]int{0: 23, 2: 25, 8: 14} {
		x, y := &a.Assignments[i], &a.Assignments[j]
		x.Role, y.Role = y.Role, x.Role
	}
	r := c.call("/assignments", "sealed", a)
	r.expect(t, 422)
	if !strings.Contains(r.data, "Open approach") {
		t.Fatal(r.data)
	}
	c.call("/assignments", "corrected", army(nov)).expect(t, 200)
}
