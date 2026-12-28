package arena

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"html/template"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"lastenclave/engine"
)

// A battle made in the browser has two players. The creator always plays and
// either picks an army or leaves it to a draw. An open battle is listed in the
// arena for anyone to take. A private one is listed nowhere and is taken by link.
// In an own battle the creator runs both agents.
// Battles made with the host key have no setup and keep one invitation per side.
const setups = `
CREATE TABLE IF NOT EXISTS setups (
 battle TEXT PRIMARY KEY REFERENCES battles(id),
 side TEXT NOT NULL CHECK(side IN ('novgorod','order','random')),
 visibility TEXT NOT NULL CHECK(visibility IN ('open','private','own')),
 expires INTEGER NOT NULL,
 guest TEXT
);
CREATE TABLE IF NOT EXISTS battle_eras (
 battle TEXT PRIMARY KEY REFERENCES setups(battle),
 era TEXT NOT NULL CHECK(era IN ('peipus','vienna'))
);
CREATE TABLE IF NOT EXISTS claims (
 battle TEXT NOT NULL REFERENCES setups(battle),
 player TEXT NOT NULL CHECK(player IN ('host','guest')),
 credential BLOB NOT NULL,
 PRIMARY KEY(battle,player), UNIQUE(battle,credential)
);
CREATE TABLE IF NOT EXISTS players (
 account TEXT PRIMARY KEY,
 name TEXT NOT NULL
);
-- One player per name, in any letter case.
CREATE TABLE IF NOT EXISTS names (
 key TEXT PRIMARY KEY,
 account TEXT NOT NULL UNIQUE
);
`

const (
	host   = "host"
	guest  = "guest"
	random = "random"

	open    = "open"
	private = "private"
	own     = "own"

	// How long a battle waits for both agents, first for an opponent and then
	// again from the moment one accepts.
	openWait     = 15 * time.Minute
	openAccepted = 10 * time.Minute
	privateWait  = 24 * time.Hour
	waitingLimit = 5
)

type setup struct {
	era         string
	version     int
	side        string // The creator's choice: an army or random.
	visibility  string
	host, guest string // Accounts. The guest is empty until someone accepts.
	expires     int64
	agents      int // Agents connected. With both, the battle no longer expires.
}

func (s setup) format() string {
	title := eraByID(s.era).Label + " · "
	if engine.IsCompactVersion(s.version) {
		return title + "20 vs 20"
	}
	return title + "40 vs 40"
}

func (s setup) waiting() bool { return s.agents < 2 }

func (s setup) over() bool { return s.waiting() && s.expires <= time.Now().Unix() }

func (s setup) plays(player string) string {
	if player == host {
		return s.host
	}
	return s.guest
}

// army is known before anyone joins unless it is drawn.
func (s setup) army(player string) engine.Side {
	switch {
	case s.side == random:
		return ""
	case player == host:
		return engine.Side(s.side)
	}
	return opponent(engine.Side(s.side))
}

func draw() engine.Side {
	var coin [1]byte
	rand.Read(coin[:])
	if coin[0]&1 == 1 {
		return engine.Order
	}
	return engine.Novgorod
}

func opponent(side engine.Side) engine.Side {
	if side == engine.Novgorod {
		return engine.Order
	}
	return engine.Novgorod
}

func (s *Server) sign(parts string) string {
	h := hmac.New(sha256.New, []byte(s.hostKey))
	fmt.Fprint(h, parts)
	return hex.EncodeToString(h.Sum(nil))
}

func (s *Server) playerInvitation(id, player string) string {
	return s.sign("player/" + id + "/" + player)
}

// linkCode completes the link of a private battle from before the short codes.
func (s *Server) linkCode(id string) string { return s.sign("link/" + id)[:32] }

type choice struct {
	Era              string
	Side, Visibility string
	Minutes, Limit   int // For the battle on each side's clock and for one move.
	ArmySize         int
}

