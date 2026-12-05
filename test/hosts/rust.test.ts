import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shippedHosts } from '../../src/hosts';
import { analyzeHostText } from '../../src/denotation';
import { rustHost } from '../../src/hosts/rust';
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
    host: rustHost,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });

const one = (text: string, needle: string) => {
  const index = text.indexOf(needle);
  assert.ok(index >= 0, `"${needle}" is in the fixture`);
  return rustHost.findLiterals(text).find((literal) => literal.content === needle);
};

test('the rust host ships with the query call-site table', () => {
  assert.equal(rustHost.shipped, true);
  assert.deepEqual(
    rustHost.callSites,
    [
      { callee: 'query', argument: 0, target: 'sql' },
      { callee: 'query_as', argument: 0, target: 'sql' },
      { callee: 'query_scalar', argument: 0, target: 'sql' },
      { callee: 'execute', argument: 0, target: 'sql' },
      { callee: 'prepare', argument: 0, target: 'sql' },
    ],
  );
});

test('an interpreted literal keeps its content, extent and dialect', () => {
  const text = 'let s = "select 1";';
  const literals = rustHost.findLiterals(text);
  assert.equal(literals.length, 1);
  const literal = literals[0];
  assert.equal(literal.start, 8);
  assert.equal(literal.end, 18);
  assert.equal(literal.contentStart, 9);
  assert.equal(literal.contentEnd, 17);
  assert.equal(literal.content, 'select 1');
  assert.equal(literal.dialect, 'rust');
  assert.equal(literal.multiLine, false);
});

test('an interpreted literal decodes escapes with the rust dialect', () => {
  const text = 'let q = "select \\n from t";';
  const literal = one(text, 'select \\n from t');
  assert.ok(literal);
  const value = buildValue({
    content: literal.content,
    contentStart: literal.contentStart,
    dialect: literal.dialect,
    holes: literal.holes,
  });
  assert.equal(value.text, 'select \n from t');
});

test('an r"..." literal is a raw literal', () => {
  const text = 'let q = r"select 1";';
  const literal = one(text, 'select 1');
  assert.ok(literal);
  assert.equal(literal.dialect, 'none');
  assert.equal(literal.multiLine, false);
});

test('a raw literal with one hash keeps a quote inside', () => {
  const text = 'let q = r#"select "x" from t"#;';
  const literal = one(text, 'select "x" from t');
  assert.ok(literal);
  assert.equal(literal.dialect, 'none');
  assert.equal(literal.content, 'select "x" from t');
});

test('a raw literal with any number of hashes closes on the same number', () => {
  const cases: Array<[string, string]> = [
    ['let q = r"select 1";', 'select 1'],
    ['let q = r#"select "x" from t"#;', 'select "x" from t'],
    ['let q = r##"select "# from t"##;', 'select "# from t'],
    ['let q = r###"select "## from t"###;', 'select "## from t'],
  ];
  for (const [text, content] of cases) {
    const literal = one(text, content);
    assert.ok(literal, `the raw literal with content ${JSON.stringify(content)} is found`);
    assert.equal(literal.dialect, 'none');
    assert.equal(literal.content, content);
  }
});

test('a raw literal that is not closed is still reported', () => {
  const literal = one('let q = r#"select 1;', 'select 1;');
  assert.ok(literal);
  assert.equal(literal.content, 'select 1;');
});

test('a char literal and a lifetime are not string literals', () => {
  const text = "let c = 'a';\nlet l = 'static;\nlet s = \"select 1\";";
  const literals = rustHost.findLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 1');
});

test('a string inside a nested block comment is not a literal', () => {
  const text = '/* /* "SELECT 1" */ */\nlet s = "select 1";';
  const literals = rustHost.findLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 1');
});

test('an r-prefixed identifier is not a raw string', () => {
  const text = 'let r#type = "select 1";';
  const literals = rustHost.findLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 1');
});

test('a directive comment denotes the literal', async () => {
  const text = '// language=sql\nlet q = "select 1";';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.target.syntax, 'sql');
});

test('a block directive comment denotes the literal', async () => {
  const text = '/* language=sql */ "select 1"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'comment-directive');
});

test('a directive separated from the literal by code is not a denotation', async () => {
  const text = '// language=sql\nlet x = 1;\nlet q = "select 1";';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a sqlx call site denotes the query', async () => {
  const analysis = await analyze('sqlx::query("SELECT id FROM users")');
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'call-site');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
});

