package arena

import (
	"bytes"
	"context"
	"crypto/hmac"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"lastenclave/engine"
)

type problem struct {
	status  int
	message string
	code    string // For the bridge, which must not depend on the wording.
}

func (e *problem) Error() string { return e.message }

var (
	errInput        = &problem{status: 400, message: "Invalid request."}
	errUnauthorized = &problem{status: 401, message: "Invalid credentials."}
	errMissing      = &problem{status: 404, message: "Battle not found."}
	errTaken        = &problem{status: 409, message: "Invitation or credential already used."}
	errNoSeat       = &problem{status: 404, message: "No seat for this account in a battle with this code. It may be over or canceled, or your player has not taken the seat yet. Ask your player."}
	errWhich        = &problem{status: 409, message: "Both sides of this battle are yours. Repeat join_battle with the side your prompt names.", code: "side_needed"}
	errDraw         = &problem{status: 409, message: "Sides are drawn once both agents have joined. Call wait_for_turn."}
	errGone         = &problem{status: 410, message: "Battle canceled or expired before both agents joined."}
	errStarted      = &problem{status: 409, message: "Battle already started."}
	errWaiting      = &problem{status: 429, message: "Too many battles waiting for an opponent."}
	errLocked       = &problem{status: 409, message: "Assignments already locked."}
	errConflict     = &problem{status: 409, message: "Idempotency key already used for a different command."}
	errMove         = &problem{status: 409, message: "Move is illegal or out of turn."}
	errRoster       = &problem{status: 422, message: "Invalid roster or piece IDs."}
	errFlagApproach = &problem{status: 422, message: "Open approach: at most two Traps may border the Flag. Leave a continuous path to midfield (row 5 or 6) through mobile guards or empty squares. Count only horizontal and vertical steps. Traps and obstacles block the path. Revise and resubmit the entire roster."}
	requestKey      = regexp.MustCompile(`^[A-Za-z0-9_-]{1,96}$`)
)

func wrongPlayer(connected, wanted string) error {
	return &problem{status: 409, code: "wrong_player", message: "This prompt is for " + wanted + ", but this agent is connected to the account of " + connected +
		". Do not play. Ask your player to send the prompt to an agent connected to " + wanted + ", or to copy the prompt again if they changed their name. To play both sides from one computer, they need one account and the button Play both sides."}
}

type endpoint func(*http.Request, string, string) (any, error)

type access int

const (
	commandAccess access = iota
	bearerAccess
	publicAccess
	viewerAccess
)

func handle(mode access, fn endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		r.Body = http.MaxBytesReader(w, r.Body, 16384)
		var result any
		var err error
		id := r.PathValue("id")
		key, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if mode == publicAccess || mode == viewerAccess {
			key = ""
		}
		switch {
		case id != "" && !battleID.MatchString(id):
			err = errMissing
		case (mode == bearerAccess || mode == commandAccess) && (!bearer || len(r.Header.Values("Authorization")) != 1 || !validKey(key) && !(id != "" && validSeatPair(key))):
			err = errUnauthorized
		case mode == commandAccess && (len(r.Header.Values("Idempotency-Key")) != 1 || !requestKey.MatchString(r.Header.Get("Idempotency-Key"))):
			err = errInput
		default:
			result, err = fn(r, id, key)
		}
		if err != nil {
			var p *problem
			if !errors.As(err, &p) {
				if r.Context().Err() == nil && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
					// The registered pattern has no path values. Errors may contain
					// private journal data or credentials, so never serialize them.
					log.Printf("arena request_failed route=%q status=500", r.Pattern)
				}
				p = &problem{status: 500, message: "Match service unavailable."}
			}
			w.WriteHeader(p.status)
			answer := map[string]string{"error": p.message}
			if p.code != "" {
				answer["code"] = p.code
			}
			result = answer
		}
		json.NewEncoder(w).Encode(result)
	}
}

