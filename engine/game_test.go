package engine

import (
	"reflect"
	"slices"
	"testing"
)

func (g *Game) place(name string, side Side, r Role) {
	g.board.put(square(name), Piece{PieceID(name), side, r})
}

func play(t *testing.T, g *Game, from, to string) Turn {
	t.Helper()
	move := Move{g.Played() + 1, g.board.At(square(from)).ID, square(to)}
	turn, err := g.Apply(g.ActiveSide(), move)
	if err != nil {
		t.Fatalf("%s to %s, turn %d: %v", from, to, move.Turn, err)
	}
	if turn.From != square(from) || turn.Move != move || turn.Result != g.Result() {
		t.Fatal(turn)
	}
	return turn
}

func reject(t *testing.T, g *Game, s Side, m Move) {
	t.Helper()
	before := *g
	turn, err := g.Apply(s, m)
	if err == nil || *g != before || turn != (Turn{}) {
		t.Fatalf("rejection failed for %v %v", s, m)
	}
}

func TestIllegalMovesAndRetries(t *testing.T) {
	var waiting Game
	assign(t, &waiting, Novgorod)
	m := Move{1, "novgorod-B4", square("B5")}
	reject(t, &waiting, Novgorod, m)
	g := start(t, Novgorod)
	reject(t, g, Order, m)
	reject(t, g, "", m)
	for _, bad := range []Move{
		{0, m.ID, m.To}, {2, m.ID, m.To}, {1, "", m.To}, {1, "order-B7", square("B6")},
		{1, m.ID, Square{}}, {1, m.ID, Square{11, 3}}, {1, m.ID, square("B4")},
		{1, m.ID, square("C5")}, {1, m.ID, square("B3")}, {1, m.ID, square("B6")},
	} {
		reject(t, g, Novgorod, bad)
	}
	play(t, g, "B4", "B5")
	play(t, g, "B7", "B6")
	reject(t, g, Novgorod, m)
	if g.Played() != 2 || g.FirstSide() != Novgorod {
		t.Fatal("stale turn applied")
	}
}

func TestMovement(t *testing.T) {
	g := Game{active: Novgorod}
	g.place("E5", Novgorod, Scout)
	g.place("E2", Novgorod, Flag)
	g.place("A3", Novgorod, Trap)
	g.place("E8", Order, King)
	want := []string{"E6", "E7", "E8", "E4", "E3", "F5"}
	var got []string
	for _, m := range g.LegalMoves() {
		if m.ID != "E5" {
			t.Fatal("immobile piece", m)
		}
		got = append(got, m.To.String())
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatal(got)
	}
	for _, to := range []string{"E1", "E2", "E9", "C5", "D5", "H5", "F6"} {
		reject(t, &g, Novgorod, Move{1, "E5", square(to)})
	}
	if turn := play(t, &g, "E5", "E8"); turn.Outcome != DefenderWins || g.board.At(square("E8")).Role != King || g.board.At(square("E5")) != (Piece{}) {
		t.Fatal(turn)
	}
	g = Game{active: Order}
	g.place("E4", Order, Warrior)
	moves := g.LegalMoves()
	if len(moves) != 4 {
		t.Fatal(moves)
	}
	for _, target := range []string{"D4", "F4", "E3", "E5"} {
		if !slices.Contains(moves, Move{1, "E4", square(target)}) {
			t.Fatal(target)
		}
	}
}

