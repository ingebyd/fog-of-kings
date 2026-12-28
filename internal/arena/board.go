package arena

import (
	"io/fs"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"lastenclave/engine"
)

// Only these names in the site folder are served.
var siteAsset = regexp.MustCompile(`^(rules|[a-z]+\.(css|js|svg|txt|xml|md)|art/music\.js|art/[a-z-]+\.(webp|jpg|mp3)|fonts/[a-z0-9-]+\.woff2)$`)

// WithSite adds the landing page and its files in front of the board and the API.
func (s *Server) WithSite(board, site fs.FS) http.Handler {
	next := s.WithBoard(board)
	files := http.FileServerFS(site)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if r.Method != http.MethodGet && r.Method != http.MethodHead || name != "" && !siteAsset.MatchString(name) {
			next.ServeHTTP(w, r)
			return
		}
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("Cache-Control", "no-cache")
		if strings.HasPrefix(name, "art/") && name != "art/music.js" || strings.HasPrefix(name, "fonts/") {
			h.Set("Cache-Control", "public, max-age=86400")
		}
		if name == "" || name == "rules" {
			h.Set("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		}
		switch name {
		case "rules":
			http.ServeFileFS(w, r, site, "rules.html")
		case "llms.txt":
			h.Set("Content-Type", "text/plain; charset=utf-8")
			http.ServeContent(w, r, "", time.Time{}, strings.NewReader(agentGuide))
		case "rules.md": // Exactly what agents get from get_rules.
			h.Set("Content-Type", "text/markdown; charset=utf-8")
			http.ServeContent(w, r, "", time.Time{}, strings.NewReader(gameRules))
		default:
			files.ServeHTTP(w, r)
		}
	})
}

// Mount just the renderer, its runtime modules and assets. Never serve
// directory listings, source outside web, dotenv files or the arena data.
func (s *Server) WithBoard(root fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", s.Handler())
	files := http.StripPrefix("/board", http.FileServerFS(root))
	mux.HandleFunc("GET /board/", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/board/")
		if name == "" && r.URL.Query().Get("battle") == "" { // Art previews stay on the local dev server.
			http.Redirect(w, r, "/connect", http.StatusSeeOther)
			return
		}
		if name != "" && !boardAsset(name) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})
	return mux
}

var viennaUnit = regexp.MustCompile(`^(archer|halberdier|hussar|janissary|pancerny|sipahi)/([a-z-]+\.js|[a-z]+\.glb|faces\.webp|mail\.png|kalkan\.webp)$`)

func boardAsset(name string) bool {
	if !fs.ValidPath(name) || strings.Contains(name, "\\") {
		return false
	}
	if name == "style.css" || name == "index.html" {
		return true
	}
	if name == "art/vienna/siege-of-vienna.mp3" || viennaUnit.MatchString(name) && name != "hussar/studio.js" {
		return true
	}
	for _, ext := range []string{".glb", ".bin", ".webp", ".png"} {
		if strings.HasPrefix(name, "art/") && strings.HasSuffix(name, ext) {
			return true
		}
	}
	if strings.HasPrefix(name, "node_modules/@fontsource/") && strings.HasSuffix(name, ".woff2") {
		return true
	}
	return strings.HasSuffix(name, ".js") && (strings.HasPrefix(name, "src/") || strings.HasPrefix(name, "node_modules/three/") || name == "node_modules/meshoptimizer/meshopt_simplifier.js")
}

