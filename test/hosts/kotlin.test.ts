import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DenotationTarget, LiteralAnalysis } from '../../src/analyze';
import { AnalyzeHostOptions, analyzeHostText } from '../../src/denotation';
import { findKotlinLiterals, kotlinHost } from '../../src/hosts/kotlin';
import { TreeSitterRuntime } from '../../src/treesitter';

/**
 * A runtime with no grammars: SQL is a hand-written colorizer, so the Kotlin
 * tests never take the tree-sitter path.
 */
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

function options(overrides: Partial<AnalyzeHostOptions> = {}): AnalyzeHostOptions {
  return {
    host: kotlinHost,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtime(),
    ...overrides,
  };
}

function analyze(text: string, overrides: Partial<AnalyzeHostOptions> = {}): Promise<LiteralAnalysis[]> {
  return analyzeHostText(text, options(overrides)).then((result) => result.literals);
}

/** The source text of every styled range. */
function covered(text: string, result: LiteralAnalysis): string[] {
  return result.spans.map((span) => text.slice(span.start, span.end));
}

function hasSpan(text: string, result: LiteralAnalysis, word: string): boolean {
  const start = text.indexOf(word);
  return start >= 0 && result.spans.some((span) => span.start === start && span.end === start + word.length);
}

test('the Kotlin host is shipped with the Exposed and JDBC call sites and without createQuery', () => {
  assert.equal(kotlinHost.shipped, true);
  assert.deepEqual(kotlinHost.languageIds, ['kotlin']);
  assert.equal(kotlinHost.grammarId, 'kotlin');
  assert.ok(kotlinHost.callSites.some((rule) => rule.callee === 'exec'), 'Exposed exec is a rule');
  assert.ok(kotlinHost.callSites.some((rule) => rule.callee === 'executeQuery'), 'JDBC is a rule');
  assert.ok(!kotlinHost.callSites.some((rule) => rule.callee === 'createQuery'), 'createQuery takes JPQL');
  for (const rule of kotlinHost.callSites) {
    assert.equal(rule.target, 'sql', rule.callee);
    assert.equal(rule.argument, 0, rule.callee);
  }
});

test('a plain Kotlin string reports $name and ${expression} holes', () => {
  const text = 'val q = "select $name ${x + 1} \\$lit"';
  const literals = findKotlinLiterals(text);
  assert.equal(literals.length, 1);

  const [literal] = literals;
  assert.equal(literal.start, text.indexOf('"'));
  assert.equal(literal.end, text.lastIndexOf('"') + 1);
  assert.equal(literal.contentStart, literal.start + 1);
  assert.equal(literal.contentEnd, literal.end - 1);
  assert.equal(literal.content, 'select $name ${x + 1} \\$lit');
  assert.equal(literal.dialect, 'kotlin');
  assert.equal(literal.multiLine, false);
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['$name', '${x + 1}'],
  );
});

test('an escaped dollar and a lone dollar are not holes', () => {
  const escaped = findKotlinLiterals('val q = "a \\$x b"');
  assert.deepEqual(escaped[0].holes, []);

  const lone = findKotlinLiterals('val q = "a $1 b $"');
  assert.deepEqual(lone[0].holes, []);
});

test('a raw string keeps its text and its templates', () => {
  const text = 'val q = """\n  select * from $table\n"""';
  const [literal] = findKotlinLiterals(text);
  assert.equal(literal.dialect, 'none');
  assert.equal(literal.multiLine, true);
  assert.equal(literal.content, '\n  select * from $table\n');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['$table'],
  );
});

test('a raw string has no escapes, so a backslash does not escape a dollar', () => {
  const text = 'val q = """a \\$x b"""';
  const [literal] = findKotlinLiterals(text);
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['$x'],
  );
});

test('a template expression is one hole even when it contains strings and braces', () => {
  const text = 'val q = "select ${rows.map { it["id"] }} from t"';
  const [literal] = findKotlinLiterals(text);
  assert.equal(text.slice(literal.start, literal.end), text.slice(text.indexOf('"'), text.lastIndexOf('"') + 1));
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['${rows.map { it["id"] }}'],
  );
});

test('nested block comments and character literals hold no literals', () => {
  const text = "val c = '\\''; /* a /* \"no\" */ b */ val s = \"yes\"";
  const literals = findKotlinLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'yes');
});

test('a language directive comment denotes a Kotlin string', async () => {
  const text = '// language=sql\nval q = "select * from t"';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
  assert.ok(hasSpan(text, result, 'select'), JSON.stringify(covered(text, result)));
  assert.ok(hasSpan(text, result, 'from'));
});

test('a directive comment denotes a raw string and shows a hint after the delimiter', async () => {
  const text = '// language=sql\nval q = """\n    select *\n    from t\n""".trimIndent()';
  const [literal] = findKotlinLiterals(text);
  const [result] = await analyze(text);
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, literal.contentStart);
  assert.ok(hasSpan(text, result, 'select'), JSON.stringify(covered(text, result)));
  assert.ok(hasSpan(text, result, 'from'));
});

