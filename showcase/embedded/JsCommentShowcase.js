// A comment immediately before a template names its language.
const report = /*sql*/ `
  SELECT region, COUNT(*) AS users
  FROM accounts
  WHERE plan = 'team'
  GROUP BY region
`;

// The long form directive works before any literal form.
// language=sql
const recent = 'SELECT id, email FROM accounts ORDER BY created_at DESC LIMIT 10';

// A comment that is not immediately before the literal does nothing.
const untouched = /*sql*/ 42;
const label = 'SELECT is not highlighted here';

export { report, recent, untouched, label };
