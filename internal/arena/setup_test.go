package arena

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"lastenclave/engine"
)

type table struct {
	*testing.T
	s        *Server
	http     *httptest.Server
	id, link string
	host     *http.Cookie
	friend   *http.Cookie
}

func newTable(t *testing.T, side string) *table {
	t.Helper()
	return newBattle(t, side, private)
}

func newBattle(t *testing.T, side, visibility string) *table {
	t.Helper()
	s := withGoogle(t)
	h := httptest.NewServer(s.Handler())
	t.Cleanup(h.Close)
	b := &table{T: t, s: s, http: h, host: browserSession(t, s, "host"), friend: browserSession(t, s, "friend")}
	connectAgent(t, s, "host", "friend", "stranger")
	form(t, s, "/connect/name", localOrigin, "name=Host+One", b.host, 303)
	path := form(t, s, "/connect/battle", localOrigin, "request="+randomToken()+"&side="+side+"&visibility="+visibility, b.host, 303).Header().Get("Location")
	b.id = strings.TrimPrefix(path, "/battle/")
	page := b.page(b.host)
	b.link = strings.TrimPrefix(regexp.MustCompile(localOrigin+`/join/[2-9A-Z]{6}\b`).FindString(page), localOrigin)
	if (b.link != "") != (visibility == private) {
		t.Fatal("only a private battle has a link")
	}
	return b
}

func (b *table) page(c *http.Cookie) string {
	b.Helper()
	return form(b.T, b.s, "/battle/"+b.id, "", "", c, 200).Body.String()
}

func (b *table) watch(c *http.Cookie) snapshot {
	b.Helper()
	browser := client{url: b.http.URL + "/v1/battles/" + b.id, http: b.http.Client(), cookie: c}
	return decoded[snapshot](b.T, browser.call("/watch", "", nil))
}

// agent connects the way the prompt on the account's own page says: by code alone.
func (b *table) agent(account string, c *http.Cookie, n int) (client, claim) {
	b.Helper()
	found := regexp.MustCompile("Play battle "+b.id+" in Fog of Kings as ([^\"]+)\"").FindAllStringSubmatch(b.page(c), -1)
	if len(found) != 1 {
		b.Fatal("each player gets exactly one prompt", len(found))
	}
	device, err := b.s.issue(b.Context(), "device", account, time.Hour)
	if err != nil {
		b.Fatal(err)
	}
	return client{url: b.http.URL + "/v1/battles/" + b.id, key: device + "." + testKey(n), http: b.http.Client()}, claim{Player: html.UnescapeString(found[0][1])}
}

func seatOf(t *testing.T, r response) engine.Side {
	t.Helper()
	return decoded[map[string]engine.Side](t, r)["seat"]
}

func TestCreatorPicksArmy(t *testing.T) {
	for _, side := range []engine.Side{nov, order} {
		b := newTable(t, string(side))
		if p := b.watch(b.host).Players; p.You.Side != side || p.Opponent.Side != opponent(side) || p.Opponent.Here {
			t.Fatal("armies are known from the start", p)
		}
		form(t, b.s, b.link, localOrigin, "", b.friend, 303)
		friend, invite := b.agent("friend", b.friend, 3)
		if got := seatOf(t, friend.call("/join", "", invite)); got != opponent(side) {
			t.Fatal("friend", got)
		}
		mine, own := b.agent("host", b.host, 2)
		if got := seatOf(t, mine.call("/join", "", own)); got != side {
			t.Fatal("host", got)
		}
	}
}

func TestSidesAreDrawnAfterBothAgentsConnect(t *testing.T) {
	drawn := map[engine.Side]int{}
	for range 24 {
		b := newTable(t, random)
		form(t, b.s, b.link, localOrigin, "", b.friend, 303)
		friend, invite := b.agent("friend", b.friend, 3)
		if side := seatOf(t, friend.call("/join", "", invite)); side != "" {
			t.Fatal("drawn too early", side)
		}
		if side := seatOf(t, friend.call("/join", "", invite)); side != "" {
			t.Fatal("a repeated join must not trigger the draw", side)
		}
		early := decoded[snapshot](t, friend.call("/state", "", nil))
		if early.Seat != "" || early.Phase != "waiting" || len(early.View.Pieces) != 0 {
			t.Fatal("unexpected state before the draw", early)
		}
		friend.call("/assignments", "early", army(nov)).expect(t, 409)
		if p := b.watch(b.host).Players; !p.Opponent.Connected || p.Opponent.Side != "" || p.You.Connected || p.You.Side != "" {
			t.Fatal("wrong progress", p)
		}
		waiting := make(chan response, 1)
		go func() { waiting <- friend.call("/wait", "", nil) }()
		mine, own := b.agent("host", b.host, 2)
		side := seatOf(t, mine.call("/join", "", own))
		if side == "" {
			t.Fatal("no draw")
		}
		drawn[side]++
		if p := decoded[snapshot](t, <-waiting); p.Seat != opponent(side) {
			t.Fatal("the waiting agent must learn its side", p.Seat)
		}
		if seatOf(t, mine.call("/join", "", own)) != side || seatOf(t, friend.call("/join", "", invite)) != opponent(side) {
			t.Fatal("the draw changed on a repeated join")
		}
		if b.watch(b.host).Seat != side || b.watch(b.friend).Seat != opponent(side) {
			t.Fatal("each browser follows its own agent")
		}
		friend.call("/assignments", "setup", army(opponent(side))).expect(t, 200)
	}
	if drawn[nov] == 0 || drawn[order] == 0 {
		t.Fatal("not random", drawn)
	}
}

