package engine

import (
	"slices"
	"testing"
)

func square(name string) Square {
	q, err := ParseSquare(name)
	if err != nil {
		panic(err)
	}
	return q
}

func TestLakePeipus(t *testing.T) {
	var board Board
	if (Square{}).String() != "?" || board.At(Square{}) != (Piece{}) {
		t.Fatal("invalid square")
	}
	var blocked []string
	for row := 1; row <= 10; row++ {
		for file := 1; file <= 10; file++ {
			q := Square{file, row}
			if square(q.String()) != q {
				t.Fatalf("bad coordinate %v", q)
			}
			if q.Blocked() {
				blocked = append(blocked, q.String())
			}
		}
	}
	if !slices.Equal(blocked, []string{"C5", "D5", "G5", "H5", "C6", "D6", "G6", "H6"}) {
		t.Fatal(blocked)
	}
	if square("A1") != (Square{1, 1}) || square("J10") != (Square{10, 10}) {
		t.Fatal("axes")
	}
	for _, s := range []string{"", "A", "A0", "K1", "A11", "A01", "A+1", "@9", "1A", "A1 ", "a1"} {
		if _, err := ParseSquare(s); err == nil {
			t.Errorf("accepted %q", s)
		}
	}
	if Formation("unknown") != nil {
		t.Fatal("unknown side")
	}
}

func army(s Side) []Assignment {
	roles := []Role{
		Trap, Scout, Trap, Trapper, Scout, Lieutenant, Warrior, Scout, Trap, Captain,
		Scout, Captain, Trapper, Major, Colonel, Scout, Trapper, Warrior, Lieutenant, Scout,
		Trap, Warrior, Trap, Lieutenant, Flag, Trapper, Trap, General, Major, King,
		Scout, Warrior, Captain, Lieutenant, Scout, Trapper, Captain, Colonel, Major, Spy,
	}
	if s == Order {
		for i := range 20 {
			j := 30 - 10*(i/10) + i%10
			roles[i], roles[j] = roles[j], roles[i]
		}
		roles[4], roles[9] = roles[9], roles[4]
	}
	var a []Assignment
	for i, slot := range Formation(s) {
		a = append(a, Assignment{slot.ID, roles[i]})
	}
	return a
}

func assign(t *testing.T, g *Game, s Side) {
	t.Helper()
	if err := g.Assign(s, army(s)); err != nil {
		t.Fatal(err)
	}
}

func start(t *testing.T, first Side) *Game {
	t.Helper()
	g, err := NewWithFirst(first)
	if err != nil {
		t.Fatal(err)
	}
	assign(t, g, Novgorod)
	assign(t, g, Order)
	return g
}

func TestInvalidAssignmentsAreAtomic(t *testing.T) {
	var g Game
	assign(t, &g, Order)
	before := g
	if err := g.Assign("intruder", army(Novgorod)); err == nil || g != before {
		t.Fatal("invalid side")
	}
	if _, err := NewWithFirst("intruder"); err == nil {
		t.Fatal("invalid first side")
	}
	for name, mutate := range map[string]func([]Assignment) []Assignment{
		"short":         func(a []Assignment) []Assignment { return a[:ArmySize-1] },
		"extra":         func(a []Assignment) []Assignment { return append(a, a[0]) },
		"duplicate":     func(a []Assignment) []Assignment { a[19].ID = a[0].ID; return a },
		"opponent":      func(a []Assignment) []Assignment { a[19].ID = army(Order)[0].ID; return a },
		"missing ID":    func(a []Assignment) []Assignment { a[19].ID = ""; return a },
		"unknown":       func(a []Assignment) []Assignment { a[19].Role = 255; return a },
		"empty role":    func(a []Assignment) []Assignment { a[19].Role = 0; return a },
		"extra general": func(a []Assignment) []Assignment { a[19].Role = General; return a },
		"extra trap":    func(a []Assignment) []Assignment { a[4].Role = Trap; return a },
	} {
		t.Run(name, func(t *testing.T) {
			if err := g.Assign(Novgorod, mutate(army(Novgorod))); err == nil || g != before {
				t.Fatal("accepted or mutated state")
			}
		})
	}
	assign(t, &g, Novgorod)
	if !g.ActiveSide().valid() {
		t.Fatal("failed to recover after rejection")
	}
}

