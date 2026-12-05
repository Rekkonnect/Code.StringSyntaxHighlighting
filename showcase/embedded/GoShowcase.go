package showcase

import (
	"context"
	"database/sql"
)

// DirectiveQuery is denoted by the directive comment immediately before it, and
// its raw form keeps the SQL exactly as written.
//
// language=SQL
const DirectiveQuery = `SELECT o.id, o.total, c.name
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
WHERE o.total > 100
  AND c.active = TRUE
ORDER BY o.total DESC;`

// QueryRowExample passes the query as argument 0.
func QueryRowExample(db *sql.DB, id int) {
	db.QueryRow("SELECT id, name FROM users WHERE id = $1", id)
}

// QueryContextExample takes the context first, so the query is argument 1.
func QueryContextExample(ctx context.Context, db *sql.DB, id int) {
	db.QueryContext(ctx, "SELECT id FROM users WHERE id = $1", id)
}

// ExecExample and PrepareExample are the other database/sql entry points.
func ExecExample(db *sql.DB) {
	db.Exec("DELETE FROM sessions WHERE expires_at < NOW()")
}

func PrepareExample(db *sql.DB) {
	stmt, err := db.Prepare("UPDATE users SET last_seen = NOW() WHERE id = $1")
	if err != nil {
		return
	}
	defer stmt.Close()
}
