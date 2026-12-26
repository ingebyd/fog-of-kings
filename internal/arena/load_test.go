package arena

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"testing"
	"time"

	"lastenclave/engine"
)

// Find a repeatable long game for each possible opening side so every worker
// replays the same journal lengths even when the first side varies.
func longGame(t *testing.T, first engine.Side, turns int) []moveInput {
	for seed := range 1000 {
		rng := rand.New(rand.NewPCG(uint64(seed), 1))
		g, err := engine.NewWithFirst(first)
		if err != nil {
			t.Fatal(err)
		}
		for _, side := range []engine.Side{nov, order} {
			var roster []engine.Assignment
			for _, p := range army(side).Assignments {
				for r := engine.Spy; r <= engine.Flag; r++ {
					if r.Name() == p.Role {
						roster = append(roster, engine.Assignment{ID: p.ID, Role: r})
					}
				}
			}
			if err := g.Assign(side, roster); err != nil {
				t.Fatal(err)
			}
		}
		var moves []moveInput
		for g.Played() < turns && g.ActiveSide() != "" {
			legal := g.LegalMoves()
			m := legal[rng.IntN(len(legal))]
			if _, err := g.Apply(g.ActiveSide(), m); err != nil {
				t.Fatal(err)
			}
			moves = append(moves, moveInput{m.Turn, m.ID, m.To.String()})
		}
		if len(moves) == turns {
			return moves
		}
	}
	t.Fatal("no long trace found")
	return nil
}

// FOG_LOAD is the number of independent simultaneous rooms. The benchmark
// uses only a temporary SQLite file and a loopback test server.
func TestArenaLoad(t *testing.T) {
	if os.Getenv("FOG_LOAD") == "" {
		t.Skip("set FOG_LOAD for a release run")
	}
	n, err := strconv.Atoi(os.Getenv("FOG_LOAD"))
	if err != nil || n < 1 || n > 128 {
		t.Fatal("FOG_LOAD must be 1..128")
	}
	const turns = 160
	traces := map[engine.Side][]moveInput{nov: longGame(t, nov, turns), order: longGame(t, order, turns)}
	s := withGoogle(t)
	f := &fixture{server: s, http: httptest.NewServer(s.Handler())}
	defer f.http.Close()
	devices := map[engine.Side]string{}
	for _, side := range []engine.Side{nov, order} {
		device, err := s.issue(t.Context(), "device", string(side), time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		devices[side] = device
	}
	session := browserSession(t, s, string(nov))
	startLine := make(chan struct{})
	stop := make(chan struct{})
	defer close(stop)
	type sample struct {
		op      string
		elapsed time.Duration
	}
	samples := make(chan sample, n*turns*3)
	done := make(chan error, n)
	for i := range n {
		b := create(t, f, fmt.Sprintf("load-%d", i))
		seats := map[engine.Side]client{}
		for i, side := range []engine.Side{nov, order} {
			c := f.client(b.ID, 0)
			c.key = devices[side] + "." + testKey(i+2)
			c.call("/join", "", claim{Side: side, Invitation: b.Invitations[side]}).expect(t, 200)
			seats[side] = c
			seats[side].call("/assignments", "setup", army(side)).expect(t, 200)
		}
		player := f.client(b.ID, 0)
		player.cookie = session
		first := decoded[snapshot](t, player.call("/watch", "", nil)).View.First
		go func() {
			select {
			case <-startLine:
			case <-stop:
				return
			}
			active := first
			for i, m := range traces[first] {
				cursor := "?after=" + strconv.Itoa(max(0, i-1))
				begin := time.Now()
				state := seats[active].call("/state"+cursor, "", nil)
				samples <- sample{"seat", time.Since(begin)}
				var view snapshot
				if state.status != 200 || json.Unmarshal([]byte(state.data), &view) != nil || view.View.Played != i || view.Seat != active || view.Insignia != nil || len(view.View.Legal) == 0 {
					done <- fmt.Errorf("seat turn %d status %d", i, state.status)
					return
				}
				begin = time.Now()
				move := seats[active].call("/moves", strconv.Itoa(i+1), m)
				samples <- sample{"move", time.Since(begin)}
				var ack receipt
				if move.status != 200 || json.Unmarshal([]byte(move.data), &ack) != nil || ack.Sequence != i+3 {
					done <- fmt.Errorf("move turn %d status %d", i, move.status)
					return
				}
				begin = time.Now()
				watch := player.call("/watch?after="+strconv.Itoa(i), "", nil)
				samples <- sample{"viewer", time.Since(begin)}
				var v snapshot
				if watch.status != 200 || json.Unmarshal([]byte(watch.data), &v) != nil || v.View.Played != i+1 || len(v.History) != 1 || v.Seat != nov || len(v.Insignia) != engine.ArmySize {
					done <- fmt.Errorf("viewer turn %d status %d", i, watch.status)
					return
				}
				active = v.View.Active
			}
			done <- nil
		}()
	}
	begin := time.Now()
	close(startLine)
	for range n {
		if err := <-done; err != nil {
			t.Error(err)
		}
	}
	elapsed := time.Since(begin)
	close(samples)
	t.Logf("rooms=%d requests=%d elapsed=%.2fs requests/s=%.1f", n, len(samples), elapsed.Seconds(), float64(len(samples))/elapsed.Seconds())
	latencies := map[string][]time.Duration{}
	for s := range samples {
		latencies[s.op] = append(latencies[s.op], s.elapsed)
	}
	for _, op := range []string{"seat", "move", "viewer"} {
		d := latencies[op]
		if len(d) != n*turns {
			t.Errorf("incomplete %s sample", op)
			continue
		}
		slices.Sort(d)
		ms := func(p int) float64 { return float64(d[(len(d)*p-1)/100]) / float64(time.Millisecond) }
		t.Logf("%s ms p50=%.2f p95=%.2f p99=%.2f max=%.2f", op, ms(50), ms(95), ms(99), ms(100))
	}
}
