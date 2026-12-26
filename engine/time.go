package engine

import "errors"

const (
	// Passed gives the turn to the opponent without a move.
	Passed Outcome = "passed"
	// TimedOut ends the game in favor of the opponent.
	TimedOut Outcome = "timed_out"

	TimeOut EndReason = "time_out"
)

// Pass and Expire are for the server's clock alone. Players cannot pass.
// Both count as a turn. A pass leaves the position alone, so it changes neither
// the repetition count nor the count of turns without a loss.
func (g *Game) Pass(side Side) error { return g.skip(side, Passed) }

func (g *Game) Expire(side Side) error { return g.skip(side, TimedOut) }

func (g *Game) skip(side Side, outcome Outcome) error {
	if g.active == "" || side != g.active {
		return errors.New("not your turn")
	}
	g.played++
	g.active = side.Other()
	switch {
	case outcome == TimedOut:
		g.result = Result{side.Other(), TimeOut}
	case !g.hasMove():
		g.result = Result{side, NoMoves}
	}
	if g.result.Reason != "" {
		g.active = ""
	}
	g.appendEvent(Event{Side: side, Turn: &Turn{Move: Move{Turn: g.played}, Outcome: outcome, Result: g.result}})
	return nil
}

// Passes counts the passes of a side in the game and in its latest turns.
func (g *Game) Passes(side Side) (total, row int) {
	streak := true
	for n := g.log; n != nil && n.event.Turn != nil; n = n.prev {
		if n.event.Side != side {
			continue
		}
		if n.event.Turn.Outcome == Passed {
			total++
			if streak {
				row++
			}
		} else {
			streak = false
		}
	}
	return
}
