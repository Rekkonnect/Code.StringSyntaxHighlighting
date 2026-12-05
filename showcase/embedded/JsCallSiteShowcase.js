// Call sites: a known callee at argument 0 denotes SQL.
import { pool } from './pool.js';

export async function archiveInactiveAccounts() {
  await pool.query(
    "UPDATE accounts SET archived = TRUE WHERE last_seen < NOW() - INTERVAL '90 days'",
  );

  await pool.execute(`
    DELETE FROM sessions
    WHERE expires_at < NOW()
  `);

  // The content gate rejects a literal that does not look like SQL.
  await pool.execute('vacuum the kitchen');
}

export async function loadAccounts() {
  return pool.query('SELECT id, email FROM accounts WHERE archived = FALSE');
}
