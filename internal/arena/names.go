package arena

import (
	"context"
	"database/sql"
	"maps"
	"math/rand/v2"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/cases"
	"golang.org/x/text/unicode/norm"
)

// A new player gets a generated name and may change it later. Google sends none, by design.
// Any pair fits the 24-character limit, including a number. No noun is a rank or an army.
var (
	adjectives = strings.Fields(`Ashen Austere Banished Bleak Bookish Brazen Candid Cloaked Courtly Crafty Crowned
Devious Dutiful Errant Exiled Faceless Foggy Foxlike Frosty Furtive Gallant Grim Gruff Hallowed Hasty Hooded Humble
Icebound Jaded Laconic Landless Lofty Loyal Masked Mild Nameless Northern Oaken Oathbound Pale Pensive Prudent Regal
Rugged Ruthless Shrewd Shrouded Sleepless Snowy Solemn Somber Stern Stoic Stubborn Subtle Sullen Titled Unbowed Unseen
Veiled Vigilant Wary Weathered Wintry Zealous`)
	nouns = strings.Fields(`Abbot Armorer Baron Bishop Bowman Boyar Butler Castellan Chancellor Courier Decoy Duke
Envoy Equerry Ermine Esquire Falconer Ferryman Gambit Gatekeeper Gauntlet Guildsman Halberd Hauberk Heir Helmsman Hermit
Heron Icebreaker Jester Lancer Locksmith Longbow Magpie Marten Mason Minstrel Monarch Moose Outrider Page Paladin
Pikeman Poleaxe Portcullis Pretender Provost Rampart Regent Saddler Scabbard Scribe Seneschal Signet Squire Stag
Standard Steward Stronghold Sword Tactician Tapestry Throne Torch Vanguard Vassal Vizier Watchman Wayfarer Wolfhound
Woodsman Yeoman`)
	errName  = &problem{status: 400, message: "Use 1 to 24 letters, digits or spaces for your name."}
	errNamed = &problem{status: 409, message: "Another player already has this name."}
)

// nameKey is equal for names that read the same: letter case and the ways to
// compose a character do not matter. Lookalikes from other alphabets do.
func nameKey(name string) string {
	return norm.NFKC.String(cases.Fold().String(norm.NFKC.String(name)))
}

// indexNames makes the key table match the players. It fills the table for
// players from before it existed. Of two equal names the older one stays.
func (s *Server) indexNames(ctx context.Context) error {
	_, err := transaction(ctx, s.db, false, func(tx *sql.Tx) (bool, error) {
		read := func(query string) (keys, accounts []string, err error) {
			rows, err := tx.QueryContext(ctx, query)
			if err != nil {
				return nil, nil, err
			}
			defer rows.Close()
			for rows.Next() {
				var k, a string
				if err := rows.Scan(&k, &a); err != nil {
					return nil, nil, err
				}
				keys, accounts = append(keys, k), append(accounts, a)
			}
			return keys, accounts, rows.Err()
		}
		names, players, err := read("SELECT name,account FROM players ORDER BY rowid")
		if err != nil {
			return false, err
		}
		keys, holders, err := read("SELECT key,account FROM names")
		if err != nil {
			return false, err
		}
		have := map[string]string{}
		for i, k := range keys {
			have[k] = holders[i]
		}
		want, renamed := map[string]string{}, map[string]string{}
		for i, account := range players {
			name := names[i]
			for attempt := 0; want[nameKey(name)] != ""; attempt++ {
				name = nickname(attempt)
				renamed[account] = name
			}
			want[nameKey(name)] = account
		}
		if maps.Equal(have, want) {
			return false, nil
		}
		for account, name := range renamed {
			if _, err := tx.ExecContext(ctx, "UPDATE players SET name=? WHERE account=?", name, account); err != nil {
				return false, err
			}
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM names"); err != nil {
			return false, err
		}
		for key, account := range want {
			if _, err := tx.ExecContext(ctx, "INSERT INTO names(key,account) VALUES(?,?)", key, account); err != nil {
				return false, err
			}
		}
		return true, nil
	})
	return err
}

// nickname suggests a name. Numbers appear only after several collisions.
func nickname(attempt int) string {
	name := adjectives[rand.IntN(len(adjectives))] + nouns[rand.IntN(len(nouns))]
	switch {
	case attempt < 6:
		return name
	case attempt < 30:
		return name + strconv.Itoa(2+rand.IntN(98))
	}
	return name + strconv.Itoa(2+rand.IntN(9998))
}

// christen gives the account a free generated name and returns it.
// Unless again is set, a name the account already has stays.
func (s *Server) christen(ctx context.Context, account string, again bool) (string, error) {
	old, err := nameOf(ctx, s.db, account)
	if err != nil {
		return "", err
	}
	for attempt := range 60 {
		name := nickname(attempt)
		if name == old {
			continue // Another name means another one.
		}
		ok, err := s.claimName(ctx, account, name, again)
		if err != nil {
			return "", err
		}
		if ok {
			return nameOf(ctx, s.db, account)
		}
	}
	return "", errNamed
}

// rename stores the name a player typed.
func (s *Server) rename(ctx context.Context, account, name string) error {
	name = strings.Join(strings.Fields(name), " ")
	if n := utf8.RuneCountInString(name); n < 1 || n > 24 || !utf8.ValidString(name) {
		return errName
	}
	for _, r := range name {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) && !unicode.IsMark(r) && !strings.ContainsRune(" -_.'", r) {
			return errName
		}
	}
	ok, err := s.claimName(ctx, account, name, true)
	if err == nil && !ok {
		err = errNamed
	}
	return err
}

// claimName reports false if another account holds the name in any letter case.
func (s *Server) claimName(ctx context.Context, account, name string, replace bool) (bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if !replace {
		if old, err := nameOf(ctx, tx, account); err != nil || old != "" {
			return old != "", err
		}
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM names WHERE account=?", account); err != nil {
		return false, err
	}
	res, err := tx.ExecContext(ctx, "INSERT INTO names(key,account) VALUES(?,?) ON CONFLICT DO NOTHING", nameKey(name), account)
	if err != nil {
		return false, err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return false, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO players(account,name) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET name=excluded.name", account, name); err != nil {
		return false, err
	}
	return true, tx.Commit()
}
