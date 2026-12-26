package arena

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"math/big"
	"slices"
	"strconv"
	"time"

	"lastenclave/engine"
)

// Time limits follow War of Light. Each side has its own clock for the battle
// and a limit for every move. Over the limit the turn passes to the opponent.
// The second pass in a row, the third in a battle or an empty clock loses.
// Battles made with the host key have no clock.
const clocks = `
CREATE TABLE IF NOT EXISTS clocks (
 battle TEXT PRIMARY KEY REFERENCES battles(id),
 minutes INTEGER NOT NULL,
 move_minutes INTEGER NOT NULL,
 novgorod_ms INTEGER NOT NULL,
 order_ms INTEGER NOT NULL,
 since INTEGER NOT NULL DEFAULT 0,
 due INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS clocks_due ON clocks(due) WHERE due>0;
`

const (
	setupTime  = 3 * time.Minute // To assign roles once both agents are connected.
	moveGrace  = 3 * time.Second // For a move already on its way.
	passTotal  = 3
	passRow    = 2
	thinkShare = 30 // A suggested move takes this part of the remaining clock.
)

var (
	battleMinutes = []int{5, 10, 15, 30, 60}
	moveMinutes   = []int{1, 2, 3}
	errLate       = &problem{status: 409, message: "Time ran out. Call get_state for the current position."}
)

type clock struct {
	battle         string
	minutes, limit int
	left           map[engine.Side]int64
	since, due     int64 // Unix milliseconds. Due is zero while nothing runs.
}

func insertClock(ctx context.Context, tx *sql.Tx, id string, minutes, limit int) error {
	ms := int64(minutes) * 60000
	_, err := tx.ExecContext(ctx, "INSERT INTO clocks(battle,minutes,move_minutes,novgorod_ms,order_ms) VALUES(?,?,?,?,?)", id, minutes, limit, ms, ms)
	return err
}

// loadClock returns nil for a battle without time limits.
func loadClock(ctx context.Context, q querier, id string) (*clock, error) {
	c := clock{battle: id}
	var novgorod, order int64
	err := q.QueryRowContext(ctx, "SELECT minutes,move_minutes,novgorod_ms,order_ms,since,due FROM clocks WHERE battle=?", id).
		Scan(&c.minutes, &c.limit, &novgorod, &order, &c.since, &c.due)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	c.left = map[engine.Side]int64{engine.Novgorod: novgorod, engine.Order: order}
	return &c, err
}

func (c *clock) limitMs() int64 { return int64(c.limit) * 60000 }

// restart begins the next countdown at now: role assignment, a move or none.
func (c *clock) restart(ctx context.Context, tx *sql.Tx, g *engine.Game, now int64) error {
	c.since = now
	switch side := g.ActiveSide(); {
	case g.Result().Reason != "":
		c.due = 0
	case side != "":
		c.due = now + min(c.left[side], c.limitMs()+moveGrace.Milliseconds())
	default:
		c.due = now + setupTime.Milliseconds()
	}
	_, err := tx.ExecContext(ctx, "UPDATE clocks SET novgorod_ms=?,order_ms=?,since=?,due=? WHERE battle=?",
		c.left[engine.Novgorod], c.left[engine.Order], c.since, c.due, c.battle)
	return err
}

// startSetup gives both agents time to assign roles once both hold a seat.
func (s *Server) startSetup(ctx context.Context, tx *sql.Tx, id string) error {
	c, err := loadClock(ctx, tx, id)
	if err != nil || c == nil || c.since > 0 {
		return err
	}
	var seated int
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM seats WHERE battle=?", id).Scan(&seated); err != nil || seated < 2 {
		return err
	}
	return c.restart(ctx, tx, new(engine.Game), s.now().UnixMilli())
}

// record appends the latest event of g to the journal.
func record(ctx context.Context, tx *sql.Tx, id string, g *engine.Game, requestID string, fingerprint []byte) (int, error) {
	event := g.LastEvent()
	payload, err := json.Marshal(event)
	if err != nil {
		return 0, err
	}
	if fingerprint == nil {
		fingerprint = digest(string(payload))
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO events(battle,seq,side,request_id,fingerprint,payload) VALUES(?,?,?,?,?,?)", id, event.Sequence, event.Side, requestID, fingerprint, payload)
	if err == nil {
		_, err = tx.ExecContext(ctx, "UPDATE battles SET head=? WHERE id=?", event.Sequence, id)
	}
	return event.Sequence, err
}

// KeepTime enforces the limits until the context ends.
func (s *Server) KeepTime(ctx context.Context) {
	for wait := 250 * time.Millisecond; ; {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = 250 * time.Millisecond
		if err := s.expireDue(ctx); err != nil && ctx.Err() == nil {
			log.Print("arena clock check failed")
			wait = 5 * time.Second
		}
	}
}

// expireDue goes on past a battle that fails, so that it cannot stop the others.
func (s *Server) expireDue(ctx context.Context) error {
	rows, err := s.db.QueryContext(ctx, "SELECT battle FROM clocks WHERE due>0 AND due<=? ORDER BY due", s.now().UnixMilli())
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	err = errors.Join(err, rows.Err(), rows.Close())
	for _, id := range ids {
		if e := s.expire(ctx, id); e != nil {
			err = errors.Join(err, e)
			continue
		}
		s.wake(id)
	}
	return err
}

// settle applies a countdown that has just ended, so that nobody is shown a move
// the server would refuse.
func (s *Server) settle(ctx context.Context, id string) error {
	var over bool
	err := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM clocks WHERE battle=? AND due>0 AND due<=?)", id, s.now().UnixMilli()).Scan(&over)
	if err != nil || !over {
		return err
	}
	if err = s.expire(ctx, id); err == nil {
		s.wake(id)
	}
	return err
}

