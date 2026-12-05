import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText } from '../../src/denotation';
import { findPythonLiterals, pythonHost } from '../../src/hosts/python';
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
    host: pythonHost,
    enabledSyntaxes: [],
    inferFromCallSites,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
}

function covered(text: string, spans: readonly { start: number; end: number }[]): string[] {
  return spans.map((span) => text.slice(span.start, span.end));
}

function valueOf(literal: ReturnType<typeof findPythonLiterals>[number]) {
  return buildValue({
    content: literal.content,
    contentStart: literal.contentStart,
    dialect: literal.dialect,
    holes: literal.holes,
  });
}

test('the host is shipped with its call-site table', () => {
  assert.equal(pythonHost.shipped, true);
  assert.deepEqual(
    pythonHost.callSites.map((rule) => `${rule.callee}:${rule.argument}:${rule.target}`),
    ['execute:0:sql', 'executemany:0:sql', 'text:0:sql', 'raw:0:sql'],
  );
});

test('single- and double-quoted literals carry their source offsets', () => {
  const text = 'a = "select 1"\nb = \'update t\'';
  const [first, second] = findPythonLiterals(text);

  assert.equal(first.start, text.indexOf('"'));
  assert.equal(first.end, text.indexOf('"') + '"select 1"'.length);
  assert.equal(first.contentStart, text.indexOf('"') + 1);
  assert.equal(first.contentEnd, text.indexOf('"') + 1 + 'select 1'.length);
  assert.equal(first.content, 'select 1');
  assert.equal(first.dialect, 'python');
  assert.equal(first.multiLine, false);
  assert.deepEqual(first.holes, []);

  assert.equal(second.content, 'update t');
  assert.equal(second.dialect, 'python');
  assert.equal(second.multiLine, false);
});

test('escapes are decoded unless the literal is raw', () => {
  const decoded = findPythonLiterals('q = "select \\n from t"')[0];
  assert.equal(valueOf(decoded).text, 'select \n from t');

  const raw = findPythonLiterals('q = r"select \\n from t"')[0];
  assert.equal(raw.dialect, 'none');
  assert.equal(valueOf(raw).text, 'select \\n from t');
});

test('bytes and unicode prefixes keep the python dialect', () => {
  for (const prefix of ['b', 'B', 'u', 'U']) {
    const literal = findPythonLiterals(`q = ${prefix}"select 1"`)[0];
    assert.equal(literal.dialect, 'python', prefix);
    assert.equal(literal.content, 'select 1', prefix);
    assert.equal(literal.start, 4, prefix);
  }
});

test('raw prefixes are case-insensitive and combine with other letters', () => {
  for (const prefix of ['r', 'R', 'rb', 'Rb', 'br', 'fr', 'rF']) {
    const literal = findPythonLiterals(`q = ${prefix}"select \\n"`)[0];
    assert.equal(literal.dialect, 'none', prefix);
    assert.equal(literal.content, 'select \\n', prefix);
  }
});

test('f-strings expose their replacement fields as holes', () => {
  const text = 'q = f"select * from {table} where id = {row[0]}"';
  const literal = findPythonLiterals(text)[0];
  assert.equal(literal.dialect, 'python');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['{table}', '{row[0]}'],
  );

  const value = valueOf(literal);
  assert.ok(value.text.includes('select'), value.text);
  assert.ok(!value.text.includes('table'), value.text);
  assert.ok(!value.text.includes('row'), value.text);
  assert.equal(value.text.length, literal.content.length);
});

test('t-strings expose replacement fields too', () => {
  const text = 'q = t"select * from {table}"';
  const literal = findPythonLiterals(text)[0];
  assert.equal(literal.dialect, 'python');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['{table}'],
  );
});

test('doubled braces in an f-string are not holes', () => {
  const text = 'q = f"select {{literal}} from {table}"';
  const literal = findPythonLiterals(text)[0];
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['{table}'],
  );
});

test('triple-quoted literals are multi-line and keep their newlines', () => {
  const text = 'q = """select *\nfrom t"""';
  const literal = findPythonLiterals(text)[0];
  assert.equal(literal.multiLine, true);
  assert.equal(literal.content, 'select *\nfrom t');
  assert.equal(literal.contentStart, text.indexOf('"""') + 3);
  assert.equal(literal.end, text.length);
});