func TestOpponentLink(t *testing.T) {
	b := newTable(t, random)
	stranger := browserSession(t, b.s, "stranger")
	hostPage := b.page(b.host)
	if strings.Contains(hostPage, b.s.playerInvitation(b.id, guest)) {
		t.Fatal("the creator must not hold the opponent's invitation")
	}
	wrong := "/join/222222"
	form(t, b.s, b.link+"/"+strings.Repeat("0", 32), "", "", b.friend, 404)
	form(t, b.s, wrong, "", "", b.friend, 404)
	form(t, b.s, wrong, localOrigin, "", b.friend, 404)
	form(t, b.s, "/battle/"+b.id, "", "", b.friend, 404)
	form(t, b.s, b.link, "https://evil.invalid", "", b.friend, 403)
	form(t, b.s, b.link, localOrigin, "", nil, 401)

	// Opening the link takes nothing, signed in or not.
	visit := form(t, b.s, b.link, "", "", nil, 200)
	if !strings.Contains(visit.Body.String(), "Continue with Google") || visit.Result().Cookies()[0].Value != b.link {
		t.Fatal("a visitor must sign in and come back")
	}
	form(t, b.s, b.link, "", "", b.host, 303)
	form(t, b.s, b.link, localOrigin, "", b.host, 303)
	if !strings.Contains(form(t, b.s, b.link, "", "", stranger, 200).Body.String(), "Take the seat") || b.watch(b.host).Players.Opponent.Here {
		t.Fatal("a visit took the seat")
	}
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	form(t, b.s, b.link, "", "", b.friend, 303)
	for _, origin := range []string{"", localOrigin} {
		if body := form(t, b.s, b.link, origin, "", stranger, 409).Body.String(); !strings.Contains(body, "already has both") || regexp.MustCompile(`[0-9a-f]{64}`).MatchString(body) {
			t.Fatal("a used link")
		}
	}
	if strings.Contains(b.page(b.host), b.link) || strings.Contains(b.page(b.friend), b.link) {
		t.Fatal("a used link is still offered")
	}
	// Even with the other invitation from an older prompt, an account joins as itself only.
	mine, own := b.agent("host", b.host, 2)
	theirs := claim{Invitation: b.s.playerInvitation(b.id, guest)}
	mine.call("/join", "", theirs).expect(t, 401)
	mine.call("/join", "", own).expect(t, 200)
	mine.key = mine.key[:65] + testKey(9)
	mine.call("/join", "", own).expect(t, 409)
	form(t, b.s, "/connect/battle", localOrigin, "request="+randomToken()+"&side=both&visibility=open", b.host, 400)
	form(t, b.s, "/connect/battle", localOrigin, "request="+randomToken()+"&side=order&visibility=all", b.host, 400)
}

func TestReturnAfterSignIn(t *testing.T) {
	s := withGoogle(t)
	link := "/join/" + strings.Repeat("a", 32) + "/" + strings.Repeat("b", 32)
	for value, want := range map[string]string{link: link, "": "/connect", "//evil.invalid": "/connect", "/connect/logout": "/connect", link + "/x": "/connect"} {
		r := httptest.NewRequest("GET", localOrigin+"/api/auth/google/callback", nil)
		if value != "" {
			r.AddCookie(s.google.cookie("next", value, time.Minute))
		}
		if got := s.next(httptest.NewRecorder(), r); got != want {
			t.Fatal(value, got)
		}
	}
}

func TestPrivateBattleIsListedNowhere(t *testing.T) {
	b := newBattle(t, string(nov), private)
	arena := func(c *http.Cookie) string {
		t.Helper()
		return form(t, b.s, "/connect", "", "", c, 200).Body.String()
	}
	if strings.Contains(arena(b.friend), b.id) || !strings.Contains(arena(b.host), b.id) {
		t.Fatal("a private battle belongs in its creator's list alone")
	}
	// Knowing the battle ID is not enough, and the answer does not confirm it.
	unknown := "/battle/" + strings.Repeat("0", 32)
	for _, path := range []string{"", "/accept", "/cancel"} {
		origin := localOrigin
		if path == "" {
			origin = ""
		}
		if form(t, b.s, "/battle/"+b.id+path, origin, "", b.friend, 404).Body.String() != form(t, b.s, unknown+path, origin, "", b.friend, 404).Body.String() {
			t.Fatal("the answer confirms a private battle", path)
		}
	}
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	if strings.Contains(arena(browserSession(t, b.s, "stranger")), b.id) || !strings.Contains(arena(b.friend), b.id) {
		t.Fatal("after accepting only the two players see it")
	}
}

