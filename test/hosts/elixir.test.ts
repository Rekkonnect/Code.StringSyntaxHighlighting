import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText } from '../../src/denotation';
import { findElixirLiterals, elixirHost } from '../../src/hosts/elixir';
import { shippedHosts } from '../../src/hosts';
import { TreeSitterRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

/** A runtime with no grammars: SQL is a hand-written colorizer. */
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

function analyze(text: string, inferFromCallSites = true) {
  return analyzeHostText(text, {
    host: elixirHost,
    enabledSyntaxes: [],
    inferFromCallSites,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
}

function covered(text: string, spans: readonly { start: number; end: number }[]): string[] {
  return spans.map((span) => text.slice(span.start, span.end));
}

function valueOf(literal: ReturnType<typeof findElixirLiterals>[number]) {
  return buildValue({
    content: literal.content,
    contentStart: literal.contentStart,
    dialect: literal.dialect,
    holes: literal.holes,
  });
}

/** The literal whose content is exactly `needle`. */
function one(text: string, needle: string) {
  const literal = findElixirLiterals(text).find((item) => item.content === needle);
  assert.ok(literal, `no literal with content ${JSON.stringify(needle)}`);
  return literal;
}

test('the host is shipped with its call-site table', () => {
  assert.equal(elixirHost.shipped, true);
  assert.deepEqual(
    elixirHost.callSites.map((rule) => `${rule.callee}:${rule.argument}:${rule.target}`),
    [
      'Ecto.Adapters.SQL.query:1:sql',
      'Ecto.Adapters.SQL.query!:1:sql',
      'Ecto.Adapters.SQL.stream:1:sql',
      'Ecto.Adapters.SQL.query_many:1:sql',
      'Repo.query:0:sql',
    ],
  );
});

test('a double-quoted literal keeps its content, extent, offsets and dialect', () => {
  const text = 'a = "select 1"';
  const [literal] = findElixirLiterals(text);
  assert.equal(literal.start, 4);
  assert.equal(literal.end, 14);
  assert.equal(literal.contentStart, 5);
  assert.equal(literal.contentEnd, 13);
  assert.equal(literal.content, 'select 1');
  assert.equal(literal.dialect, 'elixir');
  assert.equal(literal.multiLine, false);
  assert.deepEqual(literal.holes, []);
  assert.equal(literal.heredoc, undefined);
  assert.equal(literal.callee, undefined);
});

test('escapes decode with the elixir dialect', () => {
  const text = 'q = "select \\n from t"';
  const literal = one(text, 'select \\n from t');
  assert.equal(literal.dialect, 'elixir');
  assert.equal(valueOf(literal).text, 'select \n from t');
});

test('interpolation holes are exposed with their source offsets', () => {
  const text = 'q = "select * from #{table} where id = #{row.id}"';
  const literal = one(text, 'select * from #{table} where id = #{row.id}');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['#{table}', '#{row.id}'],
  );
  const value = valueOf(literal);
  assert.equal(value.text.length, literal.content.length);
  assert.ok(!value.text.includes('table'), value.text);
  assert.ok(!value.text.includes('row'), value.text);
});

test('an escaped interpolation is not a hole', () => {
  const literal = one('q = "select \\#{not_a_hole}"', 'select \\#{not_a_hole}');
  assert.deepEqual(literal.holes, []);
});

test('a quote inside a comment is not a literal', () => {
  const text = '# q = "select 1"\nq = "select 2"';
  const literals = findElixirLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 2');
});

test('a hash inside a literal is not a comment', () => {
  assert.equal(findElixirLiterals('q = "select # not a comment"').length, 1);
});

test('an unterminated single-line literal is not reported', () => {
  assert.deepEqual(findElixirLiterals('q = "select 1'), []);
});

test('a heredoc keeps its raw body and is multi-line', () => {
  const text = 'q = """\nSELECT *\nFROM t\n  """';
  const literal = one(text, '\nSELECT *\nFROM t\n  ');
  assert.equal(literal.start, text.indexOf('"""'));
  assert.equal(literal.contentStart, text.indexOf('"""') + 3);
  assert.equal(literal.end, text.length);
  assert.equal(literal.dialect, 'elixir');
  assert.equal(literal.multiLine, true);
  assert.equal(literal.heredoc, undefined);
  assert.equal(valueOf(literal).text, '\nSELECT *\nFROM t\n  ');
});

test('a heredoc exposes interpolation holes', () => {
  const text = 'q = """\nSELECT * FROM #{table}\n"""\n';
  const literal = one(text, '\nSELECT * FROM #{table}\n');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['#{table}'],
  );
});

test('a lowercase sigil interpolates and decodes escapes', () => {
  const text = 'q = ~s(select * from #{table} where x = \\n)';
  const literal = one(text, 'select * from #{table} where x = \\n');
  assert.equal(literal.dialect, 'elixir');
  assert.equal(literal.multiLine, false);
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['#{table}'],
  );
  assert.equal(valueOf(literal).text, `select * from ${' '.repeat(8)} where x = \n`);
});

