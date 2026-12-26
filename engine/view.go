package engine

import "errors"

// VisiblePiece includes a role for the owner or after a combat reveal. Public
// lets the owner's client show the second plate without knowing the other seat.
type VisiblePiece struct {
	ID       PieceID `json:"id"`
	Side     Side    `json:"side"`
	At       string  `json:"at"`
	Role     string  `json:"role,omitempty"`
	Strength int     `json:"strength,omitempty"`
	Public   bool    `json:"public,omitempty"`
}

// Preview describes the action, never the predicted outcome.
type Preview struct {
	Turn   int     `json:"turn"`
	ID     PieceID `json:"id"`
	From   string  `json:"from"`
	To     string  `json:"to"`
	Target PieceID `json:"target,omitempty"`
}

type View struct {
	ArmySize      int            `json:"armySize,omitempty"`
	NovgorodReady bool           `json:"novgorodReady"`
	OrderReady    bool           `json:"orderReady"`
	First         Side           `json:"first,omitempty"`
	Active        Side           `json:"active,omitempty"`
	Played        int            `json:"played"`
	Pieces        []VisiblePiece `json:"pieces"`
	Legal         []Preview      `json:"legal,omitempty"`
	Result        Result         `json:"result"`
}

// VisibleTurn shows the participants at their pre-move squares, with the
// knowledge available at resolution time, including this combat's reveals.
type VisibleTurn struct {
	Turn     int           `json:"turn"`
	Actor    VisiblePiece  `json:"actor"`
	To       string        `json:"to"`
	Defender *VisiblePiece `json:"defender,omitempty"`
	Outcome  Outcome       `json:"outcome"`
	Result   Result        `json:"result"`
}

// Name returns the role label used in roster submissions and visible pieces.
func (r Role) Name() string {
	if r > Flag {
		return ""
	}
	return [...]string{
		Spy: "Spy", Scout: "Scout", Trapper: "Trapper", Warrior: "Warrior",
		Lieutenant: "Lieutenant", Captain: "Captain", Major: "Major",
		Colonel: "Colonel", General: "General", King: "King", Trap: "Trap", Flag: "Flag",
	}[r]
}

func (g *Game) visible(p Piece, q Square, seat Side, turn int) VisiblePiece {
	v := VisiblePiece{ID: p.ID, Side: p.Side, At: q.String()}
	if g.log != nil {
		first, ok := g.log.publicSince[p.ID]
		v.Public = ok && first <= turn
	}
	if p.Side == seat || v.Public {
		v.Role = p.Role.Name()
		v.Strength = p.Role.Strength()
	}
	return v
}

var errSeat = errors.New("invalid seat")

// SeatView must be called with a server-authenticated seat, never a camera side.
func (g *Game) SeatView(seat Side) (View, error) {
	if !seat.valid() {
		return View{}, errSeat
	}
	return g.view(seat), nil
}

// SpectatorView is independent of the camera. A spectator has no private army.
func (g *Game) SpectatorView() View { return g.view("") }

func (g *Game) view(seat Side) View {
	v := View{ArmySize: g.ArmySize(), NovgorodReady: g.Ready(Novgorod), OrderReady: g.Ready(Order), Active: g.active, Played: g.played, Result: g.result}
	if !v.NovgorodReady || !v.OrderReady {
		// Fixed slots are public before either commander submits roles.
		for _, s := range []Side{Novgorod, Order} {
			for _, slot := range g.Formation(s) {
				p := g.board.At(slot.At)
				if p.ID == "" {
					p = Piece{ID: slot.ID, Side: s}
				}
				v.Pieces = append(v.Pieces, g.visible(p, slot.At, seat, 0))
			}
		}
		return v
	}
	v.First = g.first
	for row := range g.board {
		for file, p := range g.board[row] {
			if p.ID != "" {
				v.Pieces = append(v.Pieces, g.visible(p, Square{file + 1, row + 1}, seat, g.played))
			}
		}
	}
	if seat != "" && seat == g.active {
		for from, m := range g.moves {
			v.Legal = append(v.Legal, g.preview(from, m))
		}
	}
	return v
}

func (g *Game) preview(from Square, m Move) Preview {
	return Preview{Turn: m.Turn, ID: m.ID, From: from.String(), To: m.To.String(), Target: g.board.At(m.To).ID}
}

func (g *Game) PreviewMove(seat Side, m Move) (Preview, error) {
	from, err := g.validateMove(seat, m)
	if err != nil {
		return Preview{}, err
	}
	return g.preview(from, m), nil
}

// SeatHistory returns only resolved turns after the given turn number.
// Deployments never enter a client history.
func (g *Game) SeatHistory(seat Side, after int) ([]VisibleTurn, error) {
	if !seat.valid() {
		return nil, errSeat
	}
	return g.turnsSince(seat, after)
}

func (g *Game) SpectatorHistory(after int) ([]VisibleTurn, error) {
	return g.turnsSince("", after)
}

func (g *Game) turnsSince(seat Side, after int) ([]VisibleTurn, error) {
	if after < 0 || after > g.played {
		return nil, errors.New("invalid history cursor")
	}
	turns := make([]VisibleTurn, g.played-after)
	n := g.log
	for i := len(turns) - 1; i >= 0; i-- {
		tr := n.event.Turn
		if tr.Attacker.ID == "" { // A turn lost to the clock names only its side.
			turns[i] = VisibleTurn{Turn: tr.Move.Turn, Actor: VisiblePiece{Side: n.event.Side}, Outcome: tr.Outcome, Result: tr.Result}
			n = n.prev
			continue
		}
		v := VisibleTurn{Turn: tr.Move.Turn, To: tr.Move.To.String(), Outcome: tr.Outcome, Result: tr.Result}
		v.Actor = g.visible(tr.Attacker, tr.From, seat, v.Turn)
		if tr.Defender.ID != "" {
			d := g.visible(tr.Defender, tr.Move.To, seat, v.Turn)
			v.Defender = &d
		}
		turns[i] = v
		n = n.prev
	}
	return turns, nil
}
