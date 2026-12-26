package arena

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// Hold a real wait across authorization changes. A changed room must cause
// reauthentication and must never return a snapshot to a revoked device.
func TestWaitingDeviceRevoked(t *testing.T) {
	s := withGoogle(t)
	b, err := s.create(t.Context(), "turn-wait", 40)
	if err != nil {
		t.Fatal(err)
	}
	device, err := s.issue(t.Context(), "device", "player", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	h := httptest.NewServer(s.Handler())
	defer h.Close()
	c := client{url: h.URL + "/v1/battles/" + b.ID, http: h.Client(), key: device + "." + testKey(5)}
	c.call("/join", "", claim{Side: nov, Invitation: b.Invitations[nov]}).expect(t, 200)
	c.call("/assignments", "setup", army(nov)).expect(t, 200)
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	r := httptest.NewRequestWithContext(ctx, "GET", c.url+"/wait", nil)
	r.Header.Set("Authorization", "Bearer "+c.key)
	got := make(chan int, 1)
	go func() {
		rr := httptest.NewRecorder()
		s.Handler().ServeHTTP(rr, r)
		got <- rr.Code
	}()
	for {
		s.turns.mu.Lock()
		n := len(s.turns.rooms[b.ID])
		s.turns.mu.Unlock()
		if n == 1 {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal("never subscribed")
		case <-time.After(time.Millisecond):
		}
	}
	form(t, s, "/connect/revoke", localOrigin, "", browserSession(t, s, "player"), 200)
	device, err = s.issue(t.Context(), "device", "opponent", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	c.key = device + "." + testKey(6)
	c.call("/join", "", claim{Side: order, Invitation: b.Invitations[order]}).expect(t, 200)
	c.call("/assignments", "setup", army(order)).expect(t, 200)
	if status := <-got; status != 401 {
		t.Fatal("revoked wait", status)
	}
	s.turns.mu.Lock()
	defer s.turns.mu.Unlock()
	if len(s.turns.rooms) != 0 {
		t.Fatal("stale room subscription")
	}
}

func TestDrainDoesNotCancelCommands(t *testing.T) {
	f := start(t, "")
	b := create(t, f, "drain")
	c := join(t, f, b, nov, 6)
	o := join(t, f, b, order, 7)
	c.call("/assignments", "setup", army(nov)).expect(t, 200)
	f.server.Drain()
	f.server.Drain()
	if strings.TrimSpace(c.call("/wait", "", nil).expect(t, 200).data) != "null" {
		t.Fatal("wait did not release")
	}
	o.call("/assignments", "setup", army(order)).expect(t, 200)
}
