package arena

import (
	"net/http"
	"sync"
	"time"

	"lastenclave/engine"
)

// Subscribe before reading SQLite so a commit between reading and sleeping
// cannot be missed. No database connection stays open while the client waits.
type turnSignals struct {
	mu    sync.Mutex
	drain sync.Once
	rooms map[string]map[chan struct{}]bool
}

// Drain releases idle waits without canceling in-flight moves or assignments.
func (s *Server) Drain() {
	s.turns.drain.Do(func() { close(s.draining) })
}

func (t *turnSignals) watch(id string) (<-chan struct{}, func()) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.rooms == nil {
		t.rooms = make(map[string]map[chan struct{}]bool)
	}
	if t.rooms[id] == nil {
		t.rooms[id] = make(map[chan struct{}]bool)
	}
	ch := make(chan struct{}, 1)
	t.rooms[id][ch] = true
	return ch, func() {
		t.mu.Lock()
		defer t.mu.Unlock()
		delete(t.rooms[id], ch)
		if len(t.rooms[id]) == 0 {
			delete(t.rooms, id)
		}
	}
}

func (s *Server) wake(id string) {
	s.turns.mu.Lock()
	defer s.turns.mu.Unlock()
	for ch := range s.turns.rooms[id] {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

func (s *Server) notify(fn endpoint) endpoint {
	return func(r *http.Request, id, key string) (any, error) {
		result, err := fn(r, id, key)
		if err == nil {
			s.wake(id)
		}
		return result, err
	}
}

func (s *Server) wait(r *http.Request, id, key string) (any, error) {
	changed, stop := s.turns.watch(id)
	defer stop()
	deadline := time.NewTimer(20 * time.Second)
	defer deadline.Stop()
	for {
		result, err := s.read(r, id, key)
		if err != nil {
			return nil, err
		}
		p := result.(snapshot)
		if p.Phase == "finished" || p.Seat != "" && p.View.Active == p.Seat ||
			(p.Seat == engine.Novgorod && !p.View.NovgorodReady) || (p.Seat == engine.Order && !p.View.OrderReady) {
			return p, nil
		}
		select {
		case <-changed:
		case <-s.draining:
			return nil, nil
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-deadline.C:
			return nil, nil // JSON null. Only the transport renews the wait.
		}
	}
}
