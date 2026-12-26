package engine

import (
	"encoding/json"
	"reflect"
	"testing"
)

func stored(t *testing.T, g *Game) []Event {
	t.Helper()
	var events []Event
	if err := json.Unmarshal([]byte(encoded(t, g.PrivateEvents())), &events); err != nil {
		t.Fatal(err)
	}
	return events
}

func compareReplay(t *testing.T, g *Game, events []Event) {
	t.Helper()
	got, err := Restore(events)
	if err != nil {
		t.Fatal(err)
	}
	if got.Board() != g.Board() || got.Result() != g.Result() || got.Played() != g.Played() ||
		got.FirstSide() != g.FirstSide() || got.ActiveSide() != g.ActiveSide() ||
		!reflect.DeepEqual(got.PrivateEvents(), g.PrivateEvents()) ||
		!reflect.DeepEqual(got.SpectatorView(), g.SpectatorView()) {
		t.Fatalf("state after event %d", len(events))
	}
	for _, after := range []int{0, g.Played() / 2, g.Played()} {
		h1, _ := got.SpectatorHistory(after)
		h2, _ := g.SpectatorHistory(after)
		if !reflect.DeepEqual(h1, h2) {
			t.Fatal("spectator history diverged")
		}
		for _, s := range []Side{Order, Novgorod} {
			a, _ := got.SeatHistory(s, after)
			b, _ := g.SeatHistory(s, after)
			if !reflect.DeepEqual(a, b) || !reflect.DeepEqual(seatView(t, got, s), seatView(t, g, s)) {
				t.Fatalf("%s diverged after event %d", s, len(events))
			}
		}
	}
}

func TestEmptyDisclosureList(t *testing.T) {
	g := start(t, Order)
	play(t, g, "B7", "B6")
	log := stored(t, g)
	for i := range log {
		log[i].Reveals = []Reveal{}
	}
	compareReplay(t, g, log)
}

func TestEventPayloadPresence(t *testing.T) {
	// Unlike an empty disclosure list, a missing payload changes the event type.
	empty := Event{Version: RulesVersion, Sequence: 1, Side: Order}
	for _, payload := range []Event{{Deployment: &Deployment{}}, {Turn: &Turn{}}} {
		payload.Version, payload.Sequence, payload.Side = empty.Version, empty.Sequence, empty.Side
		if payload.equal(empty) || empty.equal(payload) {
			t.Fatal("missing event payload compared equal")
		}
	}
}

func TestRestoreEveryPrefix(t *testing.T) {
	var g Game
	states := []Game{g}
	for _, s := range []Side{Order, Novgorod} {
		assign(t, &g, s)
		states = append(states, g)
	}
	step := func(from, to string) {
		play(t, &g, from, to)
		states = append(states, g)
	}
	if g.FirstSide() == Order {
		step("B7", "B6")
	}
	step("E4", "E5")
	step("E7", "E6")
	step("E5", "E6")
	step("A7", "A4")
	step("E6", "E8")
	events := stored(t, &g)
	if len(events) != len(states)-1 || events[1].Deployment.First != g.FirstSide() || g.Result().Reason != FlagCaptured {
		t.Fatal("missing events")
	}
	for i := range states {
		compareReplay(t, &states[i], events[:i])
	}
	h, _ := g.SpectatorHistory(g.Played() - 2)
	if h[0].Outcome != BothFall || !h[0].Actor.Public || !h[0].Defender.Public || h[1].Defender.Role != "Flag" {
		t.Fatal(h)
	}
}

func TestRestoreCanContinueToRepetition(t *testing.T) {
	g := start(t, Novgorod)
	for i := 0; i < 2; i++ {
		play(t, g, "B4", "B5")
		play(t, g, "B7", "B6")
		play(t, g, "B5", "B4")
		var err error
		g, err = Restore(stored(t, g))
		if err != nil {
			t.Fatal(err)
		}
		play(t, g, "B6", "B7")
	}
	if g.Result().Reason != Repetition {
		t.Fatal(g.Result())
	}
	compareReplay(t, g, stored(t, g))
}