func TestCombatMatrix(t *testing.T) {
	// Columns run from Spy to King, then Trap and Flag.
	// W advances, L leaves the defender in place, X removes both.
	rows := []string{
		"XLLLLLLLLWLW",
		"WXLLLLLLLLLW",
		"WWXLLLLLLLWW",
		"WWWXLLLLLLLW",
		"WWWWXLLLLLLW",
		"WWWWWXLLLLLW",
		"WWWWWWXLLLLW",
		"WWWWWWWXLLLW",
		"WWWWWWWWXLLW",
		"WWWWWWWWWXLW",
	}
	for i, row := range rows {
		for j, c := range row {
			a, d := Role(i+1), Role(j+1)
			g := Game{active: Novgorod, quiet: 79}
			g.place("A4", Novgorod, a)
			g.place("B4", Order, d)
			g.place("J10", Order, Scout)
			attacker, defender := g.board.At(square("A4")), g.board.At(square("B4"))
			tr := play(t, &g, "A4", "B4")
			wantOutcome := map[rune]Outcome{'W': AttackerWins, 'L': DefenderWins, 'X': BothFall}[c]
			wantPiece := map[rune]Piece{'W': attacker, 'L': defender, 'X': {}}[c]
			if tr.Attacker != attacker || tr.Defender != defender || tr.Outcome != wantOutcome ||
				g.board.At(square("B4")) != wantPiece || g.board.At(square("A4")) != (Piece{}) || g.quiet != 0 {
				t.Fatalf("attacker %d defender %d: %+v", a, d, tr)
			}
			want := Result{}
			if d == Flag {
				want = Result{Novgorod, FlagCaptured}
			}
			if tr.Result != want {
				t.Fatal(tr.Result)
			}
		}
	}
}

func TestTrapSurvivesUntilDisarmed(t *testing.T) {
	g := Game{active: Novgorod}
	g.place("E4", Order, Trap)
	g.place("J10", Order, Scout)
	g.place("D4", Novgorod, King)
	g.place("E1", Novgorod, Scout)
	g.place("F4", Novgorod, Trapper)
	for _, from := range []string{"D4", "E1"} {
		if tr := play(t, &g, from, "E4"); tr.Outcome != DefenderWins || tr.Defender.ID != "E4" {
			t.Fatal(tr)
		}
		if from == "D4" {
			play(t, &g, "J10", "J9")
		} else {
			play(t, &g, "J9", "J10")
		}
	}
	if tr := play(t, &g, "F4", "E4"); tr.Outcome != AttackerWins || g.board.At(square("E4")).Role != Trapper {
		t.Fatal(tr)
	}
}

func TestCompleteGameAndReplay(t *testing.T) {
	run := func(g *Game) []Turn {
		var turns []Turn
		if g.FirstSide() == Order {
			turns = append(turns, play(t, g, "B7", "B6"))
		}
		turns = append(turns,
			play(t, g, "E4", "E7"), // Scout defeats Spy at range.
			play(t, g, "A7", "A4"), // Both Scouts fall.
		)
		if g.board.At(square("A7")) != (Piece{}) || g.board.At(square("A4")) != (Piece{}) {
			t.Fatal("tie left a Scout behind")
		}
		turns = append(turns, play(t, g, "E7", "E8"))
		if g.Played() != len(turns) || g.Result() != (Result{Novgorod, FlagCaptured}) || g.ActiveSide() != "" ||
			len(g.LegalMoves()) != 0 || g.board.At(square("E8")).ID != "novgorod-E4" {
			t.Fatal(turns)
		}
		reject(t, g, Order, Move{g.Played() + 1, "order-C7", square("C6")})
		return turns
	}
	g := new(Game)
	assign(t, g, Order)
	assign(t, g, Novgorod)
	first := run(g)
	replay := start(t, g.FirstSide())
	second := run(replay)
	h1, _ := g.SpectatorHistory(0)
	h2, _ := replay.SpectatorHistory(0)
	if !slices.Equal(first, second) || g.Board() != replay.Board() || g.Result() != replay.Result() ||
		g.Played() != replay.Played() || g.ActiveSide() != replay.ActiveSide() || !reflect.DeepEqual(h1, h2) {
		t.Fatal("replay diverged")
	}
}

func TestOrderCapturesFlag(t *testing.T) {
	g, err := NewWithFirst(Order)
	if err != nil {
		t.Fatal(err)
	}
	for _, side := range []Side{Novgorod, Order} {
		// Put the Order Scout opposite Novgorod's Spy on the E file.
		a := army(side)
		i := 4
		if side == Novgorod {
			i = 34
		}
		a[i].Role, a[i+5].Role = a[i+5].Role, a[i].Role
		if err := g.Assign(side, a); err != nil {
			t.Fatal(err)
		}
	}
	play(t, g, "E7", "E4")
	play(t, g, "B4", "B5")
	if tr := play(t, g, "E4", "E3"); tr.Result != (Result{Order, FlagCaptured}) {
		t.Fatal(tr)
	}
}