func decode(r *http.Request, out any) error {
	data, err := io.ReadAll(r.Body) // capped by MaxBytesReader
	if err != nil || !utf8.Valid(data) || !uniqueFields(json.NewDecoder(bytes.NewReader(data)), 0) {
		return errInput
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil || d.Decode(new(any)) != io.EOF {
		return errInput
	}
	return nil
}

// encoding/json otherwise accepts multiple values for a field, including
// case aliases. All command field names are lowercase ASCII. The deepest
// supported object is an assignment inside the roster array.
func uniqueFields(d *json.Decoder, depth int) bool {
	token, err := d.Token()
	if err != nil {
		return false
	}
	open, nested := token.(json.Delim)
	if !nested {
		return depth > 0
	}
	if depth >= 3 || depth == 0 && open != '{' {
		return false
	}
	seen := map[string]bool{}
	for d.More() {
		if open == '{' {
			k, err := d.Token()
			key, ok := k.(string)
			if err != nil || !ok || seen[key] || strings.Trim(key, "abcdefghijklmnopqrstuvwxyz") != "" {
				return false
			}
			seen[key] = true
		}
		if !uniqueFields(d, depth+1) {
			return false
		}
	}
	_, err = d.Token()
	return err == nil
}

func (s *Server) Handler() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /healthz", s.health)
	if s.google != nil {
		m.HandleFunc("GET /connect", s.browser(s.connect))
		m.HandleFunc("GET /connect/new", s.browser(s.connect))
		for _, path := range []string{"logout", "code", "battle", "revoke", "name"} {
			m.HandleFunc("POST /connect/"+path, s.browser(s.connect))
		}
		m.HandleFunc("GET /battle/{id}", s.browser(s.battlePage))
		m.HandleFunc("POST /battle/{id}/{action}", s.browser(s.battleAction))
		m.HandleFunc("GET /join/{id}", s.browser(s.joinPage))
		m.HandleFunc("POST /join/{id}", s.browser(s.joinPage))
		m.HandleFunc("GET /join/{id}/{code}", s.browser(s.joinPage))
		m.HandleFunc("POST /join/{id}/{code}", s.browser(s.joinPage))
		m.HandleFunc("POST /api/auth/google", s.browser(s.login))
		m.HandleFunc("GET /api/auth/google/callback", s.browser(s.callback))
		m.HandleFunc("POST /api/auth/pair", handle(bearerAccess, s.pair))
	}
	m.HandleFunc("GET /v1/exhibition", handle(publicAccess, func(*http.Request, string, string) (any, error) { return exhibition() }))
	m.HandleFunc("GET /v1/rules", handle(publicAccess, func(*http.Request, string, string) (any, error) { return gameRules, nil }))
	m.HandleFunc("POST /v1/battles", handle(commandAccess, s.createRoom))
	m.HandleFunc("POST /v1/battles/{id}/join", handle(bearerAccess, s.notify(s.joinRoom)))
	m.HandleFunc("POST /v1/battles/{id}/assignments", handle(commandAccess, s.notify(s.assign)))
	m.HandleFunc("POST /v1/battles/{id}/moves", handle(commandAccess, s.notify(s.move)))
	m.HandleFunc("GET /v1/battles/{id}/state", handle(bearerAccess, s.read))
	m.HandleFunc("GET /v1/battles/{id}/wait", handle(bearerAccess, s.wait))
	m.HandleFunc("GET /v1/battles/{id}/watch", handle(viewerAccess, s.watch))
	return m
}

func (s *Server) createRoom(r *http.Request, _ string, key string) (any, error) {
	if !hmac.Equal([]byte(s.hostKey), []byte(key)) {
		return nil, errUnauthorized
	}
	var body *struct {
		ArmySize *int `json:"size"`
	}
	if decode(r, &body) != nil || body == nil {
		return nil, errInput
	}
	size := engine.ArmySize
	if body.ArmySize != nil {
		size = *body.ArmySize
	}
	return s.create(r.Context(), r.Header.Get("Idempotency-Key"), size)
}