func TestJournalIsolation(t *testing.T) {
	g, _ := NewWithFirst(Novgorod)
	input := army(Novgorod)
	if err := g.Assign(Novgorod, input); err != nil {
		t.Fatal(err)
	}
	clear(input)
	assign(t, g, Order)
	before := *g
	play(t, g, "E4", "E7")
	events := stored(t, g)
	restored, err := Restore(events)
	if err != nil {
		t.Fatal(err)
	}
	mutate := func(log []Event) {
		log[0].Deployment.Assignments[0].Role = King
		log[1].Deployment.First = Order
		log[2].Turn.Attacker.Role = General
		log[2].Reveals[0].ID = "changed"
	}
	mutate(events)
	mutate(g.PrivateEvents())
	v := seatView(t, g, Order)
	v.Pieces[0].Role = "changed"
	v.Legal[0].ID = "changed"
	h, _ := g.SpectatorHistory(0)
	h[0].Defender.Role = "changed"
	if !reflect.DeepEqual(g, restored) {
		t.Fatal("aliased journal")
	}
	compareReplay(t, g, stored(t, g))
	if len(before.PrivateEvents()) != 2 || visibleAt(t, before.SpectatorView(), "E4").Public {
		t.Fatal("shared knowledge across branches")
	}
	play(t, &before, "A4", "A7")
	if visibleAt(t, g.SpectatorView(), "A4").Public || visibleAt(t, before.SpectatorView(), "E4").Public {
		t.Fatal("cross-branch reveal")
	}
}

func TestRestoreRejectsInconsistentEvents(t *testing.T) {
	g := start(t, Novgorod)
	play(t, g, "E4", "E7")
	play(t, g, "A7", "A4")
	play(t, g, "E7", "E8")
	for name, mutate := range map[string]func([]Event){
		"version":              func(e []Event) { e[0].Version++ },
		"ordering":             func(e []Event) { e[2], e[3] = e[3], e[2] },
		"renumbered swap":      func(e []Event) { e[2], e[3] = e[3], e[2]; e[2].Sequence, e[3].Sequence = 3, 4 },
		"missing event":        func(e []Event) { e[2].Turn = nil },
		"two event types":      func(e []Event) { e[1].Turn = e[2].Turn },
		"premature first side": func(e []Event) { e[0].Deployment.First = Order },
		"missing first side":   func(e []Event) { e[1].Deployment.First = "" },
		"duplicate seat":       func(e []Event) { e[1].Side = e[0].Side },
		"roster":               func(e []Event) { e[0].Deployment.Assignments[0].Role = Spy },
		"wrong actor":          func(e []Event) { e[2].Side = Order },
		"turn":                 func(e []Event) { e[2].Turn.Move.Turn++ },
		"target":               func(e []Event) { e[2].Turn.Move.To = square("D7") },
		"role":                 func(e []Event) { e[2].Turn.Defender.Role = Flag },
		"result":               func(e []Event) { e[4].Turn.Result.Winner = Order },
		"outcome":              func(e []Event) { e[3].Turn.Outcome = AttackerWins },
		"missing disclosure":   func(e []Event) { e[3].Reveals = nil },
		"observer":             func(e []Event) { e[3].Reveals[0].Observer = Order },
	} {
		t.Run(name, func(t *testing.T) {
			e := g.PrivateEvents()
			mutate(e)
			if restored, err := Restore(e); err == nil || restored != nil {
				t.Fatal("accepted invalid journal")
			}
		})
	}
	e := g.PrivateEvents()
	extra := e[2]
	extra.Sequence = len(e) + 1
	if _, err := Restore(append(e, extra)); err == nil {
		t.Fatal("accepted post-game turn")
	}
}

func TestLastEventIsDetached(t *testing.T) {
	var g Game
	if g.LastEvent().Sequence != 0 || Role(255).Name() != "" {
		t.Fatal("invalid defaults")
	}
	assign(t, &g, Novgorod)
	e := g.LastEvent()
	e.Deployment.Assignments[0].Role = Flag
	if g.LastEvent().Deployment.Assignments[0].Role != Trap {
		t.Fatal("mutated private deployment")
	}
}
