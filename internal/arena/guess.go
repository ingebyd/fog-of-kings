package arena

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

// A battle code is short enough to retype, so a private seat relies on nobody
// being able to try many. Each address and each account may miss a few times
// per window. Someone with many addresses meets the shared limit instead: past
// it only signed-in visitors may look a code up. The agents' API does not tell
// a wrong code from a battle of somebody else.
const (
	guessLimit  = 20
	guessShared = 500
	guessWindow = 10 * time.Minute
)

type guesses struct {
	mu     sync.Mutex
	since  time.Time
	total  int
	misses map[string]int
}

// take reserves a guess before the lookup, so that parallel requests cannot
// pass the limit together. The returned function gives it back after a right code.
func (g *guesses) take(now time.Time, who ...string) (refund func(), ok bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.misses == nil || now.Sub(g.since) >= guessWindow {
		// One window for everyone keeps the map small.
		g.since, g.total, g.misses = now, 0, map[string]int{}
	}
	for _, w := range who {
		if g.misses[w] >= guessLimit {
			return nil, false
		}
	}
	count := func(n int) {
		g.total += n
		for _, w := range who {
			g.misses[w] += n
		}
	}
	count(1)
	window := g.since
	return func() {
		g.mu.Lock()
		defer g.mu.Unlock()
		if g.since.Equal(window) {
			count(-1)
		}
	}, true
}

func (g *guesses) crowded(now time.Time) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.total >= guessShared && now.Sub(g.since) < guessWindow
}

// visitor names the client's address. Only the proxy reaches the arena, and it
// appends the address it saw itself. An IPv6 network counts as one visitor.
func visitor(r *http.Request) string {
	hops := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	who := strings.TrimSpace(hops[len(hops)-1])
	if who == "" {
		who, _, _ = net.SplitHostPort(r.RemoteAddr)
	}
	ip, err := netip.ParseAddr(who)
	if err != nil {
		return ""
	}
	if ip = ip.Unmap(); ip.Is6() {
		if net, err := ip.Prefix(64); err == nil {
			return net.String()
		}
	}
	return ip.String()
}
