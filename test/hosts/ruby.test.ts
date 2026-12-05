import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText } from '../../src/denotation';
import { findRubyLiterals, rubyHost } from '../../src/hosts/ruby';
import { TreeSitterRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

/** A runtime with no grammars: `sql` is a hand-written colorizer. */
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
    host: rubyHost,
    enabledSyntaxes: [],
    inferFromCallSites,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
}

function covered(text: string, spans: readonly { start: number; end: number }[]): string[] {
  return spans.map((span) => text.slice(span.start, span.end));
}

function valueOf(literal: ReturnType<typeof findRubyLiterals>[number]) {
  return buildValue({
    content: literal.content,
    contentStart: literal.contentStart,
    dialect: literal.dialect,
    holes: literal.holes,
  });
}

test('the host is shipped with its call-site table', () => {
  assert.equal(rubyHost.shipped, true);
  assert.deepEqual(
    rubyHost.callSites.map((rule) => `${rule.callee}:${rule.argument}:${rule.target}`),
    ['find_by_sql:0:sql', 'count_by_sql:0:sql', 'execute:0:sql'],
  );
});

test('single-quoted literals use the ruby-single dialect and have no holes', () => {
  const text = "q = 'SELECT * FROM t'";
  const literal = findRubyLiterals(text)[0];
  assert.equal(literal.dialect, 'ruby-single');
  assert.equal(literal.content, 'SELECT * FROM t');
  assert.equal(literal.start, text.indexOf("'"));
  assert.equal(literal.end, text.length);
  assert.deepEqual(literal.holes, []);
});

test('double-quoted literals decode escapes and expose #{} holes', () => {
  const text = 'q = "SELECT * FROM #{table} WHERE id = #{row.id}"';
  const literal = findRubyLiterals(text)[0];
  assert.equal(literal.dialect, 'ruby-double');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['#{table}', '#{row.id}'],
  );

  const value = valueOf(literal);
  assert.ok(value.text.includes('SELECT'), value.text);
  assert.ok(!value.text.includes('table'), value.text);
  assert.equal(value.text.length, literal.content.length);

  const escaped = findRubyLiterals('q = "SELECT \\n FROM t"')[0];
  assert.equal(valueOf(escaped).text, 'SELECT \n FROM t');
});

test('an escaped interpolation is not a hole', () => {
  const literal = findRubyLiterals('q = "SELECT \\#{not} FROM t"')[0];
  assert.deepEqual(literal.holes, []);
});

test('%q uses single-quote semantics and %Q interpolates', () => {
  const single = findRubyLiterals("q = %q(SELECT 'x' FROM t)")[0];
  assert.equal(single.dialect, 'ruby-single');
  assert.equal(single.content, "SELECT 'x' FROM t");
  assert.deepEqual(single.holes, []);

  const double = findRubyLiterals('q = %Q(SELECT * FROM #{table})')[0];
  assert.equal(double.dialect, 'ruby-double');
  assert.deepEqual(
    double.holes.map((hole) => 'q = %Q(SELECT * FROM #{table})'.slice(hole.start, hole.end)),
    ['#{table}'],
  );
});

test('%() is a double-quoted literal', () => {
  const literal = findRubyLiterals('q = %(SELECT * FROM t)')[0];
  assert.equal(literal.dialect, 'ruby-double');
  assert.equal(literal.content, 'SELECT * FROM t');
});

test('paired %-delimiters nest and other delimiters close on themselves', () => {
  const nested = findRubyLiterals('q = %q{a { b } c}')[0];
  assert.equal(nested.content, 'a { b } c');

  const bracketed = findRubyLiterals('q = %Q[SELECT #{x} FROM t]')[0];
  assert.equal(bracketed.content, 'SELECT #{x} FROM t');

  const barred = findRubyLiterals('q = %q|SELECT 1|')[0];
  assert.equal(barred.content, 'SELECT 1');
});

test('a heredoc body is read from the lines after its opener', () => {
  const text = 'q = <<~SQL\nSELECT *\nFROM t\nSQL\n';
  const literal = findRubyLiterals(text)[0];
  assert.equal(literal.heredoc, 'SQL');
  assert.equal(literal.multiLine, true);
  assert.equal(literal.content, 'SELECT *\nFROM t\n');
  assert.equal(literal.contentStart, text.indexOf('\n') + 1);
  assert.equal(literal.end, text.lastIndexOf('SQL') + 'SQL'.length);
  assert.equal(literal.dialect, 'ruby-double');
});

test('<<-ID and <<~ID accept an indented terminator', () => {
  for (const marker of ['<<-SQL', '<<~SQL']) {
    const text = `q = ${marker}\n  SELECT *\n  SQL\n`;
    const literal = findRubyLiterals(text)[0];
    assert.equal(literal.heredoc, 'SQL', marker);
    assert.equal(literal.content, '  SELECT *\n', marker);
  }
});

test('<<ID requires its terminator at column zero', () => {
  const text = 'q = <<SQL\nSELECT *\n  SQL\nSQL\n';
  const literal = findRubyLiterals(text)[0];
  assert.equal(literal.content, 'SELECT *\n  SQL\n');
  assert.equal(literal.end, text.lastIndexOf('SQL') + 3);
});

