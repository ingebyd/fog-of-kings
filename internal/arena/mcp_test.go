package arena

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
	"time"

	"lastenclave/engine"
)

// Exercise the actual stdio wire protocol and two fresh agent sessions.
// The test controller is trusted. Each agent only receives the battle code and its side.
func TestMCPMatch(t *testing.T) {
	if _, err := os.Stat("../../cli/node_modules/@modelcontextprotocol/sdk"); os.IsNotExist(err) {
		t.Skip("run npm ci --prefix cli to enable the MCP integration test")
	}
	t.Run("compact", func(t *testing.T) { playMCP(t, 20, "peipus") })
	t.Run("full", func(t *testing.T) { playMCP(t, 40, "peipus") })
	t.Run("vienna", func(t *testing.T) { playMCP(t, 40, "vienna") })
}

func playMCP(t *testing.T, size int, period string) {
	s := withGoogle(t)
	server := httptest.NewServer(s.Handler())
	defer server.Close()
	session := browserSession(t, s, "player")
	// One account plays both sides. The draw happens at creation.
	id, err := s.createBattle(t.Context(), "integration", "player", choice{period, random, own, 30, 1, size})
	if err != nil {
		t.Fatal(err)
	}
	formation := func(side engine.Side) roster {
		r := army(side)
		if size == 20 {
			g, err := engine.RestoreVersion(engine.CompactVersion, nil)
			if err != nil {
				t.Fatal(err)
			}
			if side == nov {
				r.Assignments = r.Assignments[20:]
			} else {
				r.Assignments = r.Assignments[:20]
			}
			for i, slot := range g.Formation(side) {
				r.Assignments[i].ID = slot.ID
			}
		}
		return r
	}
	var invitations map[engine.Side]string
	if period == "vienna" {
		p, err := loadSetup(t.Context(), s.db, id)
		if err != nil {
			t.Fatal(err)
		}
		invitations = map[engine.Side]string{
			p.army(host): s.playerInvitation(id, host), p.army(guest): s.playerInvitation(id, guest),
		}
	}
	config, err := json.Marshal(map[string]any{
		"invitations": invitations,
		"session":     session.Name + "=" + session.Value, "origin": server.URL, "battle": id, "code": setupCode(t, s, session),
		"novgorod": formation(nov), "order": formation(order), "era": period,
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "test/match.mjs")
	cmd.Dir = "../../cli"
	cmd.Env = append(os.Environ(), "HOME="+t.TempDir())
	cmd.Stdin = bytes.NewReader(config)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("MCP agents: %v\n%s", err, out)
	}
	state, err := s.state(t.Context(), id, "", 0, session.Value, order)
	if state.Agents[order].Model != "Opus 5.5" || state.Agents[nov].Client != "Codex" {
		t.Fatal("missing labels", state.Agents, err)
	}
	if err != nil || state.Phase != "finished" || state.Seat != order || state.View.Result.Winner != nov || len(state.History) < 3 {
		t.Fatal("match incomplete", err)
	}
}
