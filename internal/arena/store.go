// Package arena runs the standalone Fog of Kings match service.
package arena

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"lastenclave/engine"
	_ "modernc.org/sqlite"
)

const schema = `
CREATE TABLE IF NOT EXISTS battles (
 id TEXT PRIMARY KEY,
 creation BLOB NOT NULL UNIQUE,
 version INTEGER NOT NULL,
 head INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS battle_hosts (
 battle TEXT PRIMARY KEY REFERENCES battles(id),
 account TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS seats (
 battle TEXT NOT NULL REFERENCES battles(id),
 side TEXT NOT NULL CHECK(side IN ('novgorod','order')),
 credential BLOB NOT NULL,
 PRIMARY KEY(battle,side), UNIQUE(battle,credential)
);
CREATE TABLE IF NOT EXISTS agent_labels (
 battle TEXT NOT NULL REFERENCES battles(id),
 credential BLOB NOT NULL,
 client TEXT NOT NULL,
 model TEXT NOT NULL,
 PRIMARY KEY(battle,credential)
);
CREATE TABLE IF NOT EXISTS seat_accounts (
 battle TEXT NOT NULL,
 side TEXT NOT NULL,
 account TEXT NOT NULL,
 PRIMARY KEY(battle,side),
 FOREIGN KEY(battle,side) REFERENCES seats(battle,side)
);
CREATE TABLE IF NOT EXISTS events (
 battle TEXT NOT NULL,
 seq INTEGER NOT NULL,
 side TEXT NOT NULL,
 request_id TEXT NOT NULL,
 fingerprint BLOB NOT NULL,
 payload BLOB NOT NULL,
 PRIMARY KEY(battle,seq),
 UNIQUE(battle,side,request_id),
 FOREIGN KEY(battle,side) REFERENCES seats(battle,side)
);
CREATE TRIGGER IF NOT EXISTS immutable_updates BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT,'events are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_deletes BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT,'events are immutable'); END;
`

type Server struct {
	db       *sql.DB
	hostKey  string
	google   *googleLogin
	turns    turnSignals
	draining chan struct{}
	now      func() time.Time
	guesses  guesses
}

// Open uses one SQLite file outside the static web root. An immediate writer
// transaction takes the lock before loading the turn or looking up retries.
func Open(path, hostKey string) (*Server, error) {
	if !validKey(hostKey) {
		return nil, errors.New("host key must be 32 random bytes encoded as lowercase hex")
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	file, err := os.OpenFile(abs, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = file.Close(); err != nil {
		return nil, err
	}
	u := url.URL{Scheme: "file", Path: abs}
	db, err := sql.Open("sqlite", u.String()+"?_txlock=immediate&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=synchronous(FULL)&_pragma=temp_store(2)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	if _, err = db.Exec("PRAGMA journal_mode=WAL;" + schema + setups + clocks); err != nil {
		db.Close()
		return nil, err
	}
	s := &Server{db: db, hostKey: hostKey, draining: make(chan struct{}), now: time.Now}
	// Nobody pays for a restart. The running countdown starts over.
	now := s.now().UnixMilli()
	_, err = db.Exec("UPDATE clocks SET due=?+due-since, since=? WHERE due>0", now, now)
	if err == nil {
		err = s.indexNames(context.Background())
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Server) Close() error { return s.db.Close() }

func transaction[T any](ctx context.Context, db *sql.DB, readOnly bool, fn func(*sql.Tx) (T, error)) (T, error) {
	var zero T
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: readOnly})
	if err != nil {
		return zero, err
	}
	defer tx.Rollback()
	value, err := fn(tx)
	if err != nil {
		return zero, err
	}
	if err = tx.Commit(); err != nil {
		return zero, err
	}
	return value, nil
}

func digest(value string) []byte {
	h := sha256.Sum256([]byte(value))
	return h[:]
}

func validKey(key string) bool {
	if len(key) != 64 {
		return false
	}
	raw, err := hex.DecodeString(key)
	return err == nil && hex.EncodeToString(raw) == key
}

type room struct {
	ID          string                 `json:"id"`
	Invitations map[engine.Side]string `json:"invitations"`
}

// Recreate the same invitations on a host retry without storing them in plaintext.
func (s *Server) invitation(id string, side engine.Side) string {
	return s.sign("invitation/" + id + "/" + string(side))
}

func insertBattle(ctx context.Context, tx *sql.Tx, requestID string, size int) (string, error) {
	version := engine.RulesVersion
	if size == engine.CompactArmySize {
		version = engine.CompactVersion
	} else if size != engine.ArmySize {
		return "", errInput
	}
	creation := digest(requestID)
	var id string
	err := tx.QueryRowContext(ctx, "SELECT id FROM battles WHERE creation=?", creation).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		for taken := true; taken; {
			id = newCode()
			if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM battles WHERE id=?)", id).Scan(&taken); err != nil {
				return "", err
			}
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO battles(id,creation,version) VALUES(?,?,?)", id, creation, version)
	}
	return id, err
}