test('triple single quotes are read as one literal', () => {
  const text = "q = '''select *\nfrom t'''";
  const literal = findPythonLiterals(text)[0];
  assert.equal(literal.multiLine, true);
  assert.equal(literal.content, 'select *\nfrom t');
});

test('a quote inside a comment is not a literal', () => {
  const text = '# q = "select 1"\nq = "select 2"';
  const literals = findPythonLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'select 2');
});

test('a hash inside a literal is not a comment', () => {
  const text = 'q = "select # not a comment"';
  assert.equal(findPythonLiterals(text).length, 1);
});

test('an unterminated single-line literal is not reported', () => {
  assert.deepEqual(findPythonLiterals('q = "select 1'), []);
});

test('a language directive on the line above denotes the literal', async () => {
  const text = '# language=sql\nq = "SELECT * FROM t"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');

  const spans = covered(text, result.spans);
  assert.ok(spans.includes('SELECT'), JSON.stringify(spans));
  assert.ok(spans.includes('FROM'), JSON.stringify(spans));
});

test('a lang directive with prefix and suffix parameters still denotes', async () => {
  const text = '# lang=sql prefix=-- suffix=;\nq = "SELECT 1"';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0]?.reason, 'comment-directive');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('a directive separated from the literal by code does not denote it', async () => {
  const text = '# language=sql\nx = 1\nq = "SELECT 1"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('a directive only applies to the literal on the next line', async () => {
  const text = '# language=sql\nq = "SELECT 1"\nr = "SELECT 2"';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].literal.start, text.indexOf('"SELECT 1"'));
});

test('execute is a call site for argument 0 when the SQL gate accepts', async () => {
  const text = 'cursor.execute("SELECT * FROM t")';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'call-site');
  assert.equal(analysis.literals[0].syntax, 'sql');
  assert.ok(covered(text, analysis.literals[0].spans).includes('SELECT'));
});

test('executemany is a call site for argument 0 when the SQL gate accepts', async () => {
  const text = 'cursor.executemany("INSERT INTO t VALUES (?)")';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0]?.reason, 'call-site');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('SQLAlchemy text is a call site for argument 0', async () => {
  const text = 'q = text("SELECT * FROM t")';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0]?.reason, 'call-site');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('Django raw is a call site for argument 0', async () => {
  const text = 'rows = Model.objects.raw("SELECT * FROM t")';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0]?.reason, 'call-site');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('execute does not apply when the content gate rejects the value', async () => {
  const analysis = await analyze('cursor.execute("not a query")');
  assert.equal(analysis.candidateCount, 0);
});

test('executemany does not apply when the first word is not a SQL verb', async () => {
  const analysis = await analyze('cursor.executemany("values (?)")');
  assert.equal(analysis.candidateCount, 0);
});

test('text does not apply when the content gate rejects the value', async () => {
  const analysis = await analyze('q = text("hello")');
  assert.equal(analysis.candidateCount, 0);
});

test('raw does not apply when the content gate rejects the value', async () => {
  const analysis = await analyze('rows = Model.objects.raw("users")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site does not apply to an interpolated literal', async () => {
  const analysis = await analyze('cursor.execute(f"SELECT * FROM {table}")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site does not apply to an unknown callee', async () => {
  const analysis = await analyze('run("SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site does not apply to a later argument', async () => {
  const analysis = await analyze('cursor.execute(1, "SELECT 1")');
  assert.equal(analysis.candidateCount, 0);
});

test('a call site is skipped when inferFromCallSites is off', async () => {
  const analysis = await analyze('cursor.execute("SELECT 1")', false);
  assert.equal(analysis.candidateCount, 0);
});

test('a triple-quoted literal carries the inlay hint offset', async () => {
  const text = '# language=sql\nq = """SELECT *\nFROM t"""';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].hintOffset, text.indexOf('"""') + 3);
});

test('a single-line literal carries no inlay hint offset', async () => {
  const text = '# language=sql\nq = "SELECT 1"';
  const analysis = await analyze(text);
  assert.equal(analysis.literals[0].hintOffset, undefined);
});