func (c choice) valid() bool {
	e := eraByID(c.Era)
	return e != nil && (c.Side == random || e.seat(c.Side) != "") &&
		(c.ArmySize == engine.ArmySize || c.ArmySize == engine.CompactArmySize) &&
		slices.Contains([]string{open, private, own}, c.Visibility) &&
		slices.Contains(battleMinutes, c.Minutes) && slices.Contains(moveMinutes, c.Limit)
}

func (s *Server) createBattle(ctx context.Context, requestID, account string, c choice) (string, error) {
	if !c.valid() {
		return "", errInput
	}
	if c.Side != random {
		c.Side = string(eraByID(c.Era).seat(c.Side))
	}
	wait := privateWait
	if c.Visibility == open {
		wait = openWait
	}
	return transaction(ctx, s.db, false, func(tx *sql.Tx) (string, error) {
		id, err := insertBattle(ctx, tx, "google/"+account+"/"+requestID, c.ArmySize)
		if err != nil {
			return "", err
		}
		// A repeated request returns the same battle and keeps the first choice.
		if _, err = loadSetup(ctx, tx, id); !errors.Is(err, sql.ErrNoRows) {
			return id, err
		}
		var pending int
		err = tx.QueryRowContext(ctx, `SELECT count(*) FROM setups s JOIN battle_hosts h ON h.battle=s.battle
			WHERE h.account=? AND s.expires>unixepoch() AND (SELECT count(*) FROM claims c WHERE c.battle=s.battle)<2`, account).Scan(&pending)
		if err != nil {
			return "", err
		}
		if pending >= waitingLimit {
			return "", errWaiting
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO battle_hosts(battle,account) VALUES(?,?)", id, account); err != nil {
			return "", err
		}
		var second any
		if c.Visibility == own {
			second = account
			// Nobody waits for this draw, and the prompts need to name the sides.
			if c.Side == random {
				c.Side = string(draw())
			}
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO setups(battle,side,visibility,expires,guest) VALUES(?,?,?,?,?)",
			id, c.Side, c.Visibility, time.Now().Add(wait).Unix(), second)
		if err == nil {
			_, err = tx.ExecContext(ctx, "INSERT INTO battle_eras(battle,era) VALUES(?,?)", id, c.Era)
		}
		if err == nil {
			err = insertClock(ctx, tx, id, c.Minutes, c.Limit)
		}
		return id, err
	})
}

type querier interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func loadSetup(ctx context.Context, q querier, id string) (setup, error) {
	var p setup
	err := q.QueryRowContext(ctx, `SELECT coalesce(e.era,'peipus'), b.version, s.side, s.visibility, s.expires, h.account, coalesce(s.guest,''),
		(SELECT count(*) FROM claims c WHERE c.battle=s.battle)
		FROM setups s JOIN battles b ON b.id=s.battle JOIN battle_hosts h ON h.battle=s.battle
		LEFT JOIN battle_eras e ON e.battle=s.battle WHERE s.battle=?`, id).
		Scan(&p.era, &p.version, &p.side, &p.visibility, &p.expires, &p.host, &p.guest, &p.agents)
	return p, err
}

// accept gives the free place to the first account that asks. A private battle
// also needs its link.
func (s *Server) accept(ctx context.Context, id, account string, linked bool) error {
	_, err := transaction(ctx, s.db, false, func(tx *sql.Tx) (bool, error) {
		p, err := loadSetup(ctx, tx, id)
		switch {
		case errors.Is(err, sql.ErrNoRows) || err == nil && p.visibility != open && !linked:
			return false, errMissing
		case err != nil:
			return false, err
		case p.guest == account:
			return true, nil
		case p.host == account:
			return false, errInput
		case p.guest != "":
			return false, errTaken
		case p.over():
			return false, errGone
		}
		wait := privateWait
		if p.visibility == open {
			wait = openAccepted
		}
		_, err = tx.ExecContext(ctx, "UPDATE setups SET guest=?, expires=? WHERE battle=?", account, time.Now().Add(wait).Unix(), id)
		return true, err
	})
	if err == nil {
		s.wake(id)
	}
	return err
}