// create serves the host key alone and returns one invitation per side.
func (s *Server) create(ctx context.Context, requestID string, size int) (room, error) {
	return transaction(ctx, s.db, false, func(tx *sql.Tx) (room, error) {
		id, err := insertBattle(ctx, tx, requestID, size)
		return room{id, map[engine.Side]string{
			engine.Novgorod: s.invitation(id, engine.Novgorod),
			engine.Order:    s.invitation(id, engine.Order),
		}}, err
	})
}

type claim struct {
	Client     string      `json:"client,omitempty"`
	Model      string      `json:"model,omitempty"`
	Side       engine.Side `json:"side,omitempty"`
	Invitation string      `json:"invitation,omitempty"`
	Player     string      `json:"player,omitempty"` // The name in the prompt.
}

func (s *Server) join(ctx context.Context, id, key string, c claim) (engine.Side, error) {
	_, secret, paired := strings.Cut(key, ".")
	if !paired {
		secret = key
	}
	public := []string{s.hostKey, s.invitation(id, engine.Novgorod), s.invitation(id, engine.Order), s.playerInvitation(id, host), s.playerInvitation(id, guest)}
	if slices.Contains(public, secret) {
		return "", errUnauthorized
	}
	return transaction(ctx, s.db, false, func(tx *sql.Tx) (engine.Side, error) {
		credential, account, err := s.seatCredential(ctx, tx, key)
		if err != nil {
			return "", err
		}
		p, err := loadSetup(ctx, tx, id)
		if err == nil {
			side, err := s.joinPlayer(ctx, tx, p, id, account, credential, c)
			if err == nil {
				err = s.startSetup(ctx, tx, id)
			}
			if err == nil {
				err = recordAgent(ctx, tx, id, credential, c)
			}
			return side, err
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return "", err
		}
		if c.Invitation == "" {
			return "", errNoSeat
		}
		if c.Side != engine.Novgorod && c.Side != engine.Order ||
			!hmac.Equal([]byte(c.Invitation), []byte(s.invitation(id, c.Side))) {
			return "", errUnauthorized
		}
		res, err := tx.ExecContext(ctx, "INSERT INTO seats(battle,side,credential) VALUES(?,?,?) ON CONFLICT DO NOTHING", id, c.Side, credential)
		if err != nil {
			return "", err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return "", err
		}
		if n != 1 {
			// The client saved its key before joining. Only that same client
			// may recover a lost response, without claiming a second seat.
			owner, _, err := s.authenticate(ctx, tx, id, key)
			if errors.Is(err, errUnauthorized) || err == nil && owner != c.Side {
				return "", errTaken
			}
			if err != nil {
				return "", err
			}
		}
		if err = linkSeat(ctx, tx, id, c.Side, account); err != nil {
			return "", err
		}
		return c.Side, recordAgent(ctx, tx, id, credential, c)
	})
}

// linkSeat lets the browser session of an account watch from the side it plays.
// Joins and commands both call it, so a battle that was already running when this
// table appeared gets its links with each side's next command.
func linkSeat(ctx context.Context, tx *sql.Tx, id string, side engine.Side, account string) error {
	if account == "" {
		return nil
	}
	_, err := tx.ExecContext(ctx, "INSERT INTO seat_accounts(battle,side,account) VALUES(?,?,?) ON CONFLICT DO NOTHING", id, side, account)
	return err
}

func (s *Server) authenticate(ctx context.Context, tx *sql.Tx, id, key string) (engine.Side, string, error) {
	var side engine.Side
	credential, account, err := s.seatCredential(ctx, tx, key)
	if err != nil {
		return "", "", err
	}
	err = tx.QueryRowContext(ctx, "SELECT side FROM seats WHERE battle=? AND credential=?", id, credential).Scan(&side)
	if errors.Is(err, sql.ErrNoRows) {
		// An agent waiting for the draw is known but has no side yet.
		var waiting bool
		err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM claims WHERE battle=? AND credential=?)", id, credential).Scan(&waiting)
		if err == nil && !waiting {
			err = errUnauthorized
		}
		return "", account, err
	}
	return side, account, err
}

