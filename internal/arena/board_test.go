package arena

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"lastenclave/engine"
)

func TestPublicBoard(t *testing.T) {
	f := start(t, "")
	h := f.server.WithBoard(os.DirFS("../../web"))
	for path, want := range map[string]int{
		"": 303, "?battle=exhibition": 200, "src/main.js": 200, "src/battle-player.js": 200, "style.css": 200, "art/mail.webp": 200,
		"src/": 404, "art/": 404, "package.json": 404, "node_modules/.package-lock.json": 404,
		"tests/camera.test.js": 404, "src/%2e%2e%2fpackage.json": 404,
	} {
		rr := httptest.NewRecorder()
		h.ServeHTTP(rr, httptest.NewRequest("GET", "/board/"+path, nil))
		if rr.Code != want {
			t.Errorf("board %q: %d", path, rr.Code)
		}
	}
	viewer := client{url: f.http.URL, http: f.http.Client()}
	sample := decoded[snapshot](t, viewer.call("/v1/exhibition", "", nil))
	if len(sample.Insignia) != engine.ArmySize || sample.Insignia["order-E8"] != "" || sample.Insignia["novgorod-J3"] != "King" {
		t.Fatal("the sample must show one deployment")
	}
	if sample.Phase != "finished" || len(sample.History) != 5 || sample.Seat != nov || sample.View.Result.Winner != nov ||
		sample.View.Result.Reason != engine.FlagCaptured || len(sample.View.Pieces) != 2*engine.ArmySize-4 || sample.History[3].Outcome != engine.BothFall {
		t.Fatal("unexpected exhibition")
	}
	for _, p := range sample.View.Pieces {
		if (p.Role != "") != (p.Public || p.Side == nov) || p.Public && (p.ID != "novgorod-E4" || p.At != "E8") {
			t.Fatal("wrong final reveal", p)
		}
	}
}

func TestFollowHostRoom(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "watch")
	viewer := f.client(b.ID, 1)
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	out := make(chan response, 1)
	go func() {
		r := httptest.NewRequestWithContext(ctx, "GET", viewer.url+"/watch?after=0&phase=waiting&ready=0&follow=1", nil)
		r.Header.Set("Authorization", "Bearer "+viewer.key)
		w := httptest.NewRecorder()
		f.server.Handler().ServeHTTP(w, r)
		out <- response{w.Code, w.Body.String()}
	}()
	for {
		f.server.turns.mu.Lock()
		n := len(f.server.turns.rooms[b.ID])
		f.server.turns.mu.Unlock()
		if n > 0 {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal("missing subscription")
		case <-time.After(time.Millisecond):
		}
	}
	player := join(t, f, b, nov, 5)
	if p := decoded[snapshot](t, <-out); p.Phase != "assigning" || !p.Joined[nov] {
		t.Fatal("join did not wake the host")
	}
	player.call("/assignments", "assign", army(nov)).expect(t, 200)
	p := decoded[snapshot](t, viewer.call("/watch?after=0&follow=1&phase=assigning&ready=1&side=novgorod", "", nil))
	if p.Seat != "" || !p.View.NovgorodReady || len(p.History) != 0 || len(p.View.Legal) != 0 || len(p.View.Pieces) != 0 || p.Insignia != nil {
		t.Fatal("a host without a seat gets setup progress alone")
	}
}

