import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shippedHosts } from '../../src/hosts';
import { analyzeHostText } from '../../src/denotation';
import { goHost } from '../../src/hosts/go';
import { TreeSitterRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

/** A runtime with no grammars: SQL is a hand-written colorizer, so the pipeline never needs one. */
function runtime(): TreeSitterRuntime {
  return {
    ready: false,
    error: 'not used',
    root: '.',
    failed: new Set<string>(),
    loadGrammar: async () => undefined,
    grammar: () => undefined,
    parse: () => undefined,
    compileQuery: () => undefined,
    runQuery: () => [],
  };
}

const analyze = (text: string) =>
  analyzeHostText(text, {
    host: goHost,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });

const one = (text: string, needle: string) => {
  const index = text.indexOf(needle);
  assert.ok(index >= 0, `"${needle}" is in the fixture`);
  return goHost.findLiterals(text).find((literal) => literal.content === needle);
};

test('go host ships with the database/sql call-site table', () => {
  assert.equal(goHost.shipped, true);
  assert.deepEqual(
    goHost.callSites,
    [
      { callee: 'Query', argument: 0, target: 'sql' },
      { callee: 'QueryRow', argument: 0, target: 'sql' },
      { callee: 'Exec', argument: 0, target: 'sql' },
      { callee: 'Prepare', argument: 0, target: 'sql' },
      { callee: 'QueryContext', argument: 1, target: 'sql' },
      { callee: 'QueryRowContext', argument: 1, target: 'sql' },
      { callee: 'ExecContext', argument: 1, target: 'sql' },
      { callee: 'PrepareContext', argument: 1, target: 'sql' },
    ],
  );
});

test('an interpreted literal keeps its content, extent and dialect', () => {
  const text = 'var s = "select 1";';
  const literals = goHost.findLiterals(text);
  assert.equal(literals.length, 1);
  const literal = literals[0];
  assert.equal(literal.start, 8);
  assert.equal(literal.end, 18);
  assert.equal(literal.contentStart, 9);
  assert.equal(literal.contentEnd, 17);
  assert.equal(literal.content, 'select 1');
  assert.equal(literal.dialect, 'go-interpreted');
  assert.equal(literal.multiLine, false);
  assert.deepEqual(literal.holes, []);
  assert.equal(literal.callee, undefined);
});

test('an interpreted literal decodes escapes with the go-interpreted dialect', () => {
  const text = 'var q = "select \\n from t";';
  const literal = one(text, 'select \\n from t');
  assert.ok(literal);
  assert.equal(literal.dialect, 'go-interpreted');
  const value = buildValue({
    content: literal.content,
    contentStart: literal.contentStart,
    dialect: literal.dialect,
    holes: literal.holes,
  });
  assert.equal(value.text, 'select \n from t');
});

test('a raw literal has no escapes and may span lines', () => {
  const text = 'var q = `select "a" from t\nwhere x = 1`;';
  const literal = one(text, 'select "a" from t\nwhere x = 1');
  assert.ok(literal);
  assert.equal(literal.dialect, 'none');
  assert.equal(literal.multiLine, true);
  const value = buildValue({
    content: literal.content,
    contentStart: literal.contentStart,
    dialect: literal.dialect,
    holes: literal.holes,
  });
  assert.equal(value.text, 'select "a" from t\nwhere x = 1');
});

test('a rune literal is not a string literal', () => {
  const text = "var c = 'x';\nvar s = \"select 1\";";
  const literals = goHost.findLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 1');
});

test('a string inside a comment is not a literal', () => {
  const text = '// "SELECT 1"\nvar s = "select 1";';
  const literals = goHost.findLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 1');
});

test('a directive comment denotes the literal', async () => {
  const text = '// language=SQL\nvar q = "select 1";';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.target.kind, 'comment-directive');
  assert.equal(result.target.syntax, 'SQL');
});

test('a directive comment with a lowercase id is read as written', async () => {
  const text = '// language=sql\nvar q = "select 1";';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].target.syntax, 'sql');
});

test('a directive separated from the literal by code is not a denotation', async () => {
  const text = '// language=SQL\nvar x = 1;\nvar q = "select 1";';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site on a database/sql method denotes the query', async () => {
  const text = 'db.QueryRow("SELECT id FROM users WHERE id = $1")';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'call-site');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
  assert.equal(result.target.kind, 'call-site');
});