// Two accounts on one computer share its only connection. The second prompt must
// not quietly seat its agent on the first one's side.
func TestPromptOfAnotherAccount(t *testing.T) {
	b := newTable(t, string(nov))
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	mine, own := b.agent("host", b.host, 2)
	joined := decoded[seated](t, mine.call("/join", "", own))
	if joined.Player != "Host One" || joined.Seat != nov || !strings.Contains(joined.Guide, "compare player") {
		t.Fatal(joined)
	}
	_, theirs := b.agent("friend", b.friend, 3)
	r := mine.call("/join", "", theirs)
	r.expect(t, 409)
	if body := r.data; !strings.Contains(body, "wrong_player") || !strings.Contains(body, "Host One") || strings.Contains(body, "seat\"") {
		t.Fatal(body)
	}
	if b.watch(b.friend).Players.You.Connected {
		t.Fatal("the friend's agent is not here yet")
	}
	// The same prompt in a new chat resumes, in any letter case.
	mine.call("/join", "", claim{Player: "host one"}).expect(t, 200)

	// Without an agent on the account there is no prompt to copy by mistake.
	form(t, b.s, "/connect/revoke", localOrigin, "", b.friend, 200)
	if page := b.page(b.friend); strings.Contains(page, "Play battle") || !strings.Contains(page, "has no agent yet") {
		t.Fatal("a prompt without an agent")
	}
}

func TestWaysIntoABattle(t *testing.T) {
	b := newTable(t, string(nov))
	arena := func(c *http.Cookie) string { return form(t, b.s, "/connect", "", "", c, 200).Body.String() }
	if body := arena(b.friend); !strings.Contains(body, "Light a signal fire") || strings.Contains(body, "/accept") {
		t.Fatal("empty arena")
	}
	for against, want := range map[string]string{"private": private, "open": open, "own": own, "": private, "nonsense": private} {
		body := form(t, b.s, "/connect/new?against="+against, "", "", b.friend, 200).Body.String()
		if strings.Contains(arena(b.friend), "against="+against+"\"") != (against == want) || !strings.Contains(body, "name=\"visibility\" value=\""+want+"\" checked") || strings.Count(body, "name=\"visibility\"") != 3 {
			t.Fatal(against)
		}
	}
	form(t, b.s, "/connect/battle", localOrigin, "request="+randomToken()+"&side=random&visibility=open", b.host, 303)
	if body := arena(b.friend); !strings.Contains(body, "1 commander is already waiting") || !strings.Contains(body, "/accept") {
		t.Fatal("a waiting commander")
	}
}

