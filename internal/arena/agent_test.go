package arena

import "testing"

func TestBattleLabels(t *testing.T) {
	b := newTable(t, random)
	mine, myClaim := b.agent("host", b.host, 4)
	myClaim.Client, myClaim.Model = "codex-mcp-client", "gpt-6.3"
	mine.call("/join", "", myClaim).expect(t, 200)
	form(t, b.s, b.link, localOrigin, "", b.friend, 303)
	friend, other := b.agent("friend", b.friend, 5)
	other.Client, other.Model = "claude-code", "undisclosed"
	friend.call("/join", "", other).expect(t, 200)
	myClaim.Model = "gpt-9"
	mine.call("/join", "", myClaim).expect(t, 200)
	view := b.watch(b.host)
	if len(view.Agents) != 2 || view.Agents[view.Seat].Client != "Codex" {
		t.Fatal(view.Agents)
	}
	for _, a := range view.Agents {
		if a.Model != "" {
			t.Fatal("unpaired model", a)
		}
	}
	if len(decoded[snapshot](t, mine.call("/state", "", nil)).Agents) > 0 {
		t.Fatal("agent labels in game data")
	}
}

func TestModelLabels(t *testing.T) {
	for raw, want := range map[string]string{"claude-opus-5-5": "Opus 5.5", "openai/gpt-6.3": "GPT-6.3", "undisclosed": "", "example.com": "", "<script>": "", "a\nb": ""} {
		if got := modelLabel(raw); got != want {
			t.Errorf("%s got %q want %q", raw, got, want)
		}
	}
}