test('a sqlx call site with a generic argument denotes the query', async () => {
  const analysis = await analyze('sqlx::query::<i64>("SELECT id FROM users")');
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'call-site');
});

test('the query_as and query_scalar functions denote the query', async () => {
  for (const callee of ['sqlx::query_as', 'sqlx::query_scalar']) {
    const analysis = await analyze(`${callee}("select 1")`);
    assert.equal(analysis.candidateCount, 1, `${callee} is a query site`);
    assert.equal(analysis.literals[0].reason, 'call-site', `${callee} is a query site`);
  }
});

test('the query macros denote the query', async () => {
  for (const callee of ['query', 'query_as', 'query_scalar']) {
    const analysis = await analyze(`${callee}!("SELECT id FROM users")`);
    assert.equal(analysis.candidateCount, 1, `${callee}! is a query site`);
    assert.equal(analysis.literals[0].reason, 'call-site', `${callee}! is a query site`);
  }
});

test('a rust query callee does not denote a literal at another argument index', async () => {
  const cases: Array<[string, string]> = [
    ['sqlx::query(x, "select 1")', 'select 1'],
    ['sqlx::query_as(x, "select 1")', 'select 1'],
    ['sqlx::query_scalar(x, "select 1")', 'select 1'],
    ['query(x, "select 1")', 'select 1'],
    ['query_as(x, "select 1")', 'select 1'],
    ['query_scalar(x, "select 1")', 'select 1'],
    ['conn.execute(x, "INSERT INTO users (name) VALUES (?)")', 'INSERT INTO users (name) VALUES (?)'],
    ['conn.prepare(x, "select 1")', 'select 1'],
  ];
  for (const [text, content] of cases) {
    const analysis = await analyze(text);
    assert.equal(analysis.candidateCount, 0, `${content} at the wrong index is not a query site`);
  }
});

test('a rusqlite execute call site denotes the statement', async () => {
  const analysis = await analyze('conn.execute("INSERT INTO users (name) VALUES (?)", params![name])');
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'call-site');
});

test('a rusqlite prepare call site denotes the query', async () => {
  const analysis = await analyze('conn.prepare("SELECT * FROM users WHERE id = ?1")');
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'call-site');
});

test('a call site whose content fails the SQL gate is not a denotation', async () => {
  const analysis = await analyze('conn.execute("foo")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a macro whose content fails the SQL gate is not a denotation', async () => {
  const analysis = await analyze('query!("explain select 1")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site on an unrelated callee is not a denotation', async () => {
  const analysis = await analyze('String::from("SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a literal that is not a direct call argument is not a query site', async () => {
  const analysis = await analyze('sqlx::query(format!("SELECT {}", id))');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site is skipped when inferFromCallSites is off', async () => {
  const analysis = await analyzeHostText('sqlx::query("select 1")', {
    host: rustHost,
    enabledSyntaxes: [],
    inferFromCallSites: false,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('the pipeline maps highlighted spans back to source ranges', async () => {
  const text = '// language=sql\nlet q = "SELECT * FROM t";';
  const analysis = await analyze(text);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');

  const select = text.indexOf('SELECT');
  const from = text.indexOf('FROM');
  assert.ok(result.spans.some((span) => span.start === select && span.end === select + 6), 'SELECT is on its source characters');
  assert.ok(result.spans.some((span) => span.start === from && span.end === from + 4), 'FROM is on its source characters');
});

test('a raw multi-line literal carries the inlay hint offset', async () => {
  const text = '// language=sql\nlet q = r#"SELECT a\nFROM b"#;';
  const analysis = await analyze(text);
  const result = analysis.literals[0];
  assert.equal(result.hintOffset, text.indexOf('SELECT a'));
});

test('a single-line literal carries no inlay hint offset', async () => {
  const analysis = await analyze('// language=sql\nlet q = "SELECT a FROM b";');
  assert.equal(analysis.literals[0].hintOffset, undefined);
});

test('a denotation naming an unknown target is reported as unsupported', async () => {
  const analysis = await analyze('// language=klingon\nlet q = "SELECT a FROM b";');
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'klingon');
});

test('the rust host is exposed by the registry as shipped', () => {
  assert.ok(shippedHosts.some((host) => host.id === 'rust'));
});
