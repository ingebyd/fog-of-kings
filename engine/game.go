package engine

import (
	"crypto/rand"
	"errors"
	"slices"
)

const QuietLimit = 80

type EndReason string

const (
	FlagCaptured EndReason = "flag_captured"
	NoMoves      EndReason = "no_moves"
	Repetition   EndReason = "threefold_repetition"
	NoLosses     EndReason = "no_losses"
)

// Result is empty during play. A draw has a reason and no winner.
type Result struct {
	Winner Side      `json:"winner,omitempty"`
	Reason EndReason `json:"reason,omitempty"`
}

type Move struct {
	Turn int
	ID   PieceID
	To   Square
}

type Outcome string

const (
	Advance      Outcome = "advance"
	AttackerWins Outcome = "attacker_wins"
	DefenderWins Outcome = "defender_wins"
	BothFall     Outcome = "both_fall"
)

// Turn records both participants before removal. Defender is empty for a quiet move.
type Turn struct {
	Move               Move
	From               Square
	Attacker, Defender Piece
	Outcome            Outcome
	Result             Result
}

// Game is owned by one match. Serialize commands at the server boundary.
// The zero value accepts assignments and chooses the first side once both lock.
type Game struct {
	version                   int // Zero selects the current full-size rules.
	board                     Board
	novgorodReady, orderReady bool
	first, active             Side
	played, quiet             int
	result                    Result
	history                   *occurrence
	log                       *journal
}

// NewWithFirst fixes the opening side for deterministic tests and replay.
// Live games use a zero Game and record FirstSide after the second assignment.
func NewWithFirst(first Side) (*Game, error) {
	if !first.valid() {
		return nil, errors.New("invalid first side")
	}
	return &Game{first: first}, nil
}

func (g *Game) Ready(side Side) bool {
	return side == Novgorod && g.novgorodReady || side == Order && g.orderReady
}

func (g *Game) Board() Board     { return g.board }
func (g *Game) FirstSide() Side  { return g.first }
func (g *Game) ActiveSide() Side { return g.active }
func (g *Game) Played() int      { return g.played }
func (g *Game) Result() Result   { return g.result }

func (g *Game) Assign(side Side, assignments []Assignment) error {
	if !side.valid() {
		return errors.New("invalid side")
	}
	if g.Ready(side) {
		return errors.New("assignment already locked")
	}
	if err := g.deploy(side, assignments); err != nil {
		return err
	}
	if side == Novgorod {
		g.novgorodReady = true
	} else {
		g.orderReady = true
	}
	deployment := &Deployment{Assignments: slices.Clone(assignments)}
	if g.novgorodReady && g.orderReady {
		if g.first == "" {
			var draw [1]byte
			rand.Read(draw[:])
			g.first = []Side{Novgorod, Order}[draw[0]&1]
		}
		g.active = g.first
		deployment.First = g.first
		// All six open files can be blocked by immobile pieces at setup.
		g.result = g.adjudicate(0)
		if g.result.Reason != "" {
			g.active = ""
		}
	}
	g.appendEvent(Event{Side: side, Deployment: deployment})
	return nil
}

// LegalMoves enumerates targets without consulting enemy roles.
func (g *Game) LegalMoves() []Move {
	var moves []Move
	for _, move := range g.moves {
		moves = append(moves, move)
	}
	return moves
}

// Keep validation, enumeration and the no-moves check on one path.
func (g *Game) moves(yield func(Square, Move) bool) {
	if g.active == "" {
		return
	}
	for row := range g.board {
		for file, p := range g.board[row] {
			if p.Side != g.active || p.Role.Strength() == 0 {
				continue
			}
			from := Square{file + 1, row + 1}
			for _, d := range directions {
				q := from
				for {
					q.File += d.File
					q.Row += d.Row
					if !q.Valid() || q.Blocked() {
						break
					}
					target := g.board.At(q)
					if target.Side == p.Side {
						break
					}
					if !yield(from, Move{g.played + 1, p.ID, q}) {
						return
					}
					if target.ID != "" || p.Role != Scout {
						break
					}
				}
			}
		}
	}
}

func (g *Game) hasMove() bool {
	for range g.moves {
		return true
	}
	return false
}

func resolve(attacker, defender Role) Outcome {
	switch {
	case defender == 0:
		return Advance
	case defender == Flag:
		return AttackerWins
	case defender == Trap:
		if attacker == Trapper {
			return AttackerWins
		}
		return DefenderWins
	case attacker == Spy && defender == King:
		return AttackerWins
	case attacker.Strength() > defender.Strength():
		return AttackerWins
	case attacker.Strength() < defender.Strength():
		return DefenderWins
	default:
		return BothFall
	}
}

// Apply checks the acting seat and the one-based turn before changing anything.
func (g *Game) Apply(side Side, move Move) (Turn, error) {
	from, err := g.validateMove(side, move)
	if err != nil {
		return Turn{}, err
	}
	tr := g.execute(from, move)
	g.appendEvent(Event{Side: side, Turn: &tr})
	return tr, nil
}

func (g *Game) validateMove(side Side, move Move) (Square, error) {
	if g.active == "" || side != g.active {
		return Square{}, errors.New("not your turn")
	}
	if move.Turn != g.played+1 {
		return Square{}, errors.New("unexpected turn number")
	}
	for from, legal := range g.moves {
		if legal == move {
			return from, nil
		}
	}
	return Square{}, errors.New("illegal move")
}

func (g *Game) execute(from Square, move Move) Turn {
	a, d := g.board.At(from), g.board.At(move.To)
	outcome := resolve(a.Role, d.Role)
	g.board.put(from, Piece{})
	switch outcome {
	case Advance, AttackerWins:
		g.board.put(move.To, a)
	case BothFall:
		g.board.put(move.To, Piece{})
	}
	g.played++
	if outcome == Advance {
		g.quiet++
	} else {
		g.quiet = 0
		// A lost piece can never reappear, so no earlier position can recur.
		g.history = nil
	}
	g.active = g.active.Other()
	g.result = g.adjudicate(d.Role)
	if g.result.Reason != "" {
		g.active = ""
	}
	return Turn{move, from, a, d, outcome, g.result}
}

// A position compares roles and sides exactly, independent of IDs and knowledge.
type position struct {
	Next  Side
	Cells [Size][Size]int8
}

// At most QuietLimit previous positions can matter. Immutable links let
// callers copy a Game for simulation without sharing mutable counters.
type occurrence struct {
	key  position
	prev *occurrence
}

func (g *Game) position() position {
	key := position{Next: g.active}
	for row := range g.board {
		for file, p := range g.board[row] {
			r := int8(p.Role)
			if p.Side == Order {
				r = -r
			}
			key.Cells[row][file] = r
		}
	}
	return key
}

func (g *Game) adjudicate(defender Role) Result {
	if defender == Flag {
		return Result{g.active.Other(), FlagCaptured}
	}
	if !g.hasMove() {
		return Result{g.active.Other(), NoMoves}
	}
	key := g.position()
	count := 1
	for h := g.history; h != nil; h = h.prev {
		if h.key == key {
			count++
			if count == 3 {
				return Result{Reason: Repetition}
			}
		}
	}
	g.history = &occurrence{key, g.history}
	if g.quiet >= QuietLimit {
		return Result{Reason: NoLosses}
	}
	return Result{}
}
