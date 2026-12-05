// DirectiveQuery is denoted by the directive comment immediately before it, and
// the raw form keeps the SQL exactly as written, quotes included.
//
// language=sql
const DIRECTIVE_QUERY: &str = r#"SELECT o.id, o.total, c.name
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
WHERE o.total > 100
  AND c.active = TRUE
ORDER BY o.total DESC;"#;

// The sqlx functions take the query as argument 0.
fn sqlx_examples() {
    let _ = sqlx::query("SELECT id, name FROM users WHERE id = $1");
    let _ = sqlx::query_as("SELECT id, name FROM users");
    let _ = sqlx::query_scalar("SELECT id FROM users");
}

// The sqlx macros take a literal as argument 0.
fn macro_examples() {
    let _ = query!("SELECT id, name FROM users WHERE id = $1");
    let _ = query_as!("SELECT id, name FROM users");
    let _ = query_scalar!("SELECT id FROM users");
}

// rusqlite execute and prepare take the statement as argument 0.
fn rusqlite_examples(conn: &rusqlite::Connection, name: &str) {
    conn.execute("INSERT INTO users (name) VALUES (?1)", [name]);
    conn.prepare("SELECT * FROM users WHERE id = ?1");
}
