package engine

import "testing"

func TestPassAndTimeOut(t *testing.T) {
	g, err := NewWithFirst(Novgorod)
	if err != nil {
		t.Fatal(err)
	}
	for _, side := range []Side{Novgorod, Order} {
		var roles []Assignment
		i := 0
		for role, n := range Roster() {
			for range n {
				roles = append(roles, Assignment{Formation(side)[i].ID, Role(role)})
				i++
			}
		}
		if err := g.Assign(side, roles); err != nil {
			t.Fatal(err)
		}
	}
	if g.Pass(Order) == nil {
		t.Fatal("only the side to move runs out of time")
	}
	before := g.Board()
	if err := g.Pass(Novgorod); err != nil || g.ActiveSide() != Order || g.Played() != 1 || g.Board() != before || g.quiet != 0 {
		t.Fatal("pass", err)
	}
	if err := g.Expire(Order); err != nil || g.Result() != (Result{Novgorod, TimeOut}) || g.ActiveSide() != "" {
		t.Fatal("expire", err, g.Result())
	}
	if total, row := g.Passes(Novgorod); total != 1 || row != 1 {
		t.Fatal("passes", total, row)
	}
	again, err := Restore(g.PrivateEvents())
	if err != nil || again.Result() != g.Result() || again.Played() != 2 {
		t.Fatal("restore", err)
	}
	turns, err := again.SeatHistory(Order, 0)
	if err != nil || len(turns) != 2 || turns[0].Outcome != Passed || turns[0].Actor != (VisiblePiece{Side: Novgorod}) || turns[1].Result.Winner != Novgorod {
		t.Fatal("history", turns, err)
	}
}