func TestSetupLocksAndStartsOnce(t *testing.T) {
	var g Game
	a := army(Novgorod)
	// Move an objective to the front and submit out of order.
	a[24].Role, a[30].Role = a[30].Role, a[24].Role
	slices.Reverse(a)
	if err := g.Assign(Novgorod, a); err != nil {
		t.Fatal(err)
	}
	clear(a)
	if !g.Ready(Novgorod) || g.Ready(Order) || g.FirstSide() != "" || len(g.LegalMoves()) != 0 {
		t.Fatal("premature start")
	}
	if g.Assign(Novgorod, army(Novgorod)) == nil {
		t.Fatal("reassigned locked side")
	}
	assign(t, &g, Order)
	if !g.FirstSide().valid() || g.FirstSide() != g.ActiveSide() || len(g.LegalMoves()) == 0 {
		t.Fatal("bad start")
	}
	board := g.Board()
	if board.At(square("A4")).Role != Flag {
		t.Fatal("front flag rejected or overwritten")
	}
	ids := map[PieceID]bool{}
	for r, row := range board {
		for _, p := range row {
			if r >= 4 && r < 6 {
				if p != (Piece{}) {
					t.Fatal("occupied midfield")
				}
				continue
			}
			want := Novgorod
			if r >= 6 {
				want = Order
			}
			if p.Side != want || p.ID == "" || ids[p.ID] {
				t.Fatal("invalid slot", p)
			}
			ids[p.ID] = true
		}
	}
	board.put(square("A4"), Piece{})
	if g.board.At(square("A4")).Role != Flag {
		t.Fatal("aliased snapshot")
	}
	before := g
	if g.Assign(Order, army(Order)) == nil || g != before {
		t.Fatal("restarted live game")
	}
}

func TestBlockedOpeningsOnlyReplayOnOlderRules(t *testing.T) {
	g, _ := NewWithFirst(Novgorod)
	n := army(Novgorod)
	for i, from := range []int{0, 2, 8, 20, 22, 26} {
		to := []int{30, 31, 34, 35, 38, 39}[i]
		n[to].Role, n[from].Role = n[from].Role, n[to].Role
	}
	if err := g.Assign(Novgorod, n); err != ErrFlagApproach {
		t.Fatal("sealed midfield", err)
	}
	g, _ = RestoreVersion(adjacencyFull, nil)
	g.first = Novgorod
	if err := g.Assign(Novgorod, n); err != nil {
		t.Fatal(err)
	}
	assign(t, g, Order)
	if g.Result() != (Result{Order, NoMoves}) || g.Played() != 0 || g.ActiveSide() != "" {
		t.Fatal(g.Result())
	}
	restored, err := Restore(g.PrivateEvents())
	if err != nil || restored.Result() != g.Result() {
		t.Fatal("blocked deployment lost on replay", err)
	}
	if _, err := RestoreVersion(CompactVersion, g.PrivateEvents()); err == nil {
		t.Fatal("changed format on restore")
	}
}

func TestOpenApproach(t *testing.T) {
	for _, tc := range []struct {
		flag        string
		traps       []string
		lastAllowed int
		fullOnly    bool
	}{
		{"A1", []string{"B1", "A2"}, legacyFull, false},
		{"A1", []string{"A2", "B2"}, RulesVersion, false},
		{"A1", []string{"A2", "B2", "C1"}, adjacencyFull, false},
		{"C1", []string{"A1", "B2", "C2", "D1"}, adjacencyFull, true},
		{"C1", []string{"A1", "C2", "D1", "B3"}, RulesVersion, true},
		{"A1", []string{"A3", "B2", "C1"}, adjacencyFull, true},
		{"C4", []string{"B4", "C3", "D3", "E4"}, adjacencyFull, true},
		{"E1", []string{"E2", "D1", "F1"}, legacyFull, false},
		{"E1", []string{"D1", "F1"}, RulesVersion, false},
		{"E2", []string{"D2", "E1", "F2"}, legacyFull, false},
		{"E2", []string{"D2", "F2"}, RulesVersion, false},
		{"C4", []string{"C3", "B4", "D4"}, legacyFull, true},
		{"C4", []string{"B4", "D4"}, RulesVersion, true},
	} {
		for v := legacyCompact; v <= RulesVersion; v++ {
			if tc.fullOnly && IsCompactVersion(v) {
				continue
			}
			for _, side := range []Side{Novgorod, Order} {
				g, err := RestoreVersion(v, nil)
				if err != nil {
					t.Fatal(err)
				}
				// Mirror the same test for the Order. Fill unused trap slots far from the Flag.
				roles := g.Roster()
				slots := g.Formation(side)
				traps := append(slices.Clone(tc.traps), "J1", "J2", "I1", "I2", "H1", "H2")
				var input []Assignment
				for _, slot := range slots {
					q := slot.At
					if side == Order {
						q.Row = Size + 1 - q.Row
					}
					var role Role
					switch {
					case q.String() == tc.flag:
						role = Flag
					case slices.Contains(traps[:g.Roster()[Trap]], q.String()):
						role = Trap
					default:
						role = Spy
						for roles[role] == 0 {
							role++
						}
					}
					roles[role]--
					input = append(input, Assignment{slot.ID, role})
				}
				before := *g
				err = g.Assign(side, input)
				if v > tc.lastAllowed {
					if err != ErrFlagApproach || *g != before {
						t.Fatalf("expected rejection without mutation: version=%d side=%s flag=%s traps=%v err=%v", v, side, tc.flag, tc.traps, err)
					}
					continue
				}
				if err != nil {
					t.Fatalf("version=%d side=%s flag=%s traps=%v err=%v", v, side, tc.flag, tc.traps, err)
				}
				compareReplay(t, g, g.PrivateEvents())
			}
		}
	}
}