// lastChance reports whether running out of the move limit now loses the battle.
func lastChance(g *engine.Game, side engine.Side) bool {
	total, row := g.Passes(side)
	return total+1 >= passTotal || row+1 >= passRow
}

func (s *Server) expire(ctx context.Context, id string) error {
	_, err := transaction(ctx, s.db, false, func(tx *sql.Tx) (bool, error) {
		now := s.now().UnixMilli()
		c, err := loadClock(ctx, tx, id)
		if err != nil || c == nil || c.due == 0 || c.due > now {
			return false, err // A move came first.
		}
		g, err := load(ctx, tx, id)
		if err != nil {
			return false, err
		}
		save := func() error {
			_, err := record(ctx, tx, id, g, "clock:"+strconv.Itoa(g.LastEvent().Sequence), nil)
			return err
		}
		if side := g.ActiveSide(); side != "" {
			c.left[side] = max(0, c.left[side]-(c.due-c.since))
			if c.left[side] == 0 || lastChance(g, side) {
				err = g.Expire(side)
			} else {
				err = g.Pass(side)
			}
			if err == nil {
				err = save()
			}
		} else {
			for _, side := range []engine.Side{engine.Novgorod, engine.Order} {
				if err == nil && !g.Ready(side) {
					if err = assignRandomRoles(g, side); err == nil {
						err = save()
					}
				}
			}
		}
		if err != nil {
			return false, err
		}
		return true, c.restart(ctx, tx, g, now)
	})
	return err
}

// Use the room's own deployment checks when an agent runs out of time.
func assignRandomRoles(g *engine.Game, side engine.Side) error {
	var roles []engine.Role
	for role, n := range g.Roster() {
		for range n {
			roles = append(roles, engine.Role(role))
		}
	}
	draw := func(n int) int {
		v, _ := rand.Int(rand.Reader, big.NewInt(int64(n)))
		return int(v.Int64())
	}
	slots := g.Formation(side)
	back := 0 // The first ten slots are the near row, which is the back one for Novgorod only.
	if side == engine.Order {
		back = len(slots) - engine.Size
	}
	out := make([]engine.Assignment, len(slots))
	for {
		for i := len(roles) - 1; i > 0; i-- {
			j := draw(i + 1)
			roles[i], roles[j] = roles[j], roles[i]
		}
		flag, to := slices.Index(roles, engine.Flag), back+draw(engine.Size)
		roles[flag], roles[to] = roles[to], roles[flag]
		for i, slot := range slots {
			out[i] = engine.Assignment{ID: slot.ID, Role: roles[i]}
		}
		if err := g.Assign(side, out); !errors.Is(err, engine.ErrFlagApproach) {
			return err
		}
	}
}

// timing tells a player how much time is left. Clients count down from it.
type timing struct {
	BattleMs    map[engine.Side]int64 `json:"battleMs"`
	MoveLimitMs int64                 `json:"moveLimitMs"`
	SetupMs     int64                 `json:"setupRemainingMs,omitempty"`
	MoveMs      int64                 `json:"moveRemainingMs,omitempty"`
	PassesLeft  int                   `json:"passesLeft"`
	// For the agent on its own move.
	ThinkMs int64  `json:"suggestedThinkMs,omitempty"`
	Notice  string `json:"notice,omitempty"`
}

func (s *Server) timing(ctx context.Context, tx *sql.Tx, id string, g *engine.Game, seat engine.Side, agent bool) (*timing, error) {
	c, err := loadClock(ctx, tx, id)
	if err != nil || c == nil {
		return nil, err
	}
	total, row := g.Passes(seat)
	out := &timing{BattleMs: c.left, MoveLimitMs: c.limitMs(), PassesLeft: max(0, passTotal-1-total)}
	if c.due == 0 {
		return out, nil
	}
	spent := max(0, s.now().UnixMilli()-c.since)
	active := g.ActiveSide()
	if active == "" {
		out.SetupMs = max(0, setupTime.Milliseconds()-spent)
		if agent && !g.Ready(seat) {
			out.Notice = "Assign your roles before setupRemainingMs runs out, or the server assigns them at random."
		}
		return out, nil
	}
	c.left[active] = max(0, c.left[active]-spent)
	out.MoveMs = min(c.left[active], max(0, out.MoveLimitMs-spent))
	if !agent || active != seat {
		return out, nil
	}
	out.ThinkMs = max(0, min(out.MoveMs-20000, c.left[seat]/thinkShare))
	switch {
	case row > 0:
		out.Notice = "Your last turn passed to the opponent because the move limit ran out. Another pass now loses the battle. Move promptly."
	case lastChance(g, seat):
		out.Notice = "You have no passes left. Running out of the move limit now loses the battle. Move promptly."
	case c.left[seat] <= out.MoveLimitMs-spent:
		out.Notice = "Your clock for the battle is almost empty and loses the battle at zero. Move at once."
	case out.MoveMs < 30000:
		out.Notice = "Under 30 seconds left. Play your best legal move now, or the turn passes to your opponent."
	default:
		out.Notice = "Your clock is running. Move before moveRemainingMs runs out."
	}
	return out, nil
}