test('each database/sql method at argument 0 is a query site', async () => {
  const calls = ['Query', 'QueryRow', 'Exec', 'Prepare'];
  for (const callee of calls) {
    const analysis = await analyze(`db.${callee}("select 1")`);
    assert.equal(analysis.candidateCount, 1, `${callee} is a query site`);
    assert.equal(analysis.literals[0].reason, 'call-site', `${callee} is a query site`);
  }
});

test('the *Context variants take the query at argument 1', async () => {
  const calls = ['QueryContext', 'QueryRowContext', 'ExecContext', 'PrepareContext'];
  for (const callee of calls) {
    const analysis = await analyze(`db.${callee}(ctx, "select 1")`);
    assert.equal(analysis.candidateCount, 1, `${callee} takes the query at argument 1`);
    assert.equal(analysis.literals[0].reason, 'call-site', `${callee} takes the query at argument 1`);
  }
});

test('a *Context variant with the query at argument 0 is not a query site', async () => {
  const analysis = await analyze('db.QueryContext("select 1", ctx)');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site whose content fails the SQL gate is not a denotation', async () => {
  const analysis = await analyze('db.QueryRow("explain select 1")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site on an unrelated callee is not a denotation', async () => {
  const analysis = await analyze('fmt.Println("SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a literal that is not a direct call argument is not a query site', async () => {
  const analysis = await analyze('db.QueryRow(x + "SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a database/sql method does not denote a literal at another argument index', async () => {
  const cases: Array<[string, string]> = [
    ['db.Query(x, "select 1")', 'select 1'],
    ['db.QueryRow(x, "select 1")', 'select 1'],
    ['db.Exec(x, "delete from t")', 'delete from t'],
    ['db.Prepare(x, "select 1")', 'select 1'],
    ['db.QueryContext("select 1", ctx)', 'select 1'],
    ['db.QueryRowContext("select 1", ctx)', 'select 1'],
    ['db.ExecContext("delete from t", ctx)', 'delete from t'],
    ['db.PrepareContext("select 1", ctx)', 'select 1'],
  ];
  for (const [text, content] of cases) {
    const analysis = await analyze(text);
    assert.equal(analysis.candidateCount, 0, `${content} at the wrong index is not a query site`);
  }
});

test('a call site is skipped when inferFromCallSites is off', async () => {
  const text = 'db.QueryRow("select 1")';
  const analysis = await analyzeHostText(text, {
    host: goHost,
    enabledSyntaxes: [],
    inferFromCallSites: false,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('the pipeline maps highlighted spans back to source ranges', async () => {
  const text = '// language=SQL\nvar q = "SELECT * FROM t";';
  const analysis = await analyze(text);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');

  const select = text.indexOf('SELECT');
  const from = text.indexOf('FROM');
  assert.ok(result.spans.some((span) => span.start === select && span.end === select + 6), 'SELECT is on its source characters');
  assert.ok(result.spans.some((span) => span.start === from && span.end === from + 4), 'FROM is on its source characters');
});

test('an escaped newline inside a literal lands on the real source characters', async () => {
  const text = '// language=SQL\nvar q = "select *\\nfrom t";';
  const analysis = await analyze(text);
  const result = analysis.literals[0];
  const from = text.indexOf('from');
  assert.ok(result.spans.some((span) => span.start === from && span.end === from + 4), 'FROM is on the source characters');

  const escapeStart = text.indexOf('\\n');
  assert.ok(
    !result.spans.some((span) => span.start < escapeStart + 2 && span.end > escapeStart),
    `no span may cover the escaped newline: ${JSON.stringify(result.spans)}`,
  );
});

test('a raw multi-line literal carries the inlay hint offset', async () => {
  const text = '// language=SQL\nvar q = `SELECT a\nFROM b`;';
  const analysis = await analyze(text);
  const result = analysis.literals[0];
  assert.equal(result.hintOffset, text.indexOf('SELECT a'));
});

test('a single-line literal carries no inlay hint offset', async () => {
  const text = '// language=SQL\nvar q = "SELECT a FROM b";';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].hintOffset, undefined);
});

test('a denotation naming an unknown target is reported as unsupported', async () => {
  const text = '// language=klingon\nvar q = "SELECT a FROM b";';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'klingon');
});

test('the go host is exposed by the registry as shipped', () => {
  assert.ok(shippedHosts.some((host) => host.id === 'go'));
});