test('an uppercase sigil has no interpolation and no escapes', () => {
  const text = 'q = ~S(SELECT * FROM #{table} WHERE x = \\n)';
  const literal = one(text, 'SELECT * FROM #{table} WHERE x = \\n');
  assert.equal(literal.dialect, 'none');
  assert.deepEqual(literal.holes, []);
  assert.equal(valueOf(literal).text, 'SELECT * FROM #{table} WHERE x = \\n');
});

test('sigil delimiters pair and nest', () => {
  const cases: Array<[string, string]> = [
    ['~s[a b]', 'a b'],
    ['~s{a b}', 'a b'],
    ['~s<a b>', 'a b'],
    ['~s|a b|', 'a b'],
    ["~s'a b'", 'a b'],
    ['~s"a b"', 'a b'],
    ['~s/a b/', 'a b'],
    ['~s(foo (bar) baz)', 'foo (bar) baz'],
  ];
  for (const [text, content] of cases) {
    assert.equal(one(text, content).content, content, text);
  }
});

test('a heredoc sigil is read as one literal', () => {
  const text = 'q = ~SQL"""SELECT * FROM t"""';
  const literal = one(text, 'SELECT * FROM t');
  assert.equal(literal.start, text.indexOf('~'));
  assert.equal(literal.dialect, 'none');
  assert.equal(literal.multiLine, true);
});

test('a SQL sigil denotes sql, case-insensitively', async () => {
  for (const source of ['~SQL(SELECT * FROM t)', '~sql(SELECT * FROM t)']) {
    const analysis = await analyze(`q = ${source}`);
    assert.equal(analysis.candidateCount, 1, source);
    assert.equal(analysis.literals[0].reason, 'tagged-template', source);
    assert.equal(analysis.literals[0].syntax, 'sql', source);
    assert.equal(analysis.literals[0].colorizer, 'sql', source);
  }
});

test('a non-SQL sigil does not denote', async () => {
  for (const source of ['~s(x)', '~S(x)', '~r(x)', '~w(x)']) {
    const analysis = await analyze(`q = ${source}`);
    assert.equal(analysis.candidateCount, 0, source);
    assert.deepEqual(analysis.literals, [], source);
  }
});

test('a language directive on the line above denotes the literal', async () => {
  const text = '# language=sql\nq = "SELECT * FROM t"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
  assert.ok(covered(text, result.spans).includes('SELECT'));
  assert.ok(covered(text, result.spans).includes('FROM'));
});