func TestPlayBothSides(t *testing.T) {
	for _, visibility := range []string{private, open} {
		b := newBattle(t, random, visibility)
		both := "/battle/" + b.id + "/both"
		if !strings.Contains(b.page(b.host), both) {
			t.Fatal("no way to play alone")
		}
		form(t, b.s, both, localOrigin, "", nil, 401)
		form(t, b.s, both, "https://evil.invalid", "", b.host, 403)
		form(t, b.s, both, localOrigin, "", b.friend, 404)
		form(t, b.s, both, localOrigin, "", b.host, 303)
		page := b.page(b.host)
		for _, army := range armies {
			if !strings.Contains(page, "Play battle "+b.id+" in Fog of Kings as "+army.The+"\"") {
				t.Fatal("prompt for", army.Name)
			}
		}
		if strings.Contains(page, both) || strings.Contains(page, "/join/") {
			t.Fatal("the seat is no longer free")
		}
		if strings.Contains(form(t, b.s, "/connect", "", "", b.friend, 200).Body.String(), b.id) {
			t.Fatal("still listed")
		}
		device, err := b.s.issue(t.Context(), "device", "host", time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		for i, side := range []engine.Side{nov, order} {
			c := client{url: b.http.URL + "/v1/battles/" + b.id, key: device + "." + testKey(i+2), http: b.http.Client()}
			if got := decoded[seated](t, c.call("/join", "", claim{Side: side})).Seat; got != side {
				t.Fatal("seat", got, side)
			}
		}
	}
	// Too late once somebody has come: an opponent or the first agent.
	b := newTable(t, string(nov))
	mine, own := b.agent("host", b.host, 2)
	mine.call("/join", "", own).expect(t, 200)
	form(t, b.s, "/battle/"+b.id+"/both", localOrigin, "", b.host, 303)
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	form(t, b.s, "/battle/"+b.id+"/both", localOrigin, "", b.host, 303)
	if p := b.watch(b.host).Players; p.Opponent.Name == "Host One" || !p.Opponent.Here {
		t.Fatal(p)
	}
	form(t, b.s, "/battle/"+b.id+"/nonsense", localOrigin, "", b.host, 404)
	b.page(b.host) // Not canceled by an unknown action.
}

func TestBattleCodes(t *testing.T) {
	for range 3000 {
		if c := newCode(); !battleID.MatchString(c) || strings.ContainsAny(c, "01ILO") {
			t.Fatal("bad code", c)
		}
	}
	// One account runs both sides, so each prompt names one, even after a draw.
	b := newBattle(t, random, own)
	page := b.page(b.host)
	for _, army := range armies {
		if !strings.Contains(page, "Play battle "+b.id+" in Fog of Kings as "+army.The+"\"") {
			t.Fatal("prompt for", army.Name)
		}
	}
	device, err := b.s.issue(t.Context(), "device", "host", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	agent := func(n int) client {
		return client{url: b.http.URL + "/v1/battles/" + b.id, key: device + "." + testKey(n), http: b.http.Client()}
	}
	agent(2).call("/join", "", claim{}).expect(t, 409)
	agent(2).call("/join", "", claim{Side: order}).expect(t, 200)
	agent(2).call("/join", "", claim{}).expect(t, 200) // Known by its key now.
	agent(3).call("/join", "", claim{Side: order}).expect(t, 409)
	joined := decoded[seated](t, agent(3).call("/join", "", claim{Side: nov}))
	if joined.Seat != nov || !strings.Contains(joined.Guide, "wait_for_turn") || agent(2).call("/state", "", nil).status != 200 {
		t.Fatal("seat and guide", joined)
	}
	// The code gives a stranger's agent nothing.
	other, err := b.s.issue(t.Context(), "device", "stranger", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	stranger := agent(4)
	stranger.key = other + "." + testKey(4)
	stranger.call("/join", "", claim{}).expect(t, 404)
	stranger.call("/state", "", nil).expect(t, 401)
	stranger.url = b.http.URL + "/v1/battles/222222"
	stranger.call("/join", "", claim{}).expect(t, 404)

	// A private battle from before the codes keeps its two-part link.
	long := strings.Repeat("ab", 16)
	if _, err := b.s.db.Exec("INSERT INTO battles(id,creation,version) VALUES(?,x'01',1); INSERT INTO battle_hosts VALUES(?,'host'); INSERT INTO setups VALUES(?,'order','private',unixepoch()+60,NULL)", long, long, long); err != nil {
		t.Fatal(err)
	}
	form(t, b.s, "/join/"+long, "", "", b.friend, 404)
	form(t, b.s, "/join/"+long+"/"+b.s.linkCode(long), "", "", b.friend, 200)
	if !strings.Contains(form(t, b.s, "/battle/"+long, "", "", b.host, 200).Body.String(), "/join/"+long+"/"+b.s.linkCode(long)) {
		t.Fatal("old link")
	}
	// Its seats are bound to invitations, so its page keeps offering them.
	if _, err := b.s.db.Exec("UPDATE setups SET side='random', visibility='own', guest='host' WHERE battle=?", long); err != nil {
		t.Fatal(err)
	}
	page = form(t, b.s, "/battle/"+long, "", "", b.host, 200).Body.String()
	for i, player := range []string{host, guest} {
		invitation := b.s.playerInvitation(long, player)
		if !strings.Contains(page, "Play battle "+long+" in Fog of Kings with invitation "+invitation+"\"") {
			t.Fatal("old prompt for", player)
		}
		old := agent(5 + i)
		old.url = b.http.URL + "/v1/battles/" + long
		old.call("/join", "", claim{Invitation: invitation}).expect(t, 200)
	}
}

func TestGuessingCodes(t *testing.T) {
	b := newTable(t, random)
	now := time.Now()
	b.s.now = func() time.Time { return now }
	h := b.s.Handler()
	visit := func(path, from string) int {
		r := httptest.NewRequest("GET", localOrigin+path, nil)
		r.Header.Set("X-Forwarded-For", from)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	for range guessLimit {
		// A forged first hop does not make a new visitor.
		if code := visit("/join/222222", randomToken()+", 192.0.2.1"); code != 404 {
			t.Fatal(code)
		}
		if visit(b.link, "192.0.2.2") != 200 {
			t.Fatal("right codes are free")
		}
	}
	if visit(b.link, "192.0.2.1") != 429 || visit(b.link, "192.0.2.2") != 200 {
		t.Fatal("only the guesser is stopped")
	}
	now = now.Add(guessWindow)
	if visit(b.link, "192.0.2.1") != 200 {
		t.Fatal("the window must end")
	}

	// Parallel guesses count before they are answered.
	now = now.Add(guessWindow)
	codes := make(chan int, 3*guessLimit)
	for range cap(codes) {
		go func() { codes <- visit("/join/222222", "192.0.2.3") }()
	}
	answered := 0
	for range cap(codes) {
		if <-codes == 404 {
			answered++
		}
	}
	if answered > guessLimit {
		t.Fatal("parallel guesses", answered)
	}
	// An account cannot start over from a new address.
	now = now.Add(guessWindow)
	signed := func(from string) int {
		r := httptest.NewRequest("GET", localOrigin+"/join/222222", nil)
		r.Header.Set("X-Forwarded-For", from)
		r.AddCookie(b.friend)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	for i := range guessLimit {
		if code := signed(fmt.Sprintf("198.51.100.%d", i)); code != 404 {
			t.Fatal(code)
		}
	}
	if signed("198.51.100.99") != 429 {
		t.Fatal("account limit")
	}
	// Many addresses together: from here on a visitor signs in first and returns.
	for i := range guessShared {
		visit("/join/222222", fmt.Sprintf("2001:db8:%x::1", i))
	}
	r := httptest.NewRequest("GET", localOrigin+strings.ToLower(b.link), nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 303 || w.Header().Get("Location") != "/connect" || w.Result().Cookies()[0].Value != b.link {
		t.Fatal("shared limit", w.Code, w.Result().Cookies())
	}
	form(t, b.s, b.link, "", "", b.host, 303)
	for from, want := range map[string]string{"2001:db8::1": "2001:db8::/64", "2001:db8::ffff:2": "2001:db8::/64", "::ffff:192.0.2.1": "192.0.2.1", "x": ""} {
		r := httptest.NewRequest("GET", "/", nil)
		r.Header.Set("X-Forwarded-For", from)
		if got := visitor(r); got != want {
			t.Fatal(from, got)
		}
	}
}

func TestOpenBattle(t *testing.T) {
	b := newBattle(t, random, open)
	stranger := browserSession(t, b.s, "stranger")
	arena := func(c *http.Cookie) string { return form(t, b.s, "/connect", "", "", c, 200).Body.String() }
	accept := "/battle/" + b.id + "/accept"
	if !strings.Contains(arena(b.friend), accept) || !strings.Contains(arena(stranger), accept) || strings.Contains(arena(b.host), accept) {
		t.Fatal("everyone but the creator may take an open battle")
	}
	// It has no link, even for someone who could guess the code.
	form(t, b.s, "/join/"+b.id, "", "", b.friend, 404)
	form(t, b.s, accept, localOrigin, "", nil, 401)
	form(t, b.s, accept, "https://evil.invalid", "", b.friend, 403)
	form(t, b.s, accept, localOrigin, "", b.host, 303)
	if b.watch(b.host).Players.Opponent.Here {
		t.Fatal("the creator took both seats")
	}
	form(t, b.s, accept, localOrigin, "", b.friend, 303)
	form(t, b.s, accept, localOrigin, "", stranger, 409)
	if strings.Contains(arena(stranger), b.id) {
		t.Fatal("a taken battle is still listed")
	}
}

func TestCancelAndExpiry(t *testing.T) {
	expire := func(b *table) {
		t.Helper()
		if _, err := b.s.db.Exec("UPDATE setups SET expires=unixepoch()-1"); err != nil {
			t.Fatal(err)
		}
	}
	for _, end := range []func(*table){
		func(b *table) { form(t, b.s, "/battle/"+b.id+"/cancel", localOrigin, "", b.friend, 303) },
		expire,
	} {
		// With a chosen army the first agent already has a seat, with a draw it has none.
		for _, side := range []string{random, string(nov)} {
			b := newTable(t, side)
			form(t, b.s, b.link, localOrigin, "", b.friend, 303)
			friend, invite := b.agent("friend", b.friend, 3)
			mine, own := b.agent("host", b.host, 2)
			friend.call("/join", "", invite).expect(t, 200)
			end(b)
			friend.call("/wait", "", nil).expect(t, 410)
			friend.call("/assignments", "late", army(order)).expect(t, 410)
			mine.call("/join", "", own).expect(t, 410)
			form(t, b.s, "/battle/"+b.id, "", "", b.host, 410)
			if strings.Contains(form(t, b.s, "/connect", "", "", b.host, 200).Body.String(), b.id) {
				t.Fatal("a dead battle is still listed")
			}
		}
	}
	// Once both agents are in, neither time nor a player can call the battle off.
	b := newTable(t, string(nov))
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	friend, invite := b.agent("friend", b.friend, 3)
	mine, own := b.agent("host", b.host, 2)
	friend.call("/join", "", invite).expect(t, 200)
	mine.call("/join", "", own).expect(t, 200)
	expire(b)
	form(t, b.s, "/battle/"+b.id+"/cancel", localOrigin, "", b.host, 303)
	friend.call("/state", "", nil).expect(t, 200)
	if !strings.Contains(b.page(b.host), "Prepare your agent") {
		t.Fatal("a running battle disappeared")
	}
}

func TestWaitingLimit(t *testing.T) {
	s := withGoogle(t)
	for i := range waitingLimit + 1 {
		_, err := s.createBattle(t.Context(), randomToken(), "host", choice{"peipus", random, open, 30, 1, 40})
		if (err != nil) != (i == waitingLimit) {
			t.Fatal(i, err)
		}
	}
}

func TestPlayerNames(t *testing.T) {
	b := newTable(t, string(nov))
	if body := form(t, b.s, b.link, "", "", nil, 200).Body.String(); !strings.Contains(body, "Host One is waiting for you") {
		t.Fatal("the friend must see who is waiting")
	}
	for _, bad := range []string{"", "%20%20", strings.Repeat("a", 25), "%3Cb%3E", "a%E2%80%AEb", "a%00b"} {
		if body := form(t, b.s, "/connect/name", localOrigin, "name="+bad, b.friend, 200).Body.String(); !strings.Contains(body, "Use 1 to 24") {
			t.Fatal("accepted", bad)
		}
	}
	// Nobody has to type a name. A taken one is refused in any letter case.
	stranger := browserSession(t, b.s, "stranger")
	generated := regexp.MustCompile("<summary><b>([A-Z][a-z]+[A-Z][a-z]+[0-9]*)</b>")
	named := func() string {
		t.Helper()
		m := generated.FindStringSubmatch(form(t, b.s, "/connect", "", "", stranger, 200).Body.String())
		if m == nil {
			t.Fatal("no generated name")
		}
		return m[1]
	}
	first := named()
	if named() != first {
		t.Fatal("the name must stay")
	}
	form(t, b.s, "/connect/name", localOrigin, "random=1&name="+first, stranger, 303)
	if named() == first {
		t.Fatal("asked for another name")
	}
	form(t, b.s, "/connect/battle", localOrigin, "request="+randomToken()+"&side=order&visibility=open", stranger, 303)
	if body := form(t, b.s, "/connect/name", localOrigin, "name=HOST+one", stranger, 200).Body.String(); !strings.Contains(body, "already has this name") {
		t.Fatal("a taken name")
	}
	form(t, b.s, "/connect/name", localOrigin, "name=host+One", b.host, 303)
	form(t, b.s, "/connect/name", localOrigin, "name=Host+One", b.host, 303)
	form(t, b.s, "/connect/name", localOrigin, "name=%20%D0%92%D0%BB%D0%B0%D0%B4%20%20O%27Neil%20", b.friend, 303)
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	if p := b.watch(b.host).Players; p.Opponent.Name != "Влад O'Neil" || p.You.Name != "Host One" {
		t.Fatal("names", p)
	}
	if body := b.page(b.friend); !strings.Contains(body, ">В</i></summary>") {
		t.Fatal("initial")
	}
}

func TestAgentComesFirst(t *testing.T) {
	b := newBattle(t, random, open)
	fresh := browserSession(t, b.s, "fresh")
	body := form(t, b.s, "/connect", "", "", fresh, 200).Body.String()
	if !strings.Contains(body, "id=\"setup\"") || strings.Contains(body, "/connect/new") || strings.Contains(body, b.id) {
		t.Fatal("a player without an agent sees more than the setup")
	}
	request := "request=" + randomToken() + "&side=random&visibility=open"
	for path, form := range map[string]string{"/connect/battle": request, "/battle/" + b.id + "/accept": ""} {
		if to := formTo(t, b.s, path, form, fresh); to != "/connect" {
			t.Fatal(path, to)
		}
	}
	if !strings.Contains(form(t, b.s, "/connect/code", localOrigin, "", fresh, 200).Body.String(), "Copy setup code") {
		t.Fatal("no code during setup")
	}
	connectAgent(t, b.s, "fresh")
	if body = form(t, b.s, "/connect", "", "", fresh, 200).Body.String(); !strings.Contains(body, "/connect/new") || !strings.Contains(body, b.id) {
		t.Fatal("the arena must open")
	}
	form(t, b.s, "/connect/revoke", localOrigin, "", fresh, 200)
	if !strings.Contains(form(t, b.s, "/connect", "", "", fresh, 200).Body.String(), "id=\"setup\"") {
		t.Fatal("without agents the setup returns")
	}
}

func formTo(t *testing.T, s *Server, path, body string, c *http.Cookie) string {
	t.Helper()
	return form(t, s, path, localOrigin, body, c, 303).Header().Get("Location")
}

func TestNamesAreMigrated(t *testing.T) {
	path, key := filepath.Join(t.TempDir(), "arena.sqlite"), testKey(1)
	s, err := Open(path, key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("DROP TABLE names; INSERT INTO players VALUES('a','Влад'),('b','Alex'),('c','ALEX'),('d','ΟΣ')"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	names := map[string]string{}
	for range 2 { // The second start must change nothing.
		if s, err = Open(path, key); err != nil {
			t.Fatal(err)
		}
		for _, account := range []string{"a", "b", "c", "d"} {
			name, err := nameOf(t.Context(), s.db, account)
			if err != nil || names[account] != "" && names[account] != name {
				t.Fatal(account, name, names[account], err)
			}
			names[account] = name
		}
		defer s.Close()
	}
	if names["a"] != "Влад" || names["b"] != "Alex" || strings.EqualFold(names["c"], "alex") {
		t.Fatal("the older of two equal names stays", names)
	}
	for _, taken := range []string{"влад", "ВЛАД", "aLeX", "ος", "Ａｌｅｘ"} {
		if err := s.rename(t.Context(), "new", taken); !errors.Is(err, errNamed) {
			t.Error("taken name", taken, err)
		}
	}
	if err := s.rename(t.Context(), "b", "Boris"); err != nil {
		t.Fatal(err)
	}
	if err := s.rename(t.Context(), "new", "Alex"); err != nil {
		t.Fatal("a released name is free", err)
	}
}

func TestNamesBreakBetweenWords(t *testing.T) {
	for name, want := range map[string]string{"NamelessStronghold": "Nameless<wbr>Stronghold", "O'Neil <b>Bob": "O&#39;Neil &lt;b&gt;Bob", "ВладIII": "Влад<wbr>III"} {
		if got := string(words(name)); got != want {
			t.Error(name, got)
		}
	}
}

func TestNicknames(t *testing.T) {
	word := regexp.MustCompile("^[A-Z][a-z]{2,9}$")
	seen := map[string]bool{}
	for _, w := range append(append([]string{}, adjectives...), nouns...) {
		if !word.MatchString(w) || seen[w] {
			t.Error("bad or repeated word", w)
		}
		seen[w] = true
	}
	for range 2000 {
		if n := nickname(59); len(n) > 24 {
			t.Fatal("too long", n)
		}
	}
	// Two first visits at once settle on one name.
	s := withGoogle(t)
	got := make(chan string, 8)
	for range 8 {
		go func() {
			name, err := s.christen(t.Context(), "new", false)
			if err != nil {
				name = err.Error()
			}
			got <- name
		}()
	}
	first := <-got
	for range 7 {
		if n := <-got; n != first {
			t.Error("two names", first, n)
		}
	}
}

func TestArenaCards(t *testing.T) {
	b := newTable(t, string(nov))
	arena := func(c *http.Cookie) string { return form(t, b.s, "/connect", "", "", c, 200).Body.String() }
	has := func(c *http.Cookie, parts ...string) {
		t.Helper()
		body := arena(c)
		for _, part := range parts {
			if !strings.Contains(body, part) {
				t.Fatalf("missing %q", part)
			}
		}
	}
	// The section appears with the first battle. A new player sees one way to create it.
	const empty = "<section hidden><div class=\"wrap\"><h2>Your battles</h2>"
	has(b.friend, empty)
	if strings.Contains(arena(b.host), empty) {
		t.Fatal("the creator's battle is hidden")
	}
	has(b.host, "duel-card wait", "Private, by link", "Your friend")
	form(t, b.s, "/connect/name", localOrigin, "name=Friend", b.friend, 303)
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	friend, invite := b.agent("friend", b.friend, 3)
	mine, own := b.agent("host", b.host, 2)
	friend.call("/join", "", invite).expect(t, 200)
	has(b.host, "Agents are connecting")
	mine.call("/join", "", own).expect(t, 200)
	mine.call("/assignments", "a", army(nov)).expect(t, 200)
	has(b.host, "Agents are assigning roles")
	friend.call("/assignments", "a", army(order)).expect(t, 200)
	has(b.host, "Turn 1", "Both agents are playing", "Friend")
	turn := 1
	if decoded[snapshot](t, mine.call("/state", "", nil)).View.Active == order {
		friend.call("/moves", "o", moveInput{turn, "order-B7", "B6"}).expect(t, 200)
		turn++
	}
	mine.call("/moves", "1", moveInput{turn, "novgorod-E4", "E7"}).expect(t, 200)
	friend.call("/moves", "2", moveInput{turn + 1, "order-A7", "A4"}).expect(t, 200)
	mine.call("/moves", "3", moveInput{turn + 2, "novgorod-E4", "E8"}).expect(t, 200)
	has(b.host, "duel-card win", "Victory", "Watch replay")
	has(b.friend, "duel-card loss", "Defeat", "Host One")
}

func TestSite(t *testing.T) {
	s := withGoogle(t)
	h := s.WithSite(os.DirFS("../../web"), os.DirFS("../../site"))
	get := func(method, path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, localOrigin+path, nil))
		return w
	}
	for path, want := range map[string]int{
		"/": 200, "/style.css": 200, "/arena.css": 200, "/battle.js": 200, "/favicon.svg": 200, "/robots.txt": 200, "/art/hero.webp": 200,
		"/art/share.jpg": 200, "/fonts/cinzel-latin-700.woff2": 200, "/connect": 200, "/healthz": 204, "/board/": 303, "/board/?battle=exhibition": 200, "/board/src/battle-feed.js": 200,
		"/rules": 200, "/rules.md": 200, "/llms.txt": 200, "/sitemap.xml": 200, "/rules.html": 404, "/index.html": 404, "/art/": 404, "/art": 404, "/fonts/": 404, "/missing.js": 404, "/art/../index.html": 307, "/.env": 404,
	} {
		if w := get("GET", path); w.Code != want {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
	if !strings.Contains(get("GET", "/").Header().Get("Content-Security-Policy"), "media-src 'self'") {
		t.Fatal("the site must allow same-origin media")
	}
	for _, cue := range []string{"swords", "trap", "disarm", "flag", "king"} {
		w := get("GET", "/art/"+cue+".mp3?v=3")
		if w.Code != http.StatusOK || w.Body.Len() == 0 || w.Header().Get("Content-Type") != "audio/mpeg" {
			t.Errorf("missing or invalid audio for %s", cue)
		}
	}
	req := httptest.NewRequest("GET", localOrigin+"/art/bg-sound.mp3", nil)
	req.Header.Set("Range", "bytes=0-511")
	sample := httptest.NewRecorder()
	h.ServeHTTP(sample, req)
	if sample.Code != http.StatusPartialContent || sample.Body.Len() != 512 || sample.Header().Get("Content-Type") != "audio/mpeg" {
		t.Fatal("the battle score must support streaming")
	}
	// Every file a page names must exist and be on the list.
	pages := get("GET", "/").Body.String() + get("GET", "/rules").Body.String() + get("GET", "/connect").Body.String()
	for _, name := range []string{"style.css", "arena.css", "fog.js", "page.js", "rulebook.js", "tent.js", "battle.js"} {
		if raw, err := os.ReadFile("../../site/" + name); err == nil {
			pages += string(raw)
		}
	}
	for _, m := range regexp.MustCompile("[\"'(`]\\.?/?((?:art/|fonts/)?[a-z0-9-]+\\.(?:webp|jpg|woff2|css|js|svg))[\"')`]").FindAllStringSubmatch(pages, -1) {
		if w := get("GET", "/"+m[1]); w.Code != 200 && !strings.Contains(pages, "/board/src/"+m[1]) {
			t.Errorf("broken reference %s: %d", m[1], w.Code)
		}
	}
	if get("GET", "/rules.md").Body.String() != gameRules {
		t.Fatal("the public rules must match the ones agents receive")
	}
	for _, block := range regexp.MustCompile(`(?s)<script type="application/ld\+json">(.*?)</script>`).FindAllStringSubmatch(pages, -1) {
		if !json.Valid([]byte(block[1])) {
			t.Error("structured data must be valid JSON")
		}
	}
	// Search engines index only what the sitemap lists, each under its own address.
	for _, m := range regexp.MustCompile(`<loc>https://fogofkings\.com(/[^<]*)</loc>`).FindAllStringSubmatch(get("GET", "/sitemap.xml").Body.String(), -1) {
		if w := get("GET", m[1]); w.Code != 200 || !strings.Contains(w.Body.String(), `<link rel="canonical" href="https://fogofkings.com`+m[1]+`">`) {
			t.Errorf("%s needs a canonical address", m[1])
		}
	}
	if strings.Contains(pages, "googleapis") || strings.Contains(pages, "claude") {
		t.Fatal("the site must not depend on outside services")
	}
}

func TestBattleFormat(t *testing.T) {
	b := newBattle(t, string(nov), own)
	page := form(t, b.s, "/connect/new?against=own", "", "", b.host, 200).Body.String()
	if !strings.Contains(page, `name="armySize" value="20"`) || !strings.Contains(page, `name="armySize" value="40" checked`) {
		t.Fatal("missing size selector")
	}
	token := randomToken()
	create := func(size string, code int) string {
		return form(t, b.s, "/connect/battle", localOrigin, "request="+token+"&side=novgorod&visibility=own&armySize="+size, b.host, code).Header().Get("Location")
	}
	create("30", 400)
	path := create("20", 303)
	if path != create("40", 303) {
		t.Fatal("duplicate creation")
	}
	id := strings.TrimPrefix(path, "/battle/")
	p, err := loadSetup(t.Context(), b.s.db, id)
	if err != nil || p.version != engine.CompactVersion {
		t.Fatal("size was not pinned", err)
	}
	if !strings.Contains(form(t, b.s, path, "", "", b.host, 200).Body.String(), "20 vs 20") {
		t.Fatal("size missing from room")
	}
	g, err := engine.RestoreVersion(p.version, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := g.Assign(nov, exhibitionArmy(nov)); err == nil {
		t.Fatal("accepted 40 in compact room")
	}
	for _, side := range []engine.Side{nov, order} {
		if err := assignRandomRoles(g, side); err != nil {
			t.Fatal(err)
		}
	}
	if len(g.SpectatorView().Pieces) != 40 {
		t.Fatal("wrong automatic deployment")
	}
}

func TestEraLocksBothSeats(t *testing.T) {
	b := newBattle(t, random, own)
	create := func(token, params string, status int) string {
		path := form(t, b.s, "/connect/battle", localOrigin, "request="+token+"&"+params, b.host, status).Header().Get("Location")
		return strings.TrimPrefix(path, "/battle/")
	}
	page := form(t, b.s, "/connect/new", "", "", b.host, 200).Body.String()
	for _, option := range []string{`name="era" value="peipus"`, `name="era" value="vienna"`, `name="side" value="poland"`, `name="side" value="ottomans"`} {
		if !strings.Contains(page, option) {
			t.Fatal("missing form option", option)
		}
	}
	for _, invalid := range []string{"era=peipus&side=ottomans", "era=peipus&side=poland", "era=vienna&side=order", "era=vienna&side=novgorod", "era=unknown&side=random", "era=vienna&era=peipus&side=random", "era=vienna&side=poland&side=order", "side=ottomans"} {
		create(randomToken(), invalid+"&visibility=open", 400)
	}
	token := randomToken()
	b.id = create(token, "era=vienna&side=ottomans&visibility=open&armySize=20", 303)
	if b.id != create(token, "era=peipus&side=order&visibility=open", 303) {
		t.Fatal("retry created a second battle")
	}
	body := form(t, b.s, "/connect", "", "", b.friend, 200).Body.String()
	for _, text := range []string{`data-army="poland"`, "Vienna · 1683 · 20 vs 20", "/art/ppol.webp", "/art/pott.webp"} {
		if !strings.Contains(body, text) {
			t.Fatal("wrong open seat", text)
		}
	}
	form(t, b.s, "/battle/"+b.id+"/accept", localOrigin, "", b.friend, 303)
	if !strings.Contains(b.page(b.friend), "You command Poland.") || !strings.Contains(b.page(b.host), "You command the Ottoman Empire.") {
		t.Fatal("inconsistent sides")
	}
	p := b.watch(b.host).Players
	if p.Era != "vienna" || p.ArmySize != 20 || p.You.Side != order || p.Opponent.Side != nov {
		t.Fatal(p)
	}
	b.id = create(randomToken(), "era=vienna&side=random&visibility=own", 303)
	page = b.page(b.host)
	for _, prompt := range []string{"as Poland with invitation ", "as the Ottoman Empire with invitation ", "omit side in join_battle"} {
		if !strings.Contains(page, prompt) {
			t.Fatal("draw outside the era", prompt)
		}
	}
	device, err := b.s.issue(t.Context(), "device", "host", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	for i, army := range []engine.Side{"poland", "ottomans"} {
		c := client{url: b.http.URL + "/v1/battles/" + b.id, key: device + "." + testKey(i+2), http: b.http.Client()}
		c.call("/join", "", claim{Side: nov}).expect(t, 409)
		seat := decoded[seated](t, c.call("/join", "", claim{Side: army})).Seat
		if seat != []engine.Side{nov, order}[i] {
			t.Fatal("wrong journal seat", seat)
		}
	}
	b.id = create(randomToken(), "era=vienna&side=poland&visibility=private", 303)
	invite := form(t, b.s, "/join/"+b.id, "", "", nil, 200).Body.String()
	if !strings.Contains(invite, "command the Ottoman Empire.") || !strings.Contains(invite, "Vienna · 1683") || strings.Contains(invite, "Lake Peipus") {
		t.Fatal("incorrect private invitation")
	}
}

func TestPreEraBattleDefaultsToPeipus(t *testing.T) {
	b := newBattle(t, "novgorod", private)
	if _, err := b.s.db.Exec("DELETE FROM battle_eras WHERE battle=?", b.id); err != nil {
		t.Fatal(err)
	}
	if b.watch(b.host).Players.Era != "peipus" || !strings.Contains(b.page(b.host), "You command Novgorod.") {
		t.Fatal("missing legacy pairing")
	}
}
