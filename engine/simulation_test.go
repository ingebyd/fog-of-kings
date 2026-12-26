package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"testing"
)

// A seed is an independent game, so a failure can be replayed without the suite.
func TestSimulation(t *testing.T) {
	number := func(name string, fallback int) int {
		if os.Getenv(name) == "" {
			return fallback
		}
		n, err := strconv.Atoi(os.Getenv(name))
		if err != nil || n < 1 || n > 1_000_000_000 {
			t.Fatalf("invalid %s", name)
		}
		return n
	}
	first, count := number("FOG_SEED", 1), number("FOG_GAMES", 12)
	if count-1 > 1_000_000_000-first {
		t.Fatal("seed range exceeds replay limit")
	}
	for _, version := range []int{CompactVersion, RulesVersion} {
		ends := map[EndReason]int{}
		total, longest := 0, 0
		for offset := range count {
			seed := first + offset
			g := simulate(t, seed, version)
			ends[g.Result().Reason]++
			total += g.Played()
			longest = max(longest, g.Played())
		}
		t.Logf("version=%d seeds %d..%d turns=%d longest=%d results=%v", version, first, first+count-1, total, longest, ends)
	}
}

func simulate(t *testing.T, seed, version int) *Game {
	ok := false
	defer func() {
		if ok {
			return
		}
		cmd := fmt.Sprintf("FOG_SEED=%d FOG_GAMES=1 go test ./engine -run '^TestSimulation$' -count=1\n", seed)
		t.Log(cmd)
		dir := "../tmp/failed-games"
		err := os.MkdirAll(dir, 0700)
		if err == nil {
			err = os.WriteFile(filepath.Join(dir, strconv.Itoa(seed)+".txt"), []byte(cmd), 0600)
		}
		if err != nil {
			t.Errorf("save seed: %v", err)
		}
	}()
	rng := rand.New(rand.NewPCG(uint64(seed), 42))
	sides := []Side{Novgorod, Order}
	g, err := RestoreVersion(version, nil)
	if err != nil {
		t.Fatal(err)
	}
	g.first = sides[rng.IntN(2)]
	for _, side := range sides {
		var roles []Role
		for role, count := range g.Roster() {
			for range count {
				roles = append(roles, Role(role))
			}
		}
		for {
			rng.Shuffle(len(roles), func(i, j int) { roles[i], roles[j] = roles[j], roles[i] })
			var roster []Assignment
			for i, slot := range g.Formation(side) {
				roster = append(roster, Assignment{slot.ID, roles[i]})
			}
			err := g.Assign(side, roster)
			if errors.Is(err, ErrFlagApproach) {
				continue
			}
			if err != nil {
				t.Fatal(err)
			}
			break
		}
	}

	for g.Result().Reason == "" {
		// Each capture removes at least one piece and resets the quiet limit.
		if g.Played() >= 2*g.ArmySize()*QuietLimit {
			t.Fatal("game did not terminate")
		}
		seat := g.ActiveSide()
		view, err := g.SeatView(seat)
		if err != nil || len(view.Legal) == 0 {
			t.Fatalf("no legal action at %d: %v", g.Played(), err)
		}
		// Alternate uniform play with a policy that pursues contact.
		options := view.Legal
		if seed%2 == 0 {
			var best []Preview
			score := -Size - 1
			for _, p := range options {
				q, _ := ParseSquare(p.To)
				n := q.Row
				if seat == Order {
					n = Size + 1 - q.Row
				}
				if p.Target != "" {
					n += Size
				}
				if n > score {
					score, best = n, nil
				}
				if n == score {
					best = append(best, p)
				}
			}
			options = best
		}
		p := options[rng.IntN(len(options))]
		from, _ := ParseSquare(p.From)
		to, _ := ParseSquare(p.To)
		b := g.Board()
		a, d := b.At(from), b.At(to)
		if a.ID != p.ID || a.Side != seat || p.Target != d.ID || d.Side == seat || !clearPath(&b, from, to, a.Role) {
			t.Fatalf("invalid action %+v", p)
		}
		tr, err := g.Apply(seat, Move{p.Turn, p.ID, to})
		if err != nil || tr.From != from || tr.Attacker != a || tr.Defender != d || tr.Move.Turn != g.Played() {
			t.Fatalf("action %+v failed: %v", p, err)
		}
		b.put(from, Piece{})
		switch tr.Outcome {
		case Advance, AttackerWins:
			b.put(to, a)
		case BothFall:
			b.put(to, Piece{})
		case DefenderWins:
		default:
			t.Fatal("unknown outcome")
		}
		if b != g.Board() || (d.ID == "") != (tr.Outcome == Advance) {
			t.Fatal("unexpected board delta")
		}
		if g.Played() == 20 {
			checkReplay(t, g)
		}
	}
	if g.ActiveSide() != "" || len(g.LegalMoves()) != 0 {
		t.Fatal("terminal game still playable")
	}
	checkReplay(t, g)
	ok = true
	return g
}

// Check the selected movement against the board without using Game.moves.
func clearPath(b *Board, from, to Square, role Role) bool {
	if !to.Valid() || from == to || role == Trap || role == Flag || (from.Row != to.Row && from.File != to.File) {
		return false
	}
	for from != to {
		from.File += min(1, max(-1, to.File-from.File))
		from.Row += min(1, max(-1, to.Row-from.Row))
		if from.Blocked() || (from != to && (role != Scout || b.At(from).ID != "")) {
			return false
		}
	}
	return true
}

func checkReplay(t *testing.T, g *Game) {
	payload, err := json.Marshal(g.PrivateEvents())
	if err != nil {
		t.Fatal(err)
	}
	var events []Event
	if err := json.Unmarshal(payload, &events); err != nil {
		t.Fatal(err)
	}
	replay, err := Restore(events)
	if err != nil {
		t.Fatal(err)
	}
	if replay.Board() != g.Board() || !reflect.DeepEqual(replay.SpectatorView(), g.SpectatorView()) {
		t.Fatal("replay mismatch")
	}
	for _, side := range []Side{Novgorod, Order} {
		a, err1 := g.SeatView(side)
		b, err2 := replay.SeatView(side)
		if err1 != nil || err2 != nil || !reflect.DeepEqual(a, b) {
			t.Fatalf("%s replay mismatch", side)
		}
	}
}