test('two heredocs on one line take the following bodies in order', () => {
  const text = 'run(<<~A, <<~B)\nSELECT 1\nA\nSELECT 2\nB\n';
  const literals = findRubyLiterals(text);
  assert.deepEqual(
    literals.map((literal) => literal.heredoc),
    ['A', 'B'],
  );
  assert.deepEqual(
    literals.map((literal) => literal.content),
    ['SELECT 1\n', 'SELECT 2\n'],
  );
});

test('a shift operator is not a heredoc', () => {
  assert.deepEqual(findRubyLiterals('x = a << b'), []);
  assert.deepEqual(findRubyLiterals('x = a<<b'), []);
});

test('other %-literals do not produce host literals', () => {
  assert.deepEqual(findRubyLiterals('words = %w["select" "from"]'), []);
  assert.deepEqual(findRubyLiterals('pattern = %r{"select"}'), []);
});

test('a quote inside a comment is not a literal', () => {
  const text = '# q = "SELECT 1"\nq = "SELECT 2"';
  const literals = findRubyLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'SELECT 2');
});

test('a hash inside a literal is not a comment', () => {
  assert.equal(findRubyLiterals('q = "SELECT # not a comment"').length, 1);
});

test('a language directive on the line above denotes the literal', async () => {
  const text = '# language=sql\nq = "SELECT * FROM t"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');

  const spans = covered(text, result.spans);
  assert.ok(spans.includes('SELECT'), JSON.stringify(spans));
  assert.ok(spans.includes('FROM'), JSON.stringify(spans));
});

test('a directive separated from the literal by code does not denote it', async () => {
  const text = '# language=sql\nx = 1\nq = "SELECT 1"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 0);
});

test('an upper-case heredoc identifier denotes its target', async () => {
  const text = 'q = <<~SQL\nSELECT *\nFROM t\nSQL\n';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'heredoc');
  assert.equal(result.target.kind, 'heredoc');
  assert.equal(result.target.name, 'SQL');
  assert.equal(result.syntax, 'sql');
  // <<~SQL names sql, so the hint is hidden (see test/hints.test.ts).
  assert.equal(result.hintOffset, undefined);

  const spans = covered(text, result.spans);
  assert.ok(spans.includes('SELECT'), JSON.stringify(spans));
  assert.ok(spans.includes('FROM'), JSON.stringify(spans));
});

test('a lower-case heredoc identifier denotes its target', async () => {
  const text = 'q = <<~sql\nSELECT *\nFROM t\nsql\n';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'heredoc');
  assert.equal(result.target.kind, 'heredoc');
  assert.equal(result.target.name, 'sql');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
  assert.ok(covered(text, result.spans).includes('SELECT'));
});

test('a heredoc identifier that names no target is not highlighted', async () => {
  const text = 'q = <<~NOTSQL\nSELECT 1\nNOTSQL\n';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'NOTSQL');
  assert.deepEqual(analysis.literals[0].spans, []);
});

test('a lower-case heredoc identifier that names no target is not highlighted', async () => {
  const text = 'q = <<~notsql\nSELECT 1\nnotsql\n';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.deepEqual(analysis.literals[0].spans, []);
});

test('find_by_sql is a call site for argument 0, with or without parentheses', async () => {
  for (const text of [
    'User.find_by_sql("SELECT * FROM users")',
    'User.find_by_sql "SELECT * FROM users"',
  ]) {
    const analysis = await analyze(text);
    assert.equal(analysis.candidateCount, 1, text);
    assert.equal(analysis.literals[0].reason, 'call-site', text);
    assert.equal(analysis.literals[0].syntax, 'sql', text);
    assert.ok(covered(text, analysis.literals[0].spans).includes('SELECT'), text);
  }
});

test('count_by_sql is a call site for argument 0', async () => {
  const text = 'User.count_by_sql("SELECT COUNT(*) FROM users")';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0]?.reason, 'call-site');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('execute is a call site for argument 0 when the SQL gate accepts', async () => {
  const text = 'connection.execute("DELETE FROM users")';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0]?.reason, 'call-site');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('find_by_sql does not apply when the content gate rejects the value', async () => {
  const analysis = await analyze('User.find_by_sql("users")');
  assert.equal(analysis.candidateCount, 0);
});

test('count_by_sql does not apply when the first word is not a SQL verb', async () => {
  const analysis = await analyze('User.count_by_sql("count users")');
  assert.equal(analysis.candidateCount, 0);
});

test('execute does not apply when the content gate rejects the value', async () => {
  const analysis = await analyze('connection.execute("not a query")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site does not apply to an interpolated literal', async () => {
  const analysis = await analyze('connection.execute("SELECT * FROM #{table}")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site does not apply to an unknown callee', async () => {
  const analysis = await analyze('run("SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site does not apply to a later argument', async () => {
  const analysis = await analyze('connection.execute(1, "SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site is skipped when inferFromCallSites is off', async () => {
  const analysis = await analyze('connection.execute("SELECT 1")', false);
  assert.equal(analysis.candidateCount, 0);
});

test('a <<~SQL heredoc names sql, so its hint is hidden', async () => {
  const text = 'q = <<~SQL\nSELECT 1\nSQL\n';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].hintOffset, undefined);
});

test('a single-line literal carries no inlay hint offset', async () => {
  const text = '# language=sql\nq = "SELECT 1"';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].hintOffset, undefined);
});