test('a lang directive with prefix and suffix parameters still denotes', async () => {
  const analysis = await analyze('# lang=sql prefix=-- suffix=;\nq = "SELECT 1"');
  assert.equal(analysis.literals[0]?.reason, 'comment-directive');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('a directive separated from the literal by code does not denote it', async () => {
  const analysis = await analyze('# language=sql\nx = 1\nq = "SELECT 1"');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('each Ecto.Adapters.SQL entry point takes the SQL at argument 1', async () => {
  const callees = ['query', 'query!', 'stream', 'query_many'];
  for (const callee of callees) {
    const text = `Ecto.Adapters.SQL.${callee}(MyApp.Repo, "SELECT * FROM t")`;
    const analysis = await analyze(text);
    assert.equal(analysis.candidateCount, 1, callee);
    assert.equal(analysis.literals[0].reason, 'call-site', callee);
    assert.equal(analysis.literals[0].syntax, 'sql', callee);
    assert.ok(covered(text, analysis.literals[0].spans).includes('SELECT'), callee);
  }
});

test('Repo.query takes the SQL at argument 0', async () => {
  for (const text of ['Repo.query("SELECT * FROM t")', 'MyApp.Repo.query("SELECT * FROM t")']) {
    const analysis = await analyze(text);
    assert.equal(analysis.candidateCount, 1, text);
    assert.equal(analysis.literals[0].reason, 'call-site', text);
    assert.equal(analysis.literals[0].syntax, 'sql', text);
  }
});

test('a receiver that does not end in Repo is not a query site', async () => {
  const analysis = await analyze('Foo.query("SELECT * FROM t")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a Repo method that is not query is not a query site', async () => {
  const analysis = await analyze('MyApp.Repo.all("SELECT * FROM t")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('an Ecto entry point does not take the SQL at argument 0', async () => {
  const analysis = await analyze('Ecto.Adapters.SQL.query("SELECT * FROM t")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('Repo.query does not take the SQL at argument 1', async () => {
  const analysis = await analyze('Repo.query(opts, "SELECT * FROM t")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site whose content fails the SQL gate is not a denotation', async () => {
  const cases = [
    'Ecto.Adapters.SQL.query(repo, "not a query")',
    'Ecto.Adapters.SQL.query!(repo, "explain select 1")',
    'Ecto.Adapters.SQL.stream(repo, "values (?)")',
    'Ecto.Adapters.SQL.query_many(repo, "users")',
    'Repo.query("users")',
  ];
  for (const text of cases) {
    const analysis = await analyze(text);
    assert.equal(analysis.candidateCount, 0, text);
    assert.deepEqual(analysis.literals, [], text);
  }
});

test('a call site does not apply to an interpolated literal', async () => {
  const analysis = await analyze('Repo.query("SELECT * FROM #{table}")');
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a call site is skipped when inferFromCallSites is off', async () => {
  const analysis = await analyze('Repo.query("SELECT 1")', false);
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('the pipeline maps highlighted spans back to source ranges', async () => {
  const text = '# language=sql\nq = "SELECT * FROM t"';
  const analysis = await analyze(text);
  const result = analysis.literals[0];
  const select = text.indexOf('SELECT');
  const from = text.indexOf('FROM');
  assert.ok(result.spans.some((span) => span.start === select && span.end === select + 6));
  assert.ok(result.spans.some((span) => span.start === from && span.end === from + 4));
});

test('a heredoc carries the inlay hint offset, a single-line literal does not', async () => {
  const text = '# language=sql\nq = """SELECT a\nFROM b"""';
  const heredoc = await analyze(text);
  assert.equal(heredoc.literals[0].hintOffset, text.indexOf('SELECT a'));

  const single = await analyze('# language=sql\nq = "SELECT a FROM b"');
  assert.equal(single.literals[0].hintOffset, undefined);
});

test('a denotation naming an unknown target is reported as unsupported', async () => {
  const analysis = await analyze('# language=klingon\nq = "SELECT a FROM b"');
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'klingon');
});

test('the elixir host is exposed by the registry as shipped', () => {
  assert.ok(shippedHosts.some((host) => host.id === 'elixir'));
});