// watch serves the board from the side the signed-in account plays.
// Recheck ownership on every read, including wake-up after a long wait.
// Reply once anything this account may see has changed. A player without a
// seat is not woken by turns, so reply times say nothing about the battle.
func (s *Server) watch(r *http.Request, id, _ string) (any, error) {
	q := r.URL.Query()
	if q.Get("follow") != "1" {
		return s.read(r, id, "")
	}
	// Subscribe first. A commit racing the snapshot either appears in it or
	// leaves a notification buffered for the next read.
	changed, stop := s.turns.watch(id)
	defer stop()
	deadline := time.NewTimer(18 * time.Second)
	defer deadline.Stop()
	for {
		result, err := s.read(r, id, "")
		if err != nil {
			return nil, err
		}
		p := result.(snapshot)
		if p.Phase == "finished" || p.Phase != q.Get("phase") || string(p.Seat) != q.Get("seat") ||
			strconv.Itoa(p.Ready) != q.Get("ready") || strconv.Itoa(p.View.Played) != q.Get("after") {
			return p, nil
		}
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-s.draining:
			return nil, nil
		case <-changed:
		case <-deadline.C:
			return nil, nil
		}
	}
}

// deployed lists one side's sealed roles so a replay can engrave its plates
// from the first turn. The other side's list may leave the server only after
// the battle has ended.
func deployed(g *engine.Game, side engine.Side) map[engine.PieceID]string {
	ranks := make(map[engine.PieceID]string, engine.ArmySize)
	for _, event := range g.PrivateEvents() {
		if event.Deployment == nil || event.Side != side {
			continue
		}
		for _, a := range event.Deployment.Assignments {
			ranks[a.ID] = a.Role.Name()
		}
	}
	return ranks
}

// The only anonymous board is this fixed example, seen from Novgorod's side.
// It accepts no battle ID and never reads the journal of a real room.
func exhibition() (snapshot, error) {
	g, err := engine.NewWithFirst(engine.Novgorod)
	if err != nil {
		return snapshot{}, err
	}
	for _, side := range []engine.Side{engine.Novgorod, engine.Order} {
		roster := exhibitionArmy(side)
		if err := g.Assign(side, roster); err != nil {
			return snapshot{}, err
		}
	}
	for i, m := range [][2]string{{"novgorod-B4", "B5"}, {"order-B7", "B6"}, {"novgorod-E4", "E7"}, {"order-A7", "A4"}, {"novgorod-E4", "E8"}} {
		to, err := engine.ParseSquare(m[1])
		if err != nil {
			return snapshot{}, err
		}
		if _, err = g.Apply(g.ActiveSide(), engine.Move{Turn: i + 1, ID: engine.PieceID(m[0]), To: to}); err != nil {
			return snapshot{}, err
		}
	}
	const seat = engine.Novgorod
	view, err := g.SeatView(seat)
	if err != nil {
		return snapshot{}, err
	}
	history, err := g.SeatHistory(seat, 0)
	return snapshot{Phase: "finished", Seat: seat, Joined: map[engine.Side]bool{engine.Novgorod: true, engine.Order: true}, View: view, History: history, Insignia: deployed(g, seat)}, err
}

// A fixed deployment for the public replay. No private room data is used.
func exhibitionArmy(side engine.Side) []engine.Assignment {
	roles := [4][engine.Size]engine.Role{
		{engine.Trap, engine.Scout, engine.Trap, engine.Trapper, engine.Scout, engine.Lieutenant, engine.Warrior, engine.Scout, engine.Trap, engine.Captain},
		{engine.Scout, engine.Captain, engine.Trapper, engine.Major, engine.Colonel, engine.Scout, engine.Trapper, engine.Warrior, engine.Lieutenant, engine.Scout},
		{engine.Trap, engine.Warrior, engine.Trap, engine.Lieutenant, engine.Flag, engine.Trapper, engine.Trap, engine.General, engine.Major, engine.King},
		{engine.Scout, engine.Warrior, engine.Captain, engine.Lieutenant, engine.Scout, engine.Trapper, engine.Captain, engine.Colonel, engine.Major, engine.Spy},
	}
	if side == engine.Order {
		roles[3][4], roles[3][9] = roles[3][9], roles[3][4]
	}
	var out []engine.Assignment
	for _, s := range engine.Formation(side) {
		row := s.At.Row - 1
		if side == engine.Order {
			row = engine.Size - s.At.Row
		}
		out = append(out, engine.Assignment{ID: s.ID, Role: roles[row][s.At.File-1]})
	}
	return out
}
