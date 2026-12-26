package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"
)

func seatView(t *testing.T, g *Game, s Side) View {
	t.Helper()
	v, err := g.SeatView(s)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func visibleAt(t *testing.T, v View, at string) VisiblePiece {
	t.Helper()
	for _, p := range v.Pieces {
		if p.At == at {
			return p
		}
	}
	t.Fatalf("missing piece at %s", at)
	return VisiblePiece{}
}

func TestViewsDuringSetup(t *testing.T) {
	var g Game
	before := g.SpectatorView()
	if len(before.Pieces) != 2*ArmySize || before.First != "" {
		t.Fatal(before)
	}
	assign(t, &g, Order)
	before.OrderReady = true
	if !reflect.DeepEqual(before, g.SpectatorView()) || !reflect.DeepEqual(before, seatView(t, &g, Novgorod)) {
		t.Fatal("private setup leaked")
	}
	if p := visibleAt(t, seatView(t, &g, Order), "E7"); p.Role != "Spy" || p.Strength != 1 || p.Public {
		t.Fatal(p)
	}
	assign(t, &g, Novgorod)
	for _, s := range []Side{Novgorod, Order} {
		v := seatView(t, &g, s)
		if (len(v.Legal) > 0) != (s == g.ActiveSide()) {
			t.Fatal("leaked legal moves")
		}
		for _, p := range v.Pieces {
			if p.Public || (p.Role != "") != (s == p.Side) || p.Side != s && p.Strength != 0 {
				t.Fatal(p)
			}
		}
	}
	if len(g.SpectatorView().Legal) != 0 {
		t.Fatal("spectator sees moves")
	}
	for _, s := range []Side{"", "observer"} {
		if _, err := g.SeatView(s); err == nil {
			t.Fatal("invalid seat")
		}
		if _, err := g.SeatHistory(s, 0); err == nil {
			t.Fatal("invalid seat history")
		}
	}
	if _, err := g.SpectatorHistory(-1); err == nil {
		t.Fatal("negative cursor")
	}
	if _, err := g.SeatHistory(Order, 1); err == nil {
		t.Fatal("future cursor")
	}
}

func encoded(t *testing.T, x any) string {
	t.Helper()
	data, err := json.Marshal(x)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

// Compare actual serialized responses before an attack against either a Spy
// or a King. The attack itself must have different outcomes.
func TestConcealedSwap(t *testing.T) {
	makeGame := func(swap bool) *Game {
		g, _ := NewWithFirst(Novgorod)
		a := army(Order)
		if swap {
			a[4].Role, a[19].Role = a[19].Role, a[4].Role
			slices.Reverse(a)
		}
		if err := g.Assign(Order, a); err != nil {
			t.Fatal(err)
		}
		assign(t, g, Novgorod)
		play(t, g, "E4", "E5")
		play(t, g, "E7", "E6")
		return g
	}
	observation := func(g *Game) string {
		before := *g
		view := seatView(t, g, Novgorod)
		h, err := g.SeatHistory(Novgorod, 0)
		if err != nil {
			t.Fatal(err)
		}
		pub, err := g.SpectatorHistory(0)
		if err != nil {
			t.Fatal(err)
		}
		if h[1].Actor.Role != "" || pub[0].Actor.Role != "" || pub[1].Actor.Role != "" {
			t.Fatal("quiet move leak")
		}
		for _, candidate := range view.Legal {
			p, err := g.PreviewMove(Novgorod, Move{candidate.Turn, candidate.ID, square(candidate.To)})
			if err != nil || p != candidate {
				t.Fatal("preview diverged", p, err)
			}
		}
		move := Move{3, "novgorod-E4", square("E6")}
		p, err := g.PreviewMove(Novgorod, move)
		if err != nil || p.Target != "order-E7" {
			t.Fatal("missing preview", p, err)
		}
		out := []any{view, g.SpectatorView(), h, pub, p}
		for _, bad := range []Move{
			{3, "order-E7", square("E5")},
			{3, "novgorod-E4", square("E7")},
			{1, "novgorod-E4", square("E6")},
		} {
			preview, previewErr := g.PreviewMove(Novgorod, bad)
			turn, moveErr := g.Apply(Novgorod, bad)
			if previewErr == nil || moveErr == nil {
				t.Fatal("invalid move accepted")
			}
			out = append(out, preview, previewErr.Error(), turn, moveErr.Error())
		}
		if before != *g {
			t.Fatal("preview or invalid move changed game")
		}
		return encoded(t, out)
	}
	a, b := makeGame(false), makeGame(true)
	if observation(a) != observation(b) {
		t.Fatal("response depends on a hidden role")
	}
	if play(t, a, "E5", "E6").Outcome != AttackerWins || play(t, b, "E5", "E6").Outcome != DefenderWins {
		t.Fatal("bad swap fixture")
	}
}

func TestRevealFollowsPieceAndKeepsHistoricalKnowledge(t *testing.T) {
	g := start(t, Novgorod)
	play(t, g, "E4", "E5")
	play(t, g, "E7", "E6")
	play(t, g, "E5", "E6")
	afterCombat := *g
	for _, m := range [][2]string{
		{"F7", "F6"}, {"E6", "E5"}, {"F6", "E6"}, {"B4", "B5"}, {"B7", "B6"},
		{"B5", "B4"}, {"B6", "B7"}, {"F4", "F5"}, {"I7", "I6"}, {"I4", "I5"},
	} {
		play(t, g, m[0], m[1])
	}
	for _, v := range []View{seatView(t, g, Order), seatView(t, g, Novgorod), g.SpectatorView()} {
		p := visibleAt(t, v, "E5")
		if p.ID != "novgorod-E4" || p.Role != "Scout" || p.Strength != 2 || !p.Public {
			t.Fatal(p)
		}
	}
	for _, v := range []View{seatView(t, g, Novgorod), g.SpectatorView()} {
		p := visibleAt(t, v, "E6")
		if p.ID != "order-F7" || p.Role != "" || p.Strength != 0 || p.Public {
			t.Fatal("reveal transferred", p)
		}
	}
	h, err := g.SpectatorHistory(0)
	if err != nil || len(h) != 13 {
		t.Fatal(err, len(h))
	}
	if h[0].Actor.Role != "" || h[1].Actor.Role != "" || h[2].Actor.Role != "Scout" ||
		h[2].Defender.Role != "Spy" || h[4].Actor.Role != "Scout" || h[5].Actor.Public {
		t.Fatal("history changed", h)
	}
	order, err := g.SeatHistory(Order, 0)
	if err != nil || order[0].Actor.Role != "" || order[1].Actor.Role != "Spy" || order[1].Actor.Public {
		t.Fatal(order, err)
	}
	suffix, err := g.SeatHistory(Order, 3)
	if err != nil || !reflect.DeepEqual(suffix, order[3:]) {
		t.Fatal("bad history cursor")
	}
	earlier, _ := afterCombat.SpectatorHistory(0)
	if !reflect.DeepEqual(earlier, h[:3]) {
		t.Fatal("previous view mutated")
	}
	restored, err := Restore(g.PrivateEvents())
	if err != nil || !reflect.DeepEqual(seatView(t, restored, Order), seatView(t, g, Order)) {
		t.Fatal("reconnect lost knowledge", err)
	}
}

func TestTrapRevealedOnce(t *testing.T) {
	g, _ := NewWithFirst(Novgorod)
	a := army(Order)
	a[4].Role, a[10].Role = a[10].Role, a[4].Role
	if err := g.Assign(Order, a); err != nil {
		t.Fatal(err)
	}
	n := army(Novgorod)
	n[30].Role, n[35].Role = n[35].Role, n[30].Role
	if err := g.Assign(Novgorod, n); err != nil {
		t.Fatal(err)
	}
	play(t, g, "E4", "E7")
	play(t, g, "B7", "B6")
	play(t, g, "F4", "F5")
	play(t, g, "B6", "B5")
	play(t, g, "F5", "E5")
	if p := visibleAt(t, g.SpectatorView(), "E5"); p.Role != "" {
		t.Fatal("long move disclosed rank", p)
	}
	play(t, g, "B5", "B6")
	play(t, g, "E5", "E7")
	log := g.PrivateEvents()
	if !slices.Equal(log[2].Reveals, []Reveal{{Order, "novgorod-E4"}, {Novgorod, "order-E7"}}) ||
		!slices.Equal(log[8].Reveals, []Reveal{{Order, "novgorod-F4"}}) {
		t.Fatal("wrong disclosures")
	}
	if p := visibleAt(t, seatView(t, g, Novgorod), "E7"); p.Role != "Trap" || p.Strength != 0 || !p.Public {
		t.Fatal(p)
	}
}

func TestHiddenMobilityDuringOpponentTurn(t *testing.T) {
	a := start(t, Order)
	b, _ := NewWithFirst(Order)
	assign(t, b, Novgorod)
	armyB := army(Order)
	armyB[0].Role, armyB[10].Role = armyB[10].Role, armyB[0].Role
	if err := b.Assign(Order, armyB); err != nil {
		t.Fatal(err)
	}
	if reflect.DeepEqual(a.LegalMoves(), b.LegalMoves()) {
		t.Fatal("expected different private mobility")
	}
	if !reflect.DeepEqual(seatView(t, a, Novgorod), seatView(t, b, Novgorod)) ||
		!reflect.DeepEqual(a.SpectatorView(), b.SpectatorView()) {
		t.Fatal("concealed mobility leaked")
	}
}

func TestRepetitionUsesRolesWithoutRevealingThem(t *testing.T) {
	a := start(t, Novgorod)
	b, _ := NewWithFirst(Novgorod)
	assign(t, b, Novgorod)
	armyB := army(Order)
	armyB[0].Role, armyB[11].Role = armyB[11].Role, armyB[0].Role
	if err := b.Assign(Order, armyB); err != nil {
		t.Fatal(err)
	}
	// Exchange B7 and A7. Only in b do the two occupants have equal ranks.
	for range 2 {
		for _, m := range [][2]string{
			{"B4", "B5"}, {"B7", "B6"}, {"B5", "B4"}, {"A7", "B7"},
			{"B4", "B5"}, {"B6", "A6"}, {"B5", "B4"}, {"A6", "A7"},
		} {
			for _, g := range []*Game{a, b} {
				play(t, g, m[0], m[1])
			}
			if a.Played() < 16 && (!reflect.DeepEqual(seatView(t, a, Novgorod), seatView(t, b, Novgorod)) ||
				!reflect.DeepEqual(a.SpectatorView(), b.SpectatorView())) {
				t.Fatal("premature disclosure")
			}
		}
	}
	if a.Result() != (Result{}) || b.Result().Reason != Repetition {
		t.Fatal(a.Result(), b.Result())
	}
	if !reflect.DeepEqual(a.SpectatorView().Pieces, b.SpectatorView().Pieces) {
		t.Fatal("draw exposed roles")
	}
}
