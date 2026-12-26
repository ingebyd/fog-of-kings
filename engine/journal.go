package engine

import (
	"fmt"
	"maps"
	"slices"
)

// Preserve each room's deployment checks on replay. Versions 1/2 had no
// Flag restrictions, 3/4 checked neighbors only, 5/6 also check connectivity.
const (
	legacyCompact    = 1
	legacyFull       = 2
	adjacencyCompact = 3
	adjacencyFull    = 4
	CompactVersion   = 5
	RulesVersion     = 6
)

func IsCompactVersion(version int) bool {
	return version == CompactVersion || version == adjacencyCompact || version == legacyCompact
}

func (g *Game) rulesVersion() int {
	if g.version == 0 {
		return RulesVersion
	}
	return g.version
}

// Deployment holds the complete accepted assignment. First is set only on
// the second deployment, when play starts.
type Deployment struct {
	Assignments []Assignment
	First       Side
}

// Reveal identifies who learned the role of a combatant in this turn.
// The actual role is recorded in the corresponding Turn.
type Reveal struct {
	Observer Side
	ID       PieceID
}

// Event is private server data. Exactly one of Deployment and Turn is present.
type Event struct {
	Version    int
	Sequence   int
	Side       Side
	Deployment *Deployment
	Turn       *Turn
	Reveals    []Reveal
}

// Nodes and their maps are immutable after publication, including across Game
// copies. Unlike the repetition tracker, this chain survives captures.
type journal struct {
	prev  *journal
	event Event
	// Combat makes a piece public to everyone at once. Its owner already
	// knew its role, so only the other seat receives a Reveal.
	publicSince map[PieceID]int
}

func (g *Game) appendEvent(e Event) {
	e.Version = g.rulesVersion()
	e.Sequence = 1
	var known map[PieceID]int
	if g.log != nil {
		e.Sequence = g.log.event.Sequence + 1
		known = g.log.publicSince
	}
	if tr := e.Turn; tr != nil && tr.Defender.ID != "" {
		known = maps.Clone(known)
		if known == nil {
			known = make(map[PieceID]int)
		}
		for _, p := range []Piece{tr.Attacker, tr.Defender} {
			if _, ok := known[p.ID]; ok {
				continue
			}
			known[p.ID] = tr.Move.Turn
			e.Reveals = append(e.Reveals, Reveal{Observer: p.Side.Other(), ID: p.ID})
		}
	}
	g.log = &journal{prev: g.log, event: e, publicSince: known}
}

func (e Event) clone() Event {
	if e.Deployment != nil {
		d := *e.Deployment
		d.Assignments = slices.Clone(d.Assignments)
		e.Deployment = &d
	}
	if e.Turn != nil {
		tr := *e.Turn
		e.Turn = &tr
	}
	e.Reveals = slices.Clone(e.Reveals)
	return e
}

// Storage may represent an empty list as either null or [].
func (e Event) equal(other Event) bool {
	if e.Version != other.Version || e.Sequence != other.Sequence || e.Side != other.Side ||
		!slices.Equal(e.Reveals, other.Reveals) {
		return false
	}
	if (e.Deployment == nil) != (other.Deployment == nil) || (e.Turn == nil) != (other.Turn == nil) {
		return false
	}
	if e.Deployment != nil && (e.Deployment.First != other.Deployment.First ||
		!slices.Equal(e.Deployment.Assignments, other.Deployment.Assignments)) {
		return false
	}
	return e.Turn == nil || *e.Turn == *other.Turn
}

// LastEvent returns a detached copy of the most recent private event for
// transactional persistence. Its sequence is zero before the first assignment.
func (g *Game) LastEvent() Event {
	if g.log == nil {
		return Event{}
	}
	return g.log.event.clone()
}

// PrivateEvents returns a detached, chronological snapshot for storage or
// trusted replay. Use SeatHistory or SpectatorHistory for external consumers.
func (g *Game) PrivateEvents() []Event {
	if g.log == nil {
		return nil
	}
	events := make([]Event, g.log.event.Sequence)
	for n := g.log; n != nil; n = n.prev {
		events[n.event.Sequence-1] = n.event.clone()
	}
	return events
}

// Restore validates a trusted journal or any complete prefix by re-executing
// commands. Never apply stored combat outcomes or disclosures as instructions.
func Restore(events []Event) (*Game, error) {
	version := RulesVersion
	if len(events) > 0 {
		version = events[0].Version
	}
	return RestoreVersion(version, events)
}

// RestoreVersion pins even empty journals to the server's original room version.
func RestoreVersion(version int, events []Event) (*Game, error) {
	if version < legacyCompact || version > RulesVersion {
		return nil, fmt.Errorf("unsupported rules version %d", version)
	}
	g := new(Game)
	if version != RulesVersion {
		g.version = version
	}
	for i, e := range events {
		if e.Sequence != i+1 || e.Version != version {
			return nil, fmt.Errorf("invalid sequence or rules version at event %d", i+1)
		}
		var err error
		switch {
		case i < 2 && e.Deployment != nil && e.Turn == nil:
			if i == 1 {
				if !e.Deployment.First.valid() {
					return nil, fmt.Errorf("invalid opening side at event 2")
				}
				g.first = e.Deployment.First
			}
			err = g.Assign(e.Side, e.Deployment.Assignments)
		case i >= 2 && e.Turn != nil && e.Deployment == nil:
			switch e.Turn.Outcome {
			case Passed:
				err = g.Pass(e.Side)
			case TimedOut:
				err = g.Expire(e.Side)
			default:
				_, err = g.Apply(e.Side, e.Turn.Move)
			}
		default:
			return nil, fmt.Errorf("invalid event type at event %d", i+1)
		}
		if err != nil || !e.equal(g.log.event) {
			return nil, fmt.Errorf("inconsistent event %d", i+1)
		}
	}
	return g, nil
}