func TestPrivateBoardOwnership(t *testing.T) {
	s := withGoogle(t)
	session := browserSession(t, s, "host")
	other := browserSession(t, s, "other")
	id, err := s.createBattle(t.Context(), "private", "host", choice{"peipus", "order", private, 30, 1, 40})
	if err != nil {
		t.Fatal(err)
	}
	path := "/v1/battles/" + id + "/watch?side=order"
	device, err := s.issue(t.Context(), "device", "host", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	read := func(cookie *http.Cookie) int {
		r := httptest.NewRequest("GET", path, nil)
		if cookie != nil {
			r.AddCookie(cookie)
		}
		r.Header.Set("Authorization", "Bearer "+device+"."+testKey(7))
		rr := httptest.NewRecorder()
		s.Handler().ServeHTTP(rr, r)
		return rr.Code
	}
	if read(nil) != 401 || read(other) != 401 || read(session) != 200 {
		t.Fatal("host session required, including with a paired credential")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	r := httptest.NewRequestWithContext(ctx, "GET", path+"&after=0&follow=1&phase=waiting&ready=0", nil)
	r.AddCookie(session)
	got := make(chan int, 1)
	go func() {
		rr := httptest.NewRecorder()
		s.Handler().ServeHTTP(rr, r)
		got <- rr.Code
	}()
	for {
		s.turns.mu.Lock()
		active := len(s.turns.rooms[id]) > 0
		s.turns.mu.Unlock()
		if active {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal("missing subscription")
		case <-time.After(time.Millisecond):
		}
	}
	form(t, s, "/connect/logout", localOrigin, "", session, 303)
	h := httptest.NewServer(s.Handler())
	defer h.Close()
	c := client{url: h.URL + "/v1/battles/" + id, key: device + "." + testKey(7), http: h.Client()}
	c.call("/join", "", claim{Invitation: s.playerInvitation(id, host)}).expect(t, 200)
	if code := <-got; code != 401 {
		t.Fatal("logged-out watcher", code)
	}
	if read(browserSession(t, s, "host")) != 200 {
		t.Fatal("could not reconnect")
	}
}

// Two accounts play each other in the browser. Each one watches from its own
// side and learns an enemy rank only from the combat that reveals it.
func TestOpponentsWatchTheirOwnSide(t *testing.T) {
	s := withGoogle(t)
	id, err := s.createBattle(t.Context(), "friends", "host", choice{"peipus", string(nov), private, 30, 1, 40})
	if err != nil {
		t.Fatal(err)
	}
	b := room{ID: id, Invitations: map[engine.Side]string{nov: s.playerInvitation(id, host), order: s.playerInvitation(id, guest)}}
	h := httptest.NewServer(s.Handler())
	defer h.Close()
	sessions := map[string]*http.Cookie{}
	for _, name := range []string{"host", "friend", "stranger"} {
		sessions[name] = browserSession(t, s, name)
	}
	watch := func(name, query string) response {
		r := httptest.NewRequest("GET", "/v1/battles/"+b.ID+"/watch"+query, nil)
		r.AddCookie(sessions[name])
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, r)
		return response{w.Code, w.Body.String()}
	}
	seat := func(account string, side engine.Side, n int) client {
		device, err := s.issue(t.Context(), "device", account, time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		c := client{url: h.URL + "/v1/battles/" + b.ID, key: device + "." + testKey(n), http: h.Client()}
		c.call("/join", "", claim{Invitation: b.Invitations[side]}).expect(t, 200)
		return c
	}
	if p := decoded[snapshot](t, watch("host", "")); p.Seat != "" || len(p.View.Pieces) != 0 {
		t.Fatal("no seat yet")
	}
	watch("friend", "").expect(t, 401)
	if err := s.accept(t.Context(), id, "friend", true); err != nil {
		t.Fatal(err)
	}
	if err := s.accept(t.Context(), id, "stranger", true); err != errTaken {
		t.Fatal("the link works once", err)
	}
	agents := map[engine.Side]client{nov: seat("host", nov, 2), order: seat("friend", order, 3)}
	names := map[engine.Side]string{nov: "host", order: "friend"}

	// Each revealed piece maps to the turn that revealed it.
	over := false
	check := func(revealed map[engine.PieceID]int) {
		t.Helper()
		watch("stranger", "").expect(t, 401)
		for side, name := range names {
			// Asking for the other side must not change anything.
			for _, query := range []string{"", "?side=novgorod", "?side=order"} {
				p := decoded[snapshot](t, watch(name, query))
				if p.Seat != side || len(p.View.Legal) != 0 {
					t.Fatal("wrong side", name, query, p.Seat)
				}
				for id := range p.Insignia {
					if !strings.HasPrefix(string(id), string(side)+"-") {
						t.Fatal("enemy deployment leaked", id)
					}
				}
				if !over && p.Enemy != nil {
					t.Fatal("enemy deployment opened before the end")
				}
				if over && (len(p.Enemy) != engine.ArmySize || !reflect.DeepEqual(p.Enemy, decoded[snapshot](t, watch(names[p.Seat.Other()], "")).Insignia)) {
					t.Fatal("both deployments open when the battle ends", p.Enemy)
				}
				leaked := func(v engine.VisiblePiece, turn int) bool {
					since, open := revealed[v.ID]
					return v.Side != side && (!open || turn < since) && (v.Role != "" || v.Strength != 0 || v.Public)
				}
				for _, v := range p.View.Pieces {
					if leaked(v, p.View.Played) {
						t.Fatal("enemy rank leaked", v)
					}
				}
				for _, e := range p.History {
					if leaked(e.Actor, e.Turn) || e.Defender != nil && leaked(*e.Defender, e.Turn) {
						t.Fatal("enemy rank leaked in history", e)
					}
				}
			}
		}
	}
	check(nil)
	for side, c := range agents {
		c.call("/assignments", "setup", army(side)).expect(t, 200)
		check(nil)
	}
	p := decoded[snapshot](t, watch("host", ""))
	if len(p.Insignia) != engine.ArmySize || p.Insignia["novgorod-E4"] != "Scout" {
		t.Fatal("own deployment missing")
	}
	turn := 1
	if p.View.Active == order {
		agents[order].call("/moves", "opening", moveInput{turn, "order-B7", "B6"}).expect(t, 200)
		turn++
	}
	// Quiet turns first, so the reveal must not rewrite the Scout's earlier move.
	for _, m := range []struct {
		side     engine.Side
		id       engine.PieceID
		from, to string
	}{{nov, "novgorod-E4", "E4", "E5"}, {order, "order-J7", "J7", "J6"}} {
		agents[m.side].call("/moves", "quiet-"+m.to, moveInput{turn, m.id, m.to}).expect(t, 200)
		turn++
		check(nil)
	}
	agents[nov].call("/moves", "attack", moveInput{turn, "novgorod-E4", "E7"}).expect(t, 200)
	revealed := map[engine.PieceID]int{"novgorod-E4": turn, "order-E7": turn}
	check(revealed)
	for side := range names {
		clash := decoded[snapshot](t, watch(names[side], "")).History[turn-1]
		if clash.Actor.Role != "Scout" || clash.Defender.Role != "Spy" {
			t.Fatal("both sides must see the reveal")
		}
	}
	agents[order].call("/moves", "reply", moveInput{turn + 1, "order-A7", "A4"}).expect(t, 200)
	agents[nov].call("/moves", "capture", moveInput{turn + 2, "novgorod-E4", "E8"}).expect(t, 200)
	// The turns still tell only what combat revealed. The deployments open apart.
	revealed["order-A7"], revealed["novgorod-A4"], revealed["order-E8"] = turn+1, turn+1, turn+2
	over = true
	check(revealed)
}

// One account may run both agents. It still watches a single side at a time.
func TestSameAccountPicksOneSide(t *testing.T) {
	s := withGoogle(t)
	// The older kind of battle, with one invitation per side.
	b, err := s.create(t.Context(), "solo", 40)
	if err != nil {
		t.Fatal(err)
	}
	session := browserSession(t, s, "solo")
	device, err := s.issue(t.Context(), "device", "solo", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	for i, side := range []engine.Side{nov, order} {
		key := device + "." + testKey(i+2)
		if _, err := s.join(t.Context(), b.ID, key, claim{Side: side, Invitation: b.Invitations[side]}); err != nil {
			t.Fatal(err)
		}
	}
	unlink := func() {
		t.Helper()
		if _, err := s.db.Exec("DELETE FROM seat_accounts WHERE side='order'"); err != nil {
			t.Fatal(err)
		}
	}
	// Seats claimed by an older server have no account until their client acts.
	unlink()
	if p, err := s.state(t.Context(), b.ID, "", 0, session.Value, order); err != nil || p.Seat != nov {
		t.Fatal("only the linked seat may be watched", err)
	}
	h := httptest.NewServer(s.Handler())
	defer h.Close()
	agent := client{url: h.URL + "/v1/battles/" + b.ID, key: device + "." + testKey(3), http: h.Client()}
	browser := client{url: agent.url, http: h.Client(), cookie: session}
	const follow = "/watch?side=order&follow=1&after=0&phase=assigning&seat=novgorod&ready="
	// A regained seat ends the poll although phase, turn and readiness are the same.
	agent.call("/join", "", claim{Side: order, Invitation: b.Invitations[order]}).expect(t, 200)
	if p := decoded[snapshot](t, browser.call(follow+"2", "", nil)); p.Seat != order {
		t.Fatal("seat change missed")
	}
	// Any command links it too. A running agent does not repeat its join.
	unlink()
	agent.call("/assignments", "setup", army(order)).expect(t, 200)
	if p := decoded[snapshot](t, browser.call(follow+"3", "", nil)); p.Seat != order || len(p.Insignia) != engine.ArmySize {
		t.Fatal("command did not link the seat")
	}
	for want, seat := range map[engine.Side]engine.Side{nov: nov, order: order, "": nov, "both": nov} {
		if p, err := s.state(t.Context(), b.ID, "", 0, session.Value, want); err != nil || p.Seat != seat {
			t.Fatal(want, p.Seat, err)
		}
	}
}

// A creator who gave both seats away must not learn when turns happen.
func TestTurnsDoNotWakeHost(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "quiet")
	seats := map[engine.Side]client{nov: join(t, f, b, nov, 2), order: join(t, f, b, order, 3)}
	for side, c := range seats {
		c.call("/assignments", "setup", army(side)).expect(t, 200)
	}
	host := f.client(b.ID, 1)
	host.http = &http.Client{Timeout: 400 * time.Millisecond}
	got := make(chan response, 1)
	go func() { got <- host.call("/watch?follow=1&after=0&phase=playing&ready=4&seat=", "", nil) }()
	time.Sleep(100 * time.Millisecond)
	first := decoded[snapshot](t, seats[nov].call("/state", "", nil)).View.Active
	move := map[engine.Side]moveInput{nov: {1, "novgorod-B4", "B5"}, order: {1, "order-B7", "B6"}}[first]
	seats[first].call("/moves", "one", move).expect(t, 200)
	if r := <-got; r.status != 0 {
		t.Fatal("the turn ended the host's poll", r.status)
	}
}

// The public proxy lists battle routes by hand. A renamed route would 404 there
// while every local test passes.
func TestProxyAllowsBattleRoutes(t *testing.T) {
	config, err := os.ReadFile("../../deploy/Caddyfile.example")
	if err != nil {
		t.Fatal(err)
	}
	source, err := os.ReadFile("http.go")
	if err != nil {
		t.Fatal(err)
	}
	routes := regexp.MustCompile(`/v1/battles/\{id\}/(\w+)"`).FindAllSubmatch(source, -1)
	listed := regexp.MustCompile(`/v1/battles/\*/(\w+)`).FindAllSubmatch(config, -1)
	if len(routes) == 0 || len(routes) != len(listed) {
		t.Fatalf("%d battle routes, %d in the proxy", len(routes), len(listed))
	}
	for _, r := range routes {
		if !strings.Contains(string(config), "/v1/battles/*/"+string(r[1])) {
			t.Errorf("proxy blocks %s", r[1])
		}
	}
}