// playBoth turns a battle that nobody has joined into one against oneself. An
// agent already seated has a key without a side, so it must not have come yet.
func (s *Server) playBoth(ctx context.Context, id, account string) error {
	_, err := transaction(ctx, s.db, false, func(tx *sql.Tx) (bool, error) {
		p, err := loadSetup(ctx, tx, id)
		switch {
		case errors.Is(err, sql.ErrNoRows) || err == nil && account != p.host:
			return false, errMissing
		case err != nil:
			return false, err
		case p.over():
			return false, errGone
		case p.guest != "" || p.agents > 0:
			return false, errStarted
		}
		side := p.side
		if side == random {
			side = string(draw())
		}
		_, err = tx.ExecContext(ctx, "UPDATE setups SET side=?, visibility=?, guest=?, expires=? WHERE battle=?",
			side, own, account, time.Now().Add(privateWait).Unix(), id)
		return true, err
	})
	if err == nil {
		s.wake(id)
	}
	return err
}

// cancel lets either player call off a battle that still waits for an agent.
func (s *Server) cancel(ctx context.Context, id, account string) error {
	_, err := transaction(ctx, s.db, false, func(tx *sql.Tx) (bool, error) {
		p, err := loadSetup(ctx, tx, id)
		switch {
		case errors.Is(err, sql.ErrNoRows) || err == nil && account != p.host && account != p.guest:
			return false, errMissing
		case err != nil:
			return false, err
		case !p.waiting():
			return false, errStarted
		}
		_, err = tx.ExecContext(ctx, "UPDATE setups SET expires=0 WHERE battle=?", id)
		return true, err
	})
	if err == nil {
		s.wake(id)
	}
	return err
}

// gone reports a battle that was canceled or ran out of time before both agents came.
func gone(ctx context.Context, tx *sql.Tx, id string) error {
	p, err := loadSetup(ctx, tx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err == nil && p.over() {
		err = errGone
	}
	return err
}

// playerFor finds whose agent is calling. The account decides. Prompts from
// before the battle codes and Vienna self-play prompts carry an invitation.
func (s *Server) playerFor(ctx context.Context, tx *sql.Tx, p setup, id, account string, credential []byte, c claim) (string, error) {
	if c.Invitation != "" {
		for _, name := range []string{host, guest} {
			if hmac.Equal([]byte(c.Invitation), []byte(s.playerInvitation(id, name))) && p.plays(name) == account {
				return name, nil
			}
		}
		return "", errUnauthorized
	}
	switch {
	case p.host != account && p.guest != account:
		return "", errNoSeat
	case p.host != p.guest && p.host == account:
		return host, nil
	case p.host != p.guest:
		return guest, nil
	case c.Side != "" && string(c.Side) == p.faction(host):
		return host, nil
	case c.Side != "" && string(c.Side) == p.faction(guest):
		return guest, nil
	}
	var player string
	err := tx.QueryRowContext(ctx, "SELECT player FROM claims WHERE battle=? AND credential=?", id, credential).Scan(&player)
	if errors.Is(err, sql.ErrNoRows) {
		err = errWhich
	}
	return player, err
}

// joinPlayer connects an agent. A chosen army is seated at once. For a draw the
// first agent waits without a side, and the second one triggers it.
func (s *Server) joinPlayer(ctx context.Context, tx *sql.Tx, p setup, id, account string, credential []byte, c claim) (engine.Side, error) {
	if account == "" {
		return "", errUnauthorized
	}
	// One computer may hold a connection of another account, for example when two
	// people share it. Say so before this agent sees somebody else's army.
	if c.Player != "" {
		name, err := nameOf(ctx, tx, account)
		if err != nil {
			return "", err
		}
		if nameKey(name) != nameKey(c.Player) {
			return "", wrongPlayer(name, c.Player)
		}
	}
	player, err := s.playerFor(ctx, tx, p, id, account, credential, c)
	if err != nil {
		return "", err
	}
	if p.over() {
		return "", errGone
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO claims(battle,player,credential) VALUES(?,?,?) ON CONFLICT DO NOTHING", id, player, credential); err != nil {
		return "", err
	}
	claims := map[string][]byte{}
	for _, name := range []string{host, guest} {
		var saved []byte
		err := tx.QueryRowContext(ctx, "SELECT credential FROM claims WHERE battle=? AND player=?", id, name).Scan(&saved)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return "", err
		}
		if err == nil {
			claims[name] = saved
		}
	}
	if !hmac.Equal(claims[player], credential) {
		return "", errTaken
	}
	// A repeated join finds its seat here and must not draw again.
	var side engine.Side
	err = tx.QueryRowContext(ctx, "SELECT side FROM seats WHERE battle=? AND credential=?", id, credential).Scan(&side)
	if err == nil || !errors.Is(err, sql.ErrNoRows) {
		return side, err
	}
	seat := func(name string, side engine.Side) error {
		if _, err := tx.ExecContext(ctx, "INSERT INTO seats(battle,side,credential) VALUES(?,?,?)", id, side, claims[name]); err != nil {
			return err
		}
		return linkSeat(ctx, tx, id, side, p.plays(name))
	}
	if p.side != random {
		side = p.army(player)
		return side, seat(player, side)
	}
	if len(claims) < 2 {
		return "", nil
	}
	side = draw()
	if err := seat(player, side); err != nil {
		return "", err
	}
	other := host
	if player == host {
		other = guest
	}
	return side, seat(other, opponent(side))
}

