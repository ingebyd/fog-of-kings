package arena

import (
	"context"
	"database/sql"
	"regexp"
	"strings"

	"lastenclave/engine"
)

// These labels describe the first successful connection. They are self-reported
// display data and never identify a player or grant access to a seat.
type agentLabel struct {
	Client string `json:"client"`
	Model  string `json:"model,omitempty"`
}

func clientLabel(raw string) string {
	s := strings.ToLower(raw)
	for _, name := range []string{"CodeGremlin", "OpenCode", "Codex", "Claude", "Gemini", "Cursor"} {
		if strings.Contains(s, strings.ToLower(name)) {
			return name
		}
	}
	return "MCP"
}

var (
	modelID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_+ .-]{0,31}$`)
	domain  = regexp.MustCompile(`\. *[a-zA-Z]`)
	opusID  = regexp.MustCompile(`(?i)^(?:claude[-_ ])?(opus|sonnet|haiku)[-_ ]([0-9]+)(?:[-_.]([0-9]+))?(?:-.*)?$`)
)

func modelLabel(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) > 80 {
		return ""
	}
	if _, id, ok := strings.Cut(s, "/"); ok {
		s = id
	}
	if m := opusID.FindStringSubmatch(s); m != nil {
		s = strings.ToUpper(m[1][:1]) + strings.ToLower(m[1][1:]) + " " + m[2]
		if m[3] != "" {
			s += "." + m[3]
		}
	}
	if !modelID.MatchString(s) || domain.MatchString(s) {
		return ""
	}
	switch strings.ToLower(s) {
	case "undisclosed", "unknown", "private", "none", "secret":
		return ""
	}
	if strings.HasPrefix(strings.ToLower(s), "gpt-") {
		s = "GPT-" + s[4:]
	}
	return s
}

func recordAgent(ctx context.Context, tx *sql.Tx, id string, credential []byte, c claim) error {
	if c.Client == "" && c.Model == "" {
		return nil
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO agent_labels(battle,credential,client,model)
 VALUES(?,?,?,?) ON CONFLICT DO NOTHING`, id, credential, clientLabel(c.Client), modelLabel(c.Model))
	return err
}

func readAgents(ctx context.Context, tx *sql.Tx, id string) (map[engine.Side]agentLabel, error) {
	rows, err := tx.QueryContext(ctx, `SELECT s.side,a.client,a.model FROM seats s
 JOIN agent_labels a ON s.battle=a.battle AND s.credential=a.credential WHERE s.battle=?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[engine.Side]agentLabel{}
	for rows.Next() {
		var side engine.Side
		var a agentLabel
		if err := rows.Scan(&side, &a.Client, &a.Model); err != nil {
			return nil, err
		}
		out[side] = a
	}
	if out[engine.Order].Model == "" || out[engine.Novgorod].Model == "" {
		for side, a := range out {
			a.Model = ""
			out[side] = a
		}
	}
	return out, rows.Err()
}
