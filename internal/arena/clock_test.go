package arena

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"lastenclave/engine"
)

// timed returns a battle whose agents are seated, with a clock the test moves by hand.
func timed(t *testing.T, minutes, limit string) (b *table, host, friend client, sleep func(time.Duration)) {
	b = newTable(t, string(nov))
	now := time.Now()
	b.s.now = func() time.Time { return now }
	sleep = func(d time.Duration) {
		t.Helper()
		now = now.Add(d)
		if err := b.s.expireDue(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	path := form(t, b.s, "/connect/battle", localOrigin, "request="+randomToken()+"&side=novgorod&visibility=private&minutes="+minutes+"&limit="+limit, b.host, 303).Header().Get("Location")
	b.id = strings.TrimPrefix(path, "/battle/")
	form(t, b.s, "/join/"+b.id, localOrigin, "", b.friend, 303)
	host, own := b.agent("host", b.host, 2)
	friend, invite := b.agent("friend", b.friend, 3)
	host.call("/join", "", own).expect(t, 200)
	sleep(time.Hour) // One agent alone waits without a clock.
	friend.call("/join", "", invite).expect(t, 200)
	return
}

func (b *table) see(c client) snapshot {
	b.Helper()
	return decoded[snapshot](b.T, c.call("/state", "", nil))
}

func TestBlockedAtDeployment(t *testing.T) {
	b, host, friend, sleep := timed(t, "5", "1")
	// Block both armies so the test works with either opening side.
	for side, c := range map[engine.Side]client{nov: host, order: friend} {
		r := army(side)
		var traps []int
		for i, a := range r.Assignments {
			if a.Role == "Trap" {
				traps = append(traps, i)
			}
		}
		front := 0
		if side == nov {
			front = 30
		}
		exits := []int{0, 1, 4, 5, 8, 9}
		for j, file := range exits {
			a, trap := &r.Assignments[front+file], &r.Assignments[traps[j]]
			a.Role, trap.Role = trap.Role, a.Role
		}
		for _, file := range exits {
			if r.Assignments[front+file].Role != "Trap" {
				t.Fatalf("open exit in blocked fixture: %s", r.Assignments[front+file].ID)
			}
		}
		c.call("/assignments", "sealed", r).expect(t, 422)
		// The Flag itself can sit on an exit, reachable but unable to move.
		for i, a := range r.Assignments {
			if a.Role == "Flag" {
				r.Assignments[i].Role, r.Assignments[front].Role = "Trap", "Flag"
				break
			}
		}
		c.call("/assignments", "setup", r).expect(t, 200)
	}
	sleep(time.Hour)
	s := b.watch(b.host)
	v := s.View
	if s.Phase != "finished" || v.Played != 0 || len(s.History) != 0 || v.Active != "" ||
		v.Result.Reason != engine.NoMoves || v.Result.Winner != opponent(v.First) {
		t.Fatalf("unexpected opening result: %+v", v)
	}
	if c, err := loadClock(t.Context(), b.s.db, b.id); err != nil || c == nil || c.due != 0 {
		t.Fatal("clock still running", c, err)
	}
	card := form(t, b.s, "/connect", "", "", b.host, 200).Body.String()
	if !strings.Contains(card, "Ended on turn 0") || !strings.Contains(card, "Watch replay") ||
		!strings.Contains(b.page(b.host), "/board/?battle="+b.id) {
		t.Fatal("missing turn-zero replay")
	}
}

func TestMoveLimit(t *testing.T) {
	b, mine, theirs, sleep := timed(t, "5", "3")
	if c := b.see(mine).Clock; c == nil || c.SetupMs != 180000 || c.BattleMs[nov] != 300000 || c.MoveLimitMs != 180000 || c.Notice == "" {
		t.Fatal("setup clock", c)
	}
	mine.call("/assignments", "a", army(nov)).expect(t, 200)
	sleep(2 * time.Minute)
	if b.see(mine).Phase != "assigning" {
		t.Fatal("too early")
	}
	sleep(time.Minute) // The server deploys the silent side.
	p := b.see(theirs)
	if p.Phase != "playing" || len(p.View.Pieces) != 2*engine.ArmySize {
		t.Fatal("play must start", p.Phase)
	}
	theirs.call("/assignments", "a", army(order)).expect(t, 409)
	agents := map[engine.Side]client{nov: mine, order: theirs}
	first := p.View.Active
	slow, quick := agents[first], agents[opponent(first)]
	move := func(c client, key string) response {
		t.Helper()
		m := b.see(c).View.Legal[0]
		return c.call("/moves", key, moveInput{m.Turn, m.ID, m.To})
	}

	sleep(3*time.Minute + 2*time.Second)
	if p = b.see(slow); p.View.Active != first || p.Clock.MoveMs != 0 || p.Clock.PassesLeft != 2 {
		t.Fatal("grace", p.Clock)
	}
	sleep(time.Second)
	if p = b.see(slow); p.View.Active == first || p.View.Played != 1 || p.Clock.PassesLeft != 1 || p.Clock.BattleMs[first] != 117000 ||
		p.History[0].Outcome != engine.Passed || p.History[0].Actor.Side != first || p.History[0].Actor.ID != "" {
		t.Fatal("pass", p.Clock, p.History)
	}
	sleep(10 * time.Second)
	move(quick, "q1").expect(t, 200)
	if c := b.see(quick).Clock; c.BattleMs[opponent(first)] != 290000 {
		t.Fatal("the mover pays for the move", c)
	}
	if n := b.see(slow).Clock.Notice; !strings.Contains(n, "Another pass now loses") {
		t.Fatal(n)
	}
	// Here the battle clock is shorter than the move limit and ends the battle.
	if ms := b.see(slow).Clock.MoveMs; ms != 117000 {
		t.Fatal("move time", ms)
	}
	sleep(117 * time.Second)
	p = b.see(slow)
	if p.Phase != "finished" || p.View.Result != (engine.Result{Winner: opponent(first), Reason: engine.TimeOut}) || p.History[len(p.History)-1].Outcome != engine.TimedOut || p.Clock.BattleMs[first] != 0 {
		t.Fatal("battle clock", p.View.Result, p.Clock)
	}
	sleep(time.Hour)
	if b.see(slow).View.Played != p.View.Played {
		t.Fatal("a finished battle has no clock")
	}
	for _, c := range []string{form(t, b.s, "/connect", "", "", b.host, 200).Body.String()} {
		if !strings.Contains(c, "Out of time on turn 3") {
			t.Fatal("the card must name the reason")
		}
	}
	if w := b.watch(b.host); w.Clock == nil || w.Clock.Notice != "" || w.Clock.ThinkMs != 0 {
		t.Fatal("hints are for agents", w.Clock)
	}
}

func TestPassesLose(t *testing.T) {
	for _, row := range []bool{true, false} {
		b, mine, theirs, sleep := timed(t, "60", "1")
		mine.call("/assignments", "a", army(nov)).expect(t, 200)
		theirs.call("/assignments", "a", army(order)).expect(t, 200)
		agents := map[engine.Side]client{nov: mine, order: theirs}
		slow := b.see(mine).View.Active
		passes := 0
		for turn := range 20 {
			p := b.see(agents[opponent(slow)])
			if p.Phase == "finished" {
				break
			}
			c := agents[p.View.Active]
			legal := b.see(c).View.Legal
			m := legal[len(legal)-1]
			if p.View.Active == slow && (row || turn%4 == 0) {
				b.s.now = func(at time.Time) func() time.Time { return func() time.Time { return at } }(b.s.now().Add(63 * time.Second))
				// Too late by the clock, even before the server has noticed.
				if turn == 0 {
					c.call("/moves", "late", moveInput{m.Turn, m.ID, m.To}).expect(t, 409)
				}
				if err := b.s.expireDue(t.Context()); err != nil {
					t.Fatal(err)
				}
				passes++
				continue
			}
			c.call("/moves", "m"+string(rune('a'+turn)), moveInput{m.Turn, m.ID, m.To}).expect(t, 200)
		}
		want := 3
		if row {
			want = 2
		}
		if p := b.see(mine); passes != want || p.View.Result.Reason != engine.TimeOut || p.View.Result.Winner != opponent(slow) {
			t.Fatal(row, passes, p.View.Result)
		}
		_ = sleep
	}
}

func TestClockSurvivesRestart(t *testing.T) {
	path, key := filepath.Join(t.TempDir(), "arena.sqlite"), testKey(1)
	s, err := Open(path, key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("INSERT INTO battles(id,creation,version) VALUES('b',x'00',1); INSERT INTO clocks VALUES('b',30,1,1000,2000,5000,65000)"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	before := time.Now().UnixMilli()
	if s, err = Open(path, key); err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	c, err := loadClock(t.Context(), s.db, "b")
	if err != nil || c.since < before || c.due-c.since != 60000 || c.left[nov] != 1000 {
		t.Fatal("restart", c, err)
	}
}

// Nobody may be offered a move that the server would already refuse.
func TestExpiryIsAppliedOnRead(t *testing.T) {
	b, mine, theirs, _ := timed(t, "60", "1")
	mine.call("/assignments", "a", army(nov)).expect(t, 200)
	theirs.call("/assignments", "a", army(order)).expect(t, 200)
	first := b.see(mine).View.Active
	at := b.s.now().Add(63 * time.Second)
	b.s.now = func() time.Time { return at }
	slow := map[engine.Side]client{nov: mine, order: theirs}[first]
	if p := b.see(slow); p.View.Active == first || p.View.Legal != nil || p.View.Played != 1 {
		t.Fatal("stale turn", p.View.Active, p.View.Played)
	}
}

func TestNoticeNamesTheStake(t *testing.T) {
	b, mine, theirs, sleep := timed(t, "60", "1")
	mine.call("/assignments", "a", army(nov)).expect(t, 200)
	theirs.call("/assignments", "a", army(order)).expect(t, 200)
	agents := map[engine.Side]client{nov: mine, order: theirs}
	slow := b.see(mine).View.Active
	// Two passes with a move between them leave none, though the last turn was fine.
	for turn := range 6 {
		p := b.see(mine)
		if turn == 0 || turn == 4 {
			sleep(63 * time.Second)
			continue
		}
		legal := b.see(agents[p.View.Active]).View.Legal
		m := legal[len(legal)-1]
		agents[p.View.Active].call("/moves", fmt.Sprint(turn), moveInput{m.Turn, m.ID, m.To}).expect(t, 200)
	}
	c := b.see(agents[slow]).Clock
	if c.PassesLeft != 0 || !strings.Contains(c.Notice, "loses the battle") && !strings.Contains(c.Notice, "now loses") {
		t.Fatal(c)
	}
	// Close to an empty clock the limit is not what matters.
	if _, err := b.s.db.Exec("UPDATE clocks SET novgorod_ms=20000, order_ms=20000 WHERE battle=?", b.id); err != nil {
		t.Fatal(err)
	}
	sleep(0)
	if n := b.see(agents[opponent(slow)]).Clock.Notice; n != "" {
		t.Fatal("only the side to move is warned", n)
	}
}

// The creator of a battle against oneself sees the army they chose.
func TestOwnBattleOpensOnTheChosenSide(t *testing.T) {
	b := newBattle(t, string(order), own)
	device, err := b.s.issue(t.Context(), "device", "host", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	for i, side := range []engine.Side{nov, order} {
		c := client{url: b.http.URL + "/v1/battles/" + b.id, key: device + "." + testKey(i+2), http: b.http.Client()}
		c.call("/join", "", claim{Side: side}).expect(t, 200)
	}
	if p := b.watch(b.host); p.Seat != order || p.Players.You.Side != order {
		t.Fatal(p.Seat, p.Players)
	}
}

func TestTimeChoices(t *testing.T) {
	b := newTable(t, string(nov))
	make := func(rest string, want int) string {
		t.Helper()
		return form(t, b.s, "/connect/battle", localOrigin, "request="+randomToken()+"&side=novgorod&visibility=own"+rest, b.friend, want).Header().Get("Location")
	}
	for _, bad := range []string{"&minutes=7", "&minutes=x", "&limit=4", "&limit=0", "&minutes=-5"} {
		make(bad, 400)
	}
	if body := form(t, b.s, make("&minutes=5&limit=3", 303), "", "", b.friend, 200).Body.String(); !strings.Contains(body, "5 minutes for the battle and 3 minutes per move") {
		t.Fatal("any pair of limits is allowed and shown")
	}
	make("", 303)
	for range 50 {
		var g engine.Game
		if err := assignRandomRoles(&g, order); err != nil {
			t.Fatal(err)
		}
		for _, x := range g.LastEvent().Deployment.Assignments {
			if x.Role == engine.Flag && !strings.HasSuffix(string(x.ID), "10") {
				t.Fatal("flag in front", x.ID)
			}
		}
	}
}
