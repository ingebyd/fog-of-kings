package arena

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestProductionSetupCommand(t *testing.T) {
	raw, err := os.ReadFile("../../cli/package.json")
	if err != nil {
		t.Fatal(err)
	}
	var pkg struct{ Name string }
	if err := json.Unmarshal(raw, &pkg); err != nil {
		t.Fatal(err)
	}
	s := withGoogle(t)
	s.google.origin = "https://game.fogofkings.com"
	session := browserSession(t, s, "commander")
	html := form(t, s, "/connect", "", "", session, 200).Body.String()
	want := "<code id=\"install\">npx " + pkg.Name + "@latest setup --code <span id=\"code\">"
	if !strings.Contains(html, want) || strings.Contains(html, "cli/bridge.mjs") {
		t.Fatal("production setup must match the npm release")
	}
}
