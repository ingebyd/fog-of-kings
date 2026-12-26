// Package engine implements the server's private Fog of Kings match state.
// Board and combat data contain hidden roles. Never send them to clients directly.
package engine

import (
	"errors"
	"fmt"
	"strconv"
)

const (
	Size            = 10
	ArmySize        = 4 * Size
	CompactArmySize = 2 * Size
)

type Side string

const (
	Novgorod Side = "novgorod"
	Order    Side = "order"
)

func (s Side) valid() bool { return s == Novgorod || s == Order }

// Other returns the opposing side.
func (s Side) Other() Side {
	if s == Novgorod {
		return Order
	}
	return Novgorod
}

// Square uses one-based coordinates from Novgorod's perspective. A1 is (1,1).
type Square struct{ File, Row int }

var directions = [...]Square{{0, 1}, {0, -1}, {1, 0}, {-1, 0}}

func ParseSquare(s string) (Square, error) {
	if len(s) == 2 || len(s) == 3 {
		row, err := strconv.Atoi(s[1:])
		q := Square{int(s[0]) - 'A' + 1, row}
		if err == nil && q.Valid() && q.String() == s {
			return q, nil
		}
	}
	return Square{}, fmt.Errorf("invalid square %q", s)
}

func (q Square) Valid() bool {
	return q.File >= 1 && q.File <= Size && q.Row >= 1 && q.Row <= Size
}

func (q Square) String() string {
	if !q.Valid() {
		return "?"
	}
	return string(rune('A'+q.File-1)) + strconv.Itoa(q.Row)
}

func (q Square) Blocked() bool {
	return (q.Row == 5 || q.Row == 6) && (q.File == 3 || q.File == 4 || q.File == 7 || q.File == 8)
}

type Role uint8

const (
	Spy Role = iota + 1
	Scout
	Trapper
	Warrior
	Lieutenant
	Captain
	Major
	Colonel
	General
	King
	Trap
	Flag
)

// Strength is zero for immobile objectives.
func (r Role) Strength() int {
	if r >= Spy && r <= King {
		return int(r)
	}
	return 0
}

// Roster returns a fresh count table, indexed by role.
func Roster() [Flag + 1]int {
	return [Flag + 1]int{
		Spy: 1, Scout: 8, Trapper: 5, Warrior: 4, Lieutenant: 4, Captain: 4,
		Major: 3, Colonel: 2, General: 1, King: 1, Trap: 6, Flag: 1,
	}
}

type PieceID string

type Slot struct {
	ID PieceID
	At Square
}

// Formation IDs remain tied to the original miniature throughout the game.
func Formation(side Side) []Slot {
	return new(Game).Formation(side)
}

func (g *Game) ArmySize() int {
	if IsCompactVersion(g.version) {
		return CompactArmySize
	}
	return ArmySize
}

func (g *Game) Roster() [Flag + 1]int {
	if IsCompactVersion(g.version) {
		return [Flag + 1]int{Spy: 1, Scout: 2, Trapper: 2, Warrior: 2, Lieutenant: 2, Captain: 2,
			Major: 2, Colonel: 1, General: 1, King: 1, Trap: 3, Flag: 1}
	}
	return Roster()
}

func (g *Game) Formation(side Side) []Slot {
	if !side.valid() {
		return nil
	}
	rows := g.ArmySize() / Size
	start := 1
	if side == Order {
		start = Size - rows + 1
	}
	slots := make([]Slot, 0, g.ArmySize())
	for row := start; row < start+rows; row++ {
		for file := 1; file <= Size; file++ {
			q := Square{file, row}
			slots = append(slots, Slot{PieceID(string(side) + "-" + q.String()), q})
		}
	}
	return slots
}

type Assignment struct {
	ID   PieceID
	Role Role
}

type Piece struct {
	ID   PieceID
	Side Side
	Role Role
}

// Board is a value snapshot. An empty square contains the zero Piece.
type Board [Size][Size]Piece

func (b *Board) At(q Square) Piece {
	if !q.Valid() {
		return Piece{}
	}
	return b[q.Row-1][q.File-1]
}

func (b *Board) put(q Square, p Piece) { b[q.Row-1][q.File-1] = p }

var ErrFlagApproach = errors.New("flag requires an open approach")

// The original check only counts immediate neighbors.
func (b *Board) openApproach(flag Square) bool {
	traps, open := 0, 0
	for _, d := range directions {
		q := Square{flag.File + d.File, flag.Row + d.Row}
		if !q.Valid() || q.Blocked() {
			continue
		}
		if b.At(q).Role == Trap {
			traps++
		} else {
			open++
		}
	}
	return traps <= 2 && open > 0
}

// A guard can move, but an entire pocket of guards can be sealed by Traps.
// Stop at neutral ground so the opponent's secret setup cannot affect the answer.
func (b *Board) reachesMidfield(flag Square) bool {
	var seen [Size + 1][Size + 1]bool
	seen[flag.Row][flag.File] = true
	queue := []Square{flag}
	for i := 0; i < len(queue); i++ {
		p := queue[i]
		for _, d := range directions {
			q := Square{p.File + d.File, p.Row + d.Row}
			if !q.Valid() || q.Blocked() || seen[q.Row][q.File] || b.At(q).Role == Trap {
				continue
			}
			if q.Row == Size/2 || q.Row == Size/2+1 {
				return true
			}
			seen[q.Row][q.File] = true
			queue = append(queue, q)
		}
	}
	return false
}

// Validate the entire submission before placing any piece.
func (g *Game) deploy(side Side, assignments []Assignment) error {
	if len(assignments) != g.ArmySize() {
		return fmt.Errorf("expected %d assignments", g.ArmySize())
	}
	remaining := g.Roster()
	slots := make(map[PieceID]Square, g.ArmySize())
	for _, slot := range g.Formation(side) {
		slots[slot.ID] = slot.At
	}
	next := g.board
	var flag Square
	for _, a := range assignments {
		q, ok := slots[a.ID]
		if !ok {
			return fmt.Errorf("unknown or duplicate piece %q", a.ID)
		}
		delete(slots, a.ID)
		if int(a.Role) >= len(remaining) || remaining[a.Role] == 0 {
			return fmt.Errorf("invalid or excess role %d", a.Role)
		}
		remaining[a.Role]--
		if a.Role == Flag {
			flag = q
		}
		next.put(q, Piece{a.ID, side, a.Role})
	}
	if g.rulesVersion() > legacyFull && !next.openApproach(flag) {
		return ErrFlagApproach
	}
	if g.rulesVersion() > adjacencyFull && !next.reachesMidfield(flag) {
		return ErrFlagApproach
	}
	g.board = next
	return nil
}