test('an @Language annotation on a parameter default denotes the literal', async () => {
  const text = 'fun run(@Language("SQL") sql: String = "select 1") {}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'annotation');
  assert.equal(result.syntax, 'sql');
  assert.equal((result.target as DenotationTarget).kind, 'annotation');
  assert.ok(hasSpan(text, result, 'select'));
});

test('an @Language annotation on a local denotes the literal', async () => {
  const text = 'fun run() {\n    @Language("SQL") val q = "select * from t"\n}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'annotation');
  assert.equal(result.syntax, 'sql');
  assert.ok(hasSpan(text, result, 'from'));
});

test('an annotation the host does not list is not a denotation', async () => {
  const text = '@Sql("SQL")\nval q = "select 1"';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('the Exposed exec argument is a call site', async () => {
  const text = 'fun run() { db.exec("select 1") }';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'call-site');
  assert.equal(result.syntax, 'sql');
  assert.equal((result.target as DenotationTarget).name, 'exec(0)');
  assert.ok(hasSpan(text, result, 'select'), JSON.stringify(covered(text, result)));
});

test('the JDBC argument is a call site from Kotlin too', async () => {
  const text = 'fun run() { stmt.executeQuery("select * from t") }';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'call-site');
  assert.equal(result.syntax, 'sql');
  assert.ok(hasSpan(text, result, 'from'));
});

test('a call site is rejected when the value has a template hole', async () => {
  const text = 'fun run() { db.exec("""select * from $table""") }';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('a call site is rejected when the content is not a SQL statement', async () => {
  const text = 'fun run() { db.exec("explain select 1") }';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('a call site applies only to its argument index', async () => {
  const text = 'fun run() { db.exec(1, "select 1") }';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('call-site rules are skipped when inferFromCallSites is off', async () => {
  const text = 'fun run() { db.exec("select 1") }';
  const literals = await analyze(text, { inferFromCallSites: false });
  assert.deepEqual(literals, []);
});

test('a directive comment wins over a call site', async () => {
  const text = 'fun run() {\n    db.exec(\n        // language=sql\n        "select 1")\n}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
});

test('a template hole receives no span and later tokens stay on their source characters', async () => {
  const text = '// language=sql\nval q = "select * from $table where id = 1"';
  const [result] = await analyze(text);

  const holeStart = text.indexOf('$table');
  const holeEnd = holeStart + '$table'.length;
  assert.ok(
    !result.spans.some((span) => span.start < holeEnd && span.end > holeStart),
    `the hole must stay unstyled: ${JSON.stringify(covered(text, result))}`,
  );
  assert.ok(hasSpan(text, result, 'where'), JSON.stringify(covered(text, result)));
});

test('a decoded Kotlin escape keeps later spans on their source characters', async () => {
  const text = '// language=sql\nval q = "select *\\nfrom t"';
  const [result] = await analyze(text);
  assert.ok(hasSpan(text, result, 'from'), JSON.stringify(covered(text, result)));
});

test('an annotation on a property does not reach a literal in a later function', async () => {
  const text = [
    'class Q {',
    '    @Language("SQL")',
    '    private val byField = "SELECT id FROM t"',
    '',
    '    fun later() = "select 1"',
    '}',
  ].join('\n');
  const literals = await analyze(text);
  const field = text.indexOf('"SELECT');
  const later = text.indexOf('"select 1"');

  assert.deepEqual(literals.map((item) => item.literal.start), [field], 'only the annotated property is denoted');
  assert.equal(literals[0].reason, 'annotation');
  assert.ok(!literals.some((item) => item.literal.start === later), 'the later function literal has no annotation');
});

test('an annotation on a parameter still denotes the literal passed as its default', async () => {
  const text = 'fun find(@Language("SQL") sql: String = "SELECT id FROM customers") {}';
  const literals = await analyze(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].reason, 'annotation');
  assert.equal(literals[0].syntax, 'sql');
  assert.ok(hasSpan(text, literals[0], 'FROM'), JSON.stringify(covered(text, literals[0])));
});

test('an annotation on a local does not reach a following statement', async () => {
  const text = [
    'fun run() {',
    '    @Language("SQL") val q = "select 1"',
    '    val later = "select 2"',
    '}',
  ].join('\n');
  const literals = await analyze(text);
  const annotated = text.indexOf('"select 1"');
  const later = text.indexOf('"select 2"');

  assert.deepEqual(literals.map((item) => item.literal.start), [annotated], 'only the annotated local is denoted');
  assert.equal(literals[0].reason, 'annotation');
  assert.ok(!literals.some((item) => item.literal.start === later), 'the following statement has no annotation');
});
