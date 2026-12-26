package arena

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"path/filepath"
	"time"
)

// The proxy does not publish this endpoint. Avoid exposing storage details.
func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	var ok int
	if s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM battles)").Scan(&ok) != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// CheckDatabase opens an existing offline restore candidate without running
// migrations. Only counts should reach operator logs.
func CheckDatabase(ctx context.Context, path string) (int, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return 0, err
	}
	u := url.URL{Scheme: "file", Path: abs, RawQuery: "mode=ro"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return 0, err
	}
	defer db.Close()
	return transaction(ctx, db, true, func(tx *sql.Tx) (int, error) {
		var status string
		if err := tx.QueryRowContext(ctx, "PRAGMA quick_check").Scan(&status); err != nil || status != "ok" {
			return 0, errors.New("SQLite integrity check failed")
		}
		var bad int
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)").Scan(&bad); err != nil || bad != 0 {
			return 0, errors.New("foreign key check failed")
		}
		rows, err := tx.QueryContext(ctx, "SELECT id FROM battles")
		if err != nil {
			return 0, err
		}
		defer rows.Close()
		count := 0
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return 0, err
			}
			if _, err := load(ctx, tx, id); err != nil {
				return 0, err
			}
			count++
		}
		return count, rows.Err()
	})
}