func load(ctx context.Context, tx *sql.Tx, id string) (*engine.Game, error) {
	var head, version int
	err := tx.QueryRowContext(ctx, "SELECT head,version FROM battles WHERE id=?", id).Scan(&head, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errMissing
	}
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT seq,side,payload FROM events WHERE battle=? ORDER BY seq", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var events []engine.Event
	for rows.Next() {
		var seq int
		var side engine.Side
		var payload []byte
		var event engine.Event
		if err := rows.Scan(&seq, &side, &payload); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(payload, &event); err != nil {
			return nil, fmt.Errorf("invalid journal payload at event %d", seq)
		}
		if event.Sequence != seq || event.Side != side {
			return nil, errors.New("journal metadata mismatch")
		}
		events = append(events, event)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(events) != head {
		return nil, errors.New("incomplete journal")
	}
	return engine.RestoreVersion(version, events)
}

type command struct {
	Assignments []engine.Assignment `json:"assignments,omitempty"`
	Move        *engine.Move        `json:"move,omitempty"`
}

// A receipt names one committed event. A retry after later turns returns the
// same receipt, never the current board or the private event payload.
type receipt struct {
	Sequence int `json:"sequence"`
}

func (s *Server) submit(ctx context.Context, id, key, requestID string, c command) (receipt, error) {
	data, err := json.Marshal(c)
	if err != nil {
		return receipt{}, err
	}
	fingerprint := sha256.Sum256(data)
	return transaction(ctx, s.db, false, func(tx *sql.Tx) (receipt, error) {
		side, account, err := s.authenticate(ctx, tx, id, key)
		if err != nil {
			return receipt{}, err
		}
		if err = gone(ctx, tx, id); err != nil {
			return receipt{}, err
		}
		if side == "" {
			return receipt{}, errDraw
		}
		if err = linkSeat(ctx, tx, id, side, account); err != nil {
			return receipt{}, err
		}
		var r receipt
		var previous []byte
		err = tx.QueryRowContext(ctx, "SELECT seq,fingerprint FROM events WHERE battle=? AND side=? AND request_id=?", id, side, requestID).Scan(&r.Sequence, &previous)
		if err == nil {
			if !hmac.Equal(previous, fingerprint[:]) {
				return receipt{}, errConflict
			}
			return r, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return receipt{}, err
		}
		g, err := load(ctx, tx, id)
		if err != nil {
			return receipt{}, err
		}
		now := s.now().UnixMilli()
		t, err := loadClock(ctx, tx, id)
		if err != nil {
			return receipt{}, err
		}
		if t != nil && t.due > 0 && now >= t.due {
			return receipt{}, errLate
		}
		if c.Move != nil {
			if _, err = g.Apply(side, *c.Move); err != nil {
				return receipt{}, errMove
			}
		} else {
			if g.Ready(side) {
				return receipt{}, errLocked
			}
			if err = g.Assign(side, c.Assignments); err != nil {
				if errors.Is(err, engine.ErrFlagApproach) {
					return receipt{}, errFlagApproach
				}
				return receipt{}, errRoster
			}
		}
		seq, err := record(ctx, tx, id, g, requestID, fingerprint[:])
		if err == nil && t != nil && (c.Move != nil || g.ActiveSide() != "") {
			if c.Move != nil {
				t.left[side] -= now - t.since
			}
			err = t.restart(ctx, tx, g, now)
		}
		return receipt{seq}, err
	})
}

// Insignia holds the watching side's own deployment, including casualties.
// Enemy holds the other one and is filled in only once the battle is over.
type snapshot struct {
	Agents   map[engine.Side]agentLabel `json:"agents,omitempty"`
	Insignia map[engine.PieceID]string  `json:"insignia,omitempty"`
	Enemy    map[engine.PieceID]string  `json:"enemy,omitempty"`
	Phase    string                     `json:"phase"`
	Seat     engine.Side                `json:"seat,omitempty"`
	Joined   map[engine.Side]bool       `json:"joined"`
	View     engine.View                `json:"view"`
	History  []engine.VisibleTurn       `json:"history"`
	Clock    *timing                    `json:"clock,omitempty"`
	// Browser only. Ready counts setup steps and Players names who made them.
	Ready   int      `json:"ready,omitempty"`
	Players *players `json:"players,omitempty"`
}

// watchSeat maps a browser session to its account and the side that account
// plays. An account holding both seats watches one at a time, chosen by want.
// A player without a seat gets an empty side, which state answers with setup
// progress alone.
func (s *Server) watchSeat(ctx context.Context, tx *sql.Tx, id, viewer string, want engine.Side) (side engine.Side, account string, err error) {
	if s.google == nil {
		if !hmac.Equal([]byte(viewer), []byte(s.hostKey)) {
			err = errUnauthorized
		}
		return
	}
	err = tx.QueryRowContext(ctx, "SELECT account FROM grants WHERE kind='session' AND token=? AND expires>unixepoch()", digest(viewer)).Scan(&account)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", errUnauthorized
	}
	if err != nil {
		return
	}
	if want == "" {
		// The creator of a battle against oneself chose an army. Show that one.
		err = tx.QueryRowContext(ctx, "SELECT s.side FROM claims c JOIN seats s ON s.battle=c.battle AND s.credential=c.credential WHERE c.battle=? AND c.player='host'", id).Scan(&want)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return
		}
	}
	err = tx.QueryRowContext(ctx, "SELECT side FROM seat_accounts WHERE battle=? AND account=? ORDER BY side=? DESC, side LIMIT 1", id, account, want).Scan(&side)
	if !errors.Is(err, sql.ErrNoRows) {
		return
	}
	var known bool
	err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM battle_hosts WHERE battle=? AND account=?)
		OR EXISTS(SELECT 1 FROM setups WHERE battle=? AND guest=?)`, id, account, id, account).Scan(&known)
	if err == nil && !known {
		err = errUnauthorized
	}
	return
}

// state answers a commander's key or, when key is empty, a browser session.
func (s *Server) state(ctx context.Context, id, key string, after int, viewer string, want engine.Side) (snapshot, error) {
	if err := s.settle(ctx, id); err != nil {
		return snapshot{}, err
	}
	return transaction(ctx, s.db, true, func(tx *sql.Tx) (snapshot, error) {
		var out snapshot
		var err error
		var account string
		if key != "" {
			out.Seat, _, err = s.authenticate(ctx, tx, id, key)
		} else {
			out.Seat, account, err = s.watchSeat(ctx, tx, id, viewer, want)
		}
		if err != nil {
			return out, err
		}
		if err = gone(ctx, tx, id); err != nil {
			return out, err
		}
		g, err := load(ctx, tx, id)
		if err != nil {
			return out, err
		}
		out.Joined = make(map[engine.Side]bool)
		for _, side := range []engine.Side{engine.Novgorod, engine.Order} {
			var joined bool
			err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM seats WHERE battle=? AND side=?)", id, side).Scan(&joined)
			if err != nil {
				return out, err
			}
			out.Joined[side] = joined
		}
		// Answering a cursor would tell a creator without a seat how far play has gone.
		if after < 0 || out.Seat != "" && after > g.Played() {
			return out, errInput
		}
		if out.Seat == "" {
			// Only the two opponents follow the battle. Turns, the active side and
			// the winner stay out along with the board.
			out.View = engine.View{NovgorodReady: g.Ready(engine.Novgorod), OrderReady: g.Ready(engine.Order), Pieces: []engine.VisiblePiece{}}
			out.History = []engine.VisibleTurn{}
		} else {
			out.View, err = g.SeatView(out.Seat)
			if err != nil {
				return out, err
			}
			if out.Clock, err = s.timing(ctx, tx, id, g, out.Seat, key != ""); err != nil {
				return out, err
			}
			out.History, err = g.SeatHistory(out.Seat, after)
			if key == "" {
				out.View.Legal = nil
				out.Insignia = deployed(g, out.Seat)
				if g.Result().Reason != "" {
					out.Enemy = deployed(g, out.Seat.Other())
				}
				if err == nil {
					out.Agents, err = readAgents(ctx, tx, id)
				}
			}
		}
		switch {
		case g.Result().Reason != "":
			out.Phase = "finished"
		case g.ActiveSide() != "":
			out.Phase = "playing"
		case out.Joined[engine.Novgorod] || out.Joined[engine.Order]:
			out.Phase = "assigning"
		default:
			out.Phase = "waiting"
		}
		if err != nil || key != "" {
			return out, err
		}
		steps := []bool{out.Joined[engine.Novgorod], out.Joined[engine.Order], out.View.NovgorodReady, out.View.OrderReady}
		if out.Players, err = playersFor(ctx, tx, id, account, g); out.Players != nil {
			steps = append(steps, out.Players.Opponent.Here, out.Players.You.Connected, out.Players.Opponent.Connected)
		}
		for _, done := range steps {
			if done {
				out.Ready++
			}
		}
		return out, err
	})
}
