// Tagged templates: the tag names the embedded language.
import { sql } from './database.js';

export async function findActiveUsers(db, region) {
  const rows = await db.query(sql`
    SELECT id, email, created_at
    FROM users
    WHERE active = TRUE
      AND region = 'eu-west'
    ORDER BY created_at DESC
    LIMIT 50
  `);

  return rows.map((row) => ({ ...row, region }));
}

export async function countByPlan(db) {
  const [{ total }] = await db.query(sql`SELECT COUNT(*) AS total FROM users`);
  return total;
}