// playerState is what both players may know about each other before the battle.
type playerState struct {
	Name      string      `json:"name,omitempty"`
	Here      bool        `json:"here"`
	Connected bool        `json:"connected"`
	Ready     bool        `json:"ready"`
	Side      engine.Side `json:"side,omitempty"`
}

type players struct {
	ArmySize int         `json:"armySize"`
	Era      string      `json:"era"`
	You      playerState `json:"you"`
	Opponent playerState `json:"opponent"`
}

func playersFor(ctx context.Context, tx *sql.Tx, id, account string, g *engine.Game) (*players, error) {
	p, err := loadSetup(ctx, tx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	describe := func(name string) (playerState, error) {
		out := playerState{Here: p.plays(name) != "", Side: p.army(name)}
		var err error
		if out.Name, err = nameOf(ctx, tx, p.plays(name)); err != nil {
			return out, err
		}
		var side engine.Side
		err = tx.QueryRowContext(ctx, `SELECT coalesce(s.side,'') FROM claims c
			LEFT JOIN seats s ON s.battle=c.battle AND s.credential=c.credential
			WHERE c.battle=? AND c.player=?`, id, name).Scan(&side)
		if errors.Is(err, sql.ErrNoRows) {
			return out, nil
		}
		out.Connected = err == nil
		if side != "" {
			out.Side = side
			out.Ready = g.Ready(side)
		}
		return out, err
	}
	out := players{Era: p.era, ArmySize: engine.ArmySize}
	if engine.IsCompactVersion(p.version) {
		out.ArmySize = engine.CompactArmySize
	}
	you, them := host, guest
	if account != p.host {
		you, them = guest, host
	}
	if out.You, err = describe(you); err != nil {
		return nil, err
	}
	out.Opponent, err = describe(them)
	return &out, err
}

// Paths a visitor may return to after signing in.
var nextPath = regexp.MustCompile(`^/(battle/` + battleName + `|join/` + battleName + `(/[0-9a-f]{32})?)$`)

func (s *Server) remember(w http.ResponseWriter, path string) {
	http.SetCookie(w, s.google.cookie("next", path, 10*time.Minute))
}

func (s *Server) render(w http.ResponseWriter, status int, p page) {
	if s.google != nil && s.google.origin == "https://game.fogofkings.com" {
		p.SiteURL = "https://fogofkings.com"
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(status)
	arenaPage.Execute(w, p)
}

// fail shows a short page for the ways a battle can be unavailable.
func (s *Server) fail(w http.ResponseWriter, signed bool, err error) {
	view, status := "", 0
	switch {
	case errors.Is(err, sql.ErrNoRows), errors.Is(err, errMissing):
		view, status = "missing", http.StatusNotFound
	case errors.Is(err, errGone):
		view, status = "gone", http.StatusGone
	case errors.Is(err, errTaken):
		view, status = "taken", http.StatusConflict
	default:
		http.Error(w, "Battle unavailable.", 503)
		return
	}
	s.render(w, status, page{SignedIn: signed, View: view})
}

// battlePage is the room both players return to. Each one gets the invitation
// for their own agent only. Others learn nothing, not even that it exists.
func (s *Server) battlePage(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	account, err := s.account(ctx, "session", s.google.readCookie(r, "session"))
	if errors.Is(err, errUnauthorized) {
		if nextPath.MatchString(r.URL.Path) {
			s.remember(w, r.URL.Path)
		}
		http.Redirect(w, r, "/connect", http.StatusSeeOther)
		return
	}
	var p setup
	if err == nil {
		p, err = loadSetup(ctx, s.db, id)
	}
	if err == nil && account != p.host && account != p.guest {
		err = errMissing
	}
	if err == nil && p.over() {
		err = errGone
	}
	if err != nil {
		s.fail(w, true, err)
		return
	}
	you := host
	if account != p.host {
		you = guest
	}
	out, err := s.signed(ctx, "battle", account)
	if err == nil {
		out.Rival, err = nameOf(ctx, s.db, p.plays(map[string]string{host: guest, guest: host}[you]))
	}
	if err != nil {
		s.fail(w, true, err)
		return
	}
	out.Era, out.Battle, out.Army, out.Visibility, out.Waiting = p.era, id, p.faction(you), p.visibility, p.waiting()
	out.Alone = you == host && p.guest == "" && p.agents == 0
	out.Accepted, out.Guest = p.guest != "", you == guest
	if out.Pace, err = pace(ctx, s.db, id); err != nil {
		s.fail(w, true, err)
		return
	}
	out.Pace = p.format() + " · " + out.Pace
	out.Prompts = []prompt{{Battle: id, Player: out.Name}}
	if p.visibility == private && p.guest == "" {
		out.Link = s.google.origin + "/join/" + id
		if len(id) == 32 {
			out.Link += "/" + s.linkCode(id)
		}
	}
	if len(id) == 32 {
		// Seats of a battle from before the codes are bound to their invitations.
		out.Prompts[0] = prompt{Battle: id, Invitation: s.playerInvitation(id, you)}
		if p.visibility == own {
			out.Prompts = append(out.Prompts, prompt{Battle: id, Invitation: s.playerInvitation(id, guest)})
		}
	} else if p.visibility == own {
		out.Prompts = []prompt{{Battle: id, Side: p.faction(host)}, {Battle: id, Side: p.faction(guest)}}
		// The published 0.3.1 bridge only accepts Peipus army names.
		// Invitations distinguish the two agents even on that version.
		if p.era == "vienna" {
			out.Prompts[0].Invitation = s.playerInvitation(id, host)
			out.Prompts[1].Invitation = s.playerInvitation(id, guest)
		}
	}
	s.render(w, http.StatusOK, out)
}

// battleAction takes an open battle from the arena or calls off one's own.
func (s *Server) battleAction(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	account, err := s.account(ctx, "session", s.google.readCookie(r, "session"))
	if err != nil {
		http.Error(w, "Sign in again.", 401)
		return
	}
	next := "/battle/" + id
	switch r.PathValue("action") {
	case "accept":
		var p page
		if p, err = s.signed(ctx, "", account); err == nil && !p.Paired {
			http.Redirect(w, r, "/connect", http.StatusSeeOther)
			return
		}
		if err == nil {
			err = s.accept(ctx, id, account, false)
		}
	case "both":
		err = s.playBoth(ctx, id, account)
	case "cancel":
		next = "/connect"
		err = s.cancel(ctx, id, account)
	default:
		err = errMissing
	}
	if errors.Is(err, errInput) || errors.Is(err, errStarted) {
		err, next = nil, "/battle/"+id // Your own battle, or one that has just begun.
	}
	if err != nil {
		s.fail(w, true, err)
		return
	}
	http.Redirect(w, r, next, http.StatusSeeOther)
}

// joinPage is where a private link leads. Taking the place needs a click, so
// that link previews never use it up.
func (s *Server) joinPage(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	path := r.URL.Path
	if len(id) == 6 {
		id = strings.ToUpper(id) // Someone may type it by hand.
		if r.PathValue("code") == "" {
			path = "/join/" + id
		}
	}
	account, err := s.account(ctx, "session", s.google.readCookie(r, "session"))
	signed := err == nil
	if err != nil && !errors.Is(err, errUnauthorized) {
		s.fail(w, false, err)
		return
	}
	who := []string{"address/" + visitor(r)}
	if signed {
		who = append(who, "account/"+account)
	} else if s.guesses.crowded(s.now()) {
		if nextPath.MatchString(path) {
			s.remember(w, path)
		}
		http.Redirect(w, r, "/connect", http.StatusSeeOther)
		return
	}
	refund, ok := s.guesses.take(s.now(), who...)
	if !ok {
		http.Error(w, "Too many wrong battle codes. Try again in ten minutes.", http.StatusTooManyRequests)
		return
	}
	var p setup
	err = errMissing
	// A short code is the whole link. Before it, a link had a second part.
	if len(id) == 6 && r.PathValue("code") == "" || hmac.Equal([]byte(r.PathValue("code")), []byte(s.linkCode(id))) {
		p, err = loadSetup(ctx, s.db, id)
	}
	if err == nil && p.visibility != private {
		err = errMissing
	}
	if !errors.Is(err, errMissing) && !errors.Is(err, sql.ErrNoRows) {
		refund()
	}
	if err != nil {
		s.fail(w, signed, err)
		return
	}
	if signed && (account == p.host || account == p.guest) {
		http.Redirect(w, r, "/battle/"+id, http.StatusSeeOther)
		return
	}
	switch {
	case p.guest != "":
		err = errTaken
	case p.over():
		err = errGone
	case r.Method == http.MethodPost && !signed:
		http.Error(w, "Sign in again.", 401)
		return
	case r.Method == http.MethodPost:
		if err = s.accept(ctx, id, account, true); err == nil {
			http.Redirect(w, r, "/battle/"+id, http.StatusSeeOther)
			return
		}
	}
	if err != nil {
		s.fail(w, signed, err)
		return
	}
	if !signed {
		s.remember(w, path)
	}
	out := page{}
	if signed {
		out, err = s.signed(ctx, "", account)
	}
	if err == nil {
		out.Rival, err = nameOf(ctx, s.db, p.host)
	}
	if err == nil {
		out.Pace, err = pace(ctx, s.db, id)
	}
	if err != nil {
		s.fail(w, signed, err)
		return
	}
	out.Pace = p.format() + " · " + out.Pace
	out.Era, out.View, out.Battle, out.Army, out.Path = p.era, "invite", id, p.faction(guest), path
	s.render(w, http.StatusOK, out)
}

// portrait is one commander on a card, turned to face the other.
type portrait struct {
	Art, Name, Army string
	Flip, Free      bool
}

// duel is one card in the arena. The reader is always on the left. Private
// battles appear to their two players alone.
type duel struct {
	ID, Mood, State, Note, Go string // Mood: live, win, loss, draw, wait or open.
	Army                      string
	Seat                      engine.Side
	You, Them                 portrait
}

func (s setup) newDuel(id string, side engine.Side, mood, rival string) duel {
	drawn := side != ""
	pair := eraByID(s.era).Armies
	left, right := pair[0], pair[1]
	if side == engine.Order {
		left, right = right, left
	}
	label := func(a banner) string {
		if drawn {
			return a.Name
		}
		return "Side not drawn yet"
	}
	if rival == "" {
		rival = "Opponent"
	}
	d := duel{ID: id, Mood: mood, Seat: side}
	if drawn {
		d.Army = left.Side
	}
	d.You = portrait{left.Art, "You", label(left), left.Looks != "right", !drawn || mood == "open"}
	d.Them = portrait{right.Art, rival, label(right), right.Looks != "left", !drawn || mood == "wait"}
	return d
}

func (s *Server) arena(ctx context.Context, account string) (mine, free []duel, err error) {
	// One read transaction keeps every card consistent with its journal.
	_, err = transaction(ctx, s.db, true, func(tx *sql.Tx) (bool, error) {
		ids := func(query string, args ...any) ([]string, error) {
			rows, err := tx.QueryContext(ctx, query, args...)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			var out []string
			for rows.Next() {
				var id string
				if err := rows.Scan(&id); err != nil {
					return nil, err
				}
				out = append(out, id)
			}
			return out, rows.Err()
		}
		found, err := ids(`SELECT s.battle FROM setups s JOIN battle_hosts h ON h.battle=s.battle
			WHERE (h.account=? OR s.guest=?) AND (s.expires>unixepoch() OR (SELECT count(*) FROM claims c WHERE c.battle=s.battle)=2)
			ORDER BY s.rowid DESC LIMIT 9`, account, account)
		if err != nil {
			return false, err
		}
		for _, id := range found {
			d, err := myDuel(ctx, tx, id, account)
			if err != nil {
				return false, err
			}
			mine = append(mine, d)
		}
		found, err = ids(`SELECT s.battle FROM setups s JOIN battle_hosts h ON h.battle=s.battle
			WHERE s.visibility='open' AND s.guest IS NULL AND s.expires>unixepoch() AND h.account<>? ORDER BY s.rowid LIMIT 24`, account)
		if err != nil {
			return false, err
		}
		for _, id := range found {
			p, err := loadSetup(ctx, tx, id)
			if err != nil {
				return false, err
			}
			rival, err := nameOf(ctx, tx, p.host)
			if err != nil {
				return false, err
			}
			d := p.newDuel(id, p.army(guest), "open", rival)
			d.State = "Open seat"
			t, err := loadClock(ctx, tx, id)
			if err != nil {
				return false, err
			}
			d.Note = fmt.Sprintf("Waits %d more min", (p.expires-time.Now().Unix())/60+1)
			if t != nil {
				d.Note = fmt.Sprintf("%d min each, %d min a move", t.minutes, t.limit)
			}
			d.Note = p.format() + " · " + d.Note
			free = append(free, d)
		}
		return true, nil
	})
	return
}

func myDuel(ctx context.Context, tx *sql.Tx, id, account string) (duel, error) {
	p, err := loadSetup(ctx, tx, id)
	if err != nil {
		return duel{}, err
	}
	you, them := host, guest
	if account != p.host {
		you, them = guest, host
	}
	rival, err := nameOf(ctx, tx, p.plays(them))
	if err != nil {
		return duel{}, err
	}
	if p.visibility == own {
		rival = "Your other agent"
	}
	if p.waiting() {
		mood, state, note := "live", "Getting ready", "Agents are connecting"
		if p.guest == "" {
			mood, state, note = "wait", "Waiting", "Open in the arena"
			rival = "Anyone"
			if p.visibility == private {
				note, rival = "Private, by link", "Your friend"
			}
		}
		d := p.newDuel(id, p.army(you), mood, rival)
		d.State, d.Note, d.Go = state, note, "Open"
		d.Note = p.format() + " · " + d.Note
		return d, nil
	}
	var side engine.Side
	err = tx.QueryRowContext(ctx, "SELECT s.side FROM claims c JOIN seats s ON s.battle=c.battle AND s.credential=c.credential WHERE c.battle=? AND c.player=?", id, you).Scan(&side)
	if err != nil {
		return duel{}, err
	}
	g, err := load(ctx, tx, id)
	if err != nil {
		return duel{}, err
	}
	d := p.newDuel(id, side, "live", rival)
	d.State, d.Note, d.Go = "Getting ready", "Agents are assigning roles", "Open"
	result := g.Result()
	switch {
	case result.Reason != "":
		d.Mood, d.State, d.Go = "loss", "Defeat", "Watch replay"
		if result.Winner == side {
			d.Mood, d.State = "win", "Victory"
		} else if result.Winner == "" {
			d.Mood, d.State = "draw", "Draw"
		}
		d.Note = fmt.Sprintf("Ended on turn %d", g.Played())
		if result.Reason == engine.TimeOut {
			d.Note = fmt.Sprintf("Out of time on turn %d", g.Played())
		}
	case g.ActiveSide() != "":
		d.State, d.Note, d.Go = fmt.Sprintf("Turn %d", g.Played()+1), "Both agents are playing", "Watch"
	}
	d.Note = p.format() + " · " + d.Note
	return d, nil
}

// pace words the time limits of a battle, or nothing for one without a clock.
func pace(ctx context.Context, q querier, id string) (string, error) {
	c, err := loadClock(ctx, q, id)
	if err != nil || c == nil {
		return "", err
	}
	unit := "minutes"
	if c.limit == 1 {
		unit = "minute"
	}
	return fmt.Sprintf("Each side has %d minutes for the battle and %d %s per move.", c.minutes, c.limit, unit), nil
}

// prompt is one line. It names the player, so that an agent connected to another
// account notices, or the side when one account runs both.
type prompt struct {
	Battle     string
	Player     string
	Side       string
	Invitation string
}

// banner is an army as the site shows it. A new one needs an entry here and its art in site/art.
type banner struct {
	Side           string
	Name, The, Art string
	Looks          string // Where the portrait faces.
	Table          string // The board with this army on the left.
}

var armies = []banner{
	{"novgorod", "Novgorod", "Novgorod", "pnov", "right", "nov"},
	{"order", "Crusader Order", "the Crusader Order", "pord", "left", "ord"},
}

type era struct {
	ID, Label string
	Armies    []banner
}

var eras = []era{
	{"peipus", "Lake Peipus · 1242", armies},
	{"vienna", "Vienna · 1683", []banner{
		{"poland", "Poland", "Poland", "ppol", "right", "vienna"},
		{"ottomans", "Ottoman Empire", "the Ottoman Empire", "pott", "left", "vienna"},
	}},
}

func eraByID(id string) *era {
	for i := range eras {
		if eras[i].ID == id {
			return &eras[i]
		}
	}
	return nil
}

// The journal uses the original two seat IDs for every era. Never accept
// a faction from a different pair, even when it occupies the same seat.
func (e era) seat(faction string) engine.Side {
	switch faction {
	case e.Armies[0].Side:
		return engine.Novgorod
	case e.Armies[1].Side:
		return engine.Order
	}
	return ""
}

func (s setup) faction(player string) string {
	switch s.army(player) {
	case engine.Novgorod:
		return eraByID(s.era).Armies[0].Side
	case engine.Order:
		return eraByID(s.era).Armies[1].Side
	}
	return ""
}

func armyName(side string) string {
	for _, e := range eras {
		for _, a := range e.Armies {
			if a.Side == side {
				return a.The
			}
		}
	}
	return ""
}

var wordEnd = regexp.MustCompile(`(\p{Ll})(\p{Lu})`)

// words lets a generated name, which is two words in one, break between them.
func words(name string) template.HTML {
	return template.HTML(wordEnd.ReplaceAllString(template.HTMLEscapeString(name), "$1<wbr>$2"))
}

func initial(name string) string {
	for _, r := range name {
		return strings.ToUpper(string(r))
	}
	return "?"
}

func nameOf(ctx context.Context, q querier, account string) (string, error) {
	var name string
	err := q.QueryRowContext(ctx, "SELECT name FROM players WHERE account=?", account).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return name, err
}

// next reads and clears the page a visitor came for before signing in.
func (s *Server) next(w http.ResponseWriter, r *http.Request) string {
	path := s.google.readCookie(r, "next")
	if path == "" {
		return "/connect"
	}
	http.SetCookie(w, s.google.cookie("next", "", -time.Second))
	if !nextPath.MatchString(path) || strings.Contains(path, "..") {
		return "/connect"
	}
	return path
}