func TestLastMobilePiecesTie(t *testing.T) {
	g := Game{active: Order}
	g.place("A1", Novgorod, Flag)
	g.place("A10", Order, Flag)
	g.place("E4", Novgorod, Warrior)
	g.place("E5", Order, Warrior)
	tr := play(t, &g, "E5", "E4")
	if tr.Outcome != BothFall || tr.Result != (Result{Order, NoMoves}) {
		t.Fatal(tr)
	}
}

func TestThreefoldRepetition(t *testing.T) {
	g := start(t, Order)
	for i := 0; i < 2; i++ {
		play(t, g, "B7", "B6")
		play(t, g, "B4", "B5")
		play(t, g, "B6", "B7")
		play(t, g, "B5", "B4")
		if i == 0 && g.Result() != (Result{}) {
			t.Fatal("early draw")
		}
	}
	if g.Result() != (Result{Reason: Repetition}) || g.Played() != 8 {
		t.Fatal(g.Result())
	}
}

func TestPositionIdentity(t *testing.T) {
	g := start(t, Order)
	key := g.position()
	g.board[0][0].ID, g.board[0][2].ID = g.board[0][2].ID, g.board[0][0].ID
	g.played = 12
	if g.position() != key {
		t.Fatal("identical traps or turn count affect repetition")
	}
	g.active = Novgorod
	if g.position() == key {
		t.Fatal("side to move omitted")
	}
	g.active = Order
	g.board[0][0].Side = Order
	if g.position() == key {
		t.Fatal("owner omitted")
	}
	g.board[0][0].Side = Novgorod
	g.board[0][0].Role = Flag
	if g.position() == key {
		t.Fatal("role omitted")
	}
}

func TestNoMovesTakesPriority(t *testing.T) {
	g := Game{active: Novgorod, quiet: 79}
	g.place("E2", Novgorod, Warrior)
	g.place("J10", Order, Scout)
	g.place("I10", Order, Flag)
	g.place("J9", Order, Trap)
	if tr := play(t, &g, "E2", "E3"); tr.Result != (Result{Novgorod, NoMoves}) {
		t.Fatal(tr)
	}
}

func TestQuietLimit(t *testing.T) {
	g, err := RestoreVersion(CompactVersion, nil)
	if err != nil {
		t.Fatal(err)
	}
	g.first = Novgorod
	for _, side := range []Side{Novgorod, Order} {
		roles := army(side)
		if side == Novgorod {
			roles = roles[20:]
		}
		var a []Assignment
		for i, slot := range g.Formation(side) {
			a = append(a, Assignment{slot.ID, roles[i].Role})
		}
		if err := g.Assign(side, a); err != nil {
			t.Fatal(err)
		}
	}
	play(t, g, "B2", "B3")
	play(t, g, "B9", "B8")
	play(t, g, "B3", "B2")
	play(t, g, "B8", "B9")
	play(t, g, "E2", "E9")
	lastLoss := g.Played()
	// Different circuit lengths keep the combined position from repeating.
	lanes := [][]string{
		{"A3", "B3", "C3", "D3", "E3", "F3", "G3", "H3", "I3", "J3", "J4", "I4", "H4", "G4", "F4", "E4", "D4", "C4", "B4", "A4"},
		{"A8", "B8", "C8", "D8", "E8", "F8", "G8", "H8", "I8", "I7", "H7", "G7", "F7", "E7", "D7", "C7", "B7", "A7"},
	}
	from := []string{"A2", "A9"}
	for i := range 80 {
		if i == 79 {
			var err error
			g, err = Restore(stored(t, g))
			if err != nil {
				t.Fatal(err)
			}
		}
		s := (i + 1) % 2
		to := lanes[s][(i/2)%len(lanes[s])]
		tr := play(t, g, from[s], to)
		from[s] = to
		if i < 79 && tr.Result != (Result{}) {
			t.Fatalf("early result at %d: %+v", i+1, tr)
		}
	}
	if g.Result() != (Result{Reason: NoLosses}) || g.Played() != lastLoss+80 {
		t.Fatal(g.Result())
	}
}