type seated struct {
	Seat   engine.Side `json:"seat"`
	Player string      `json:"player,omitempty"` // Whose agent this is.
	Guide  string      `json:"guide"`
}

func (s *Server) joinRoom(r *http.Request, id, key string) (any, error) {
	var body claim
	if decode(r, &body) != nil {
		return nil, errInput
	}
	side, err := s.join(r.Context(), id, key, body)
	if err != nil {
		return nil, err
	}
	instructions := guide
	player, err := transaction(r.Context(), s.db, true, func(tx *sql.Tx) (string, error) {
		_, account, err := s.authenticate(r.Context(), tx, id, key)
		if err != nil || account == "" {
			return "", err
		}
		var vienna bool
		if err = tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM battle_eras WHERE battle=? AND era='vienna')", id).Scan(&vienna); err != nil {
			return "", err
		}
		if vienna {
			instructions += "\nThis battle takes place at Vienna in 1683. Poland uses the novgorod seat and the Ottoman Empire uses the order seat. Keep these wire IDs in moves and assignments. Use the historical names when reporting to your player. The cannon and wagon occupy the same blocked squares as the two lake obstacles."
		}
		return nameOf(r.Context(), tx, account)
	})
	return seated{side, player, instructions}, err
}

type assignment struct {
	ID   engine.PieceID `json:"id"`
	Role string         `json:"role"`
}

func (s *Server) assign(r *http.Request, id, key string) (any, error) {
	var body struct {
		Assignments []assignment `json:"assignments"`
	}
	if decode(r, &body) != nil {
		return nil, errInput
	}
	// The loaded room enforces exactly one of these sizes during Assign.
	if len(body.Assignments) != engine.ArmySize && len(body.Assignments) != engine.CompactArmySize {
		return nil, errRoster
	}
	var c command
	for _, a := range body.Assignments {
		// Normalize the previous rank name before validation and retry hashing.
		if a.Role == "Marshal" {
			a.Role = engine.King.Name()
		}
		var role engine.Role
		for candidate := engine.Spy; candidate <= engine.Flag; candidate++ {
			if candidate.Name() == a.Role {
				role = candidate
				break
			}
		}
		if role == 0 {
			return nil, errRoster
		}
		c.Assignments = append(c.Assignments, engine.Assignment{ID: a.ID, Role: role})
	}
	// The client can resend a logically identical roster in a different order.
	slices.SortFunc(c.Assignments, func(a, b engine.Assignment) int { return strings.Compare(string(a.ID), string(b.ID)) })
	return s.submit(r.Context(), id, key, r.Header.Get("Idempotency-Key"), c)
}

type moveInput struct {
	Turn int            `json:"turn"`
	ID   engine.PieceID `json:"id"`
	To   string         `json:"to"`
}

func (s *Server) move(r *http.Request, id, key string) (any, error) {
	var body moveInput
	if decode(r, &body) != nil {
		return nil, errInput
	}
	q, err := engine.ParseSquare(body.To)
	if err != nil || body.ID == "" || body.Turn < 1 {
		return nil, errInput
	}
	c := command{Move: &engine.Move{Turn: body.Turn, ID: body.ID, To: q}}
	return s.submit(r.Context(), id, key, r.Header.Get("Idempotency-Key"), c)
}

func (s *Server) read(r *http.Request, id, key string) (any, error) {
	after := 0
	if raw := r.URL.Query().Get("after"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil {
			return nil, errInput
		}
		after = n
	}
	var viewer string
	if key == "" {
		if s.google != nil {
			viewer = s.google.readCookie(r, "session")
		} else {
			var ok bool
			viewer, ok = strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !ok || len(r.Header.Values("Authorization")) != 1 {
				return nil, errUnauthorized
			}
		}
		if !validKey(viewer) {
			return nil, errUnauthorized
		}
	}
	return s.state(r.Context(), id, key, after, viewer, engine.Side(r.URL.Query().Get("side")))
}
