import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DenotationTarget, LiteralAnalysis } from '../../src/analyze';
import { AnalyzeHostOptions, analyzeHostText } from '../../src/denotation';
import { findJavaLiterals, javaHost } from '../../src/hosts/java';
import { TreeSitterRuntime } from '../../src/treesitter';

/**
 * A runtime with no grammars: SQL is a hand-written colorizer, so the Java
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
    host: javaHost,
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

test('the Java host is shipped with the SQL call sites and without createQuery', () => {
  assert.equal(javaHost.shipped, true);
  assert.deepEqual(javaHost.languageIds, ['java']);
  assert.equal(javaHost.grammarId, 'java');
  assert.ok(javaHost.callSites.length > 0);
  for (const rule of javaHost.callSites) {
    assert.equal(rule.target, 'sql', rule.callee);
    assert.equal(rule.argument, 0, rule.callee);
  }
  assert.ok(!javaHost.callSites.some((rule) => rule.callee === 'createQuery'), 'createQuery takes JPQL');
});

test('a plain Java string is a c-dialect literal that keeps its escapes', () => {
  const text = 'class A { String q = "select \\"x\\" \\n"; }';
  const literals = findJavaLiterals(text);
  assert.equal(literals.length, 1);

  const [literal] = literals;
  assert.equal(literal.start, text.indexOf('"'));
  assert.equal(literal.end, text.lastIndexOf('"') + 1);
  assert.equal(literal.contentStart, literal.start + 1);
  assert.equal(literal.contentEnd, literal.end - 1);
  assert.equal(literal.content, 'select \\"x\\" \\n');
  assert.equal(literal.dialect, 'c');
  assert.equal(literal.multiLine, false);
  assert.deepEqual(literal.holes, []);
});

test('a text block drops its opening line break and closing indentation', () => {
  const text = 'class A {\n  String q = """\n      select *\n        from t\n      """;\n}';
  const literals = findJavaLiterals(text);
  assert.equal(literals.length, 1);

  const [literal] = literals;
  assert.equal(literal.dialect, 'java-text-block');
  assert.equal(literal.multiLine, true);
  assert.equal(literal.content, '      select *\n        from t\n');
  assert.equal(text.slice(literal.contentStart, literal.contentEnd), literal.content);
  assert.ok(text.slice(literal.start, literal.end).startsWith('"""'));
  assert.ok(text.slice(literal.start, literal.end).endsWith('"""'));
});

test('character literals, line comments and block comments hold no literals', () => {
  const text = "class A { char c = '\\''; // \"no\"\n  /* \"no\" */ String s = \"yes\"; }";
  const literals = findJavaLiterals(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].content, 'yes');
});

test('a direct call argument carries its callee and argument index', () => {
  const text = 'void m() { stmt.prepareStatement("select 1"); }';
  const [literal] = findJavaLiterals(text);
  assert.equal(literal.callee, 'prepareStatement');
  assert.equal(literal.argument, 0);

  const nested = findJavaLiterals('foo("a", "select 1", bar("x"))');
  assert.deepEqual(
    nested.map((item) => [item.callee, item.argument]),
    [
      ['foo', 0],
      ['foo', 1],
      ['bar', 0],
    ],
  );
});

test('a literal that is not an argument carries no callee', () => {
  const [literal] = findJavaLiterals('String q = "select 1";');
  assert.equal(literal.callee, undefined);
  assert.equal(literal.argument, undefined);
});

test('a language directive comment denotes a Java string', async () => {
  const text = '// language=sql\nString q = "select * from t";';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
  assert.ok(hasSpan(text, result, 'select'), JSON.stringify(covered(text, result)));
  assert.ok(hasSpan(text, result, 'from'));
});

test('a block directive comment denotes a text block', async () => {
  const text = 'class A {\n  /* language=sql */\n  String q = """\n      select *\n      from t\n      """;\n}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.ok(hasSpan(text, result, 'select'), JSON.stringify(covered(text, result)));
  assert.ok(hasSpan(text, result, 'from'));
});

test('a directive comment separated from the literal by code does not denote it', async () => {
  const text = '// language=sql\nint n = 1;\nString q = "select 1";';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('an @Language annotation on a field denotes the literal', async () => {
  const text = 'class Q {\n  @Language("SQL")\n  private final String byField = "select 1";\n}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'annotation');
  assert.equal(result.syntax, 'sql');
  assert.equal((result.target as DenotationTarget).kind, 'annotation');
  assert.ok(hasSpan(text, result, 'select'));
});

test('an @Language annotation on a local denotes the literal', async () => {
  const text = 'void run() {\n  @Language("SQL") String q = "select * from t";\n}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'annotation');
  assert.equal(result.syntax, 'sql');
  assert.ok(hasSpan(text, result, 'from'));
});

test('an annotation the host does not list is not a denotation', async () => {
  const text = '@Sql("SQL")\nString q = "select 1";';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('a directive comment wins over an annotation', async () => {
  // `json` is not a shipped target, so only the directive can produce SQL.
  const text = '@Language("json") String q =\n    // language=sql\n    "select 1";';
  const literals = await analyze(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].reason, 'comment-directive');
  assert.equal(literals[0].syntax, 'sql');
});

test('an annotation wins over a call site', async () => {
  const text = 'void run() {\n  @Language("SQL") String q = stmt.executeQuery("select 1");\n}';
  const [result] = await analyze(text);
  assert.equal(result.reason, 'annotation');
  assert.equal(result.syntax, 'sql');
});

test('the SQL argument of a known callee is a call site', async () => {
  const callees = [
    'prepareStatement',
    'executeQuery',
    'executeUpdate',
    'execute',
    'createNativeQuery',
    'query',
    'fetch',
  ];
  for (const callee of callees) {
    const text = `void run() { db.${callee}("select 1"); }`;
    const literals = await analyze(text);
    assert.equal(literals.length, 1, callee);
    assert.equal(literals[0].reason, 'call-site', callee);
    assert.equal(literals[0].syntax, 'sql', callee);
    assert.equal((literals[0].target as DenotationTarget).name, `${callee}(0)`, callee);
    assert.ok(hasSpan(text, literals[0], 'select'), `${callee}: ${JSON.stringify(covered(text, literals[0]))}`);
  }
});

test('createQuery is JPQL and is not a SQL call site', async () => {
  const text = 'void run() { em.createQuery("select u from User u"); }';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('a call site is rejected when the content is not a SQL statement', async () => {
  const text = 'void run() { stmt.executeQuery("explain select 1"); }';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('a call site applies only to its argument index', async () => {
  const text = 'void run() { stmt.executeQuery(1, "select 1"); }';
  const literals = await analyze(text);
  assert.deepEqual(literals, []);
});

test('call-site rules are skipped when inferFromCallSites is off', async () => {
  const text = 'void run() { stmt.executeQuery("select 1"); }';
  const literals = await analyze(text, { inferFromCallSites: false });
  assert.deepEqual(literals, []);
});

test('a decoded escape keeps later spans on their source characters', async () => {
  const text = '// language=sql\nString q = "select *\\nfrom t";';
  const [result] = await analyze(text);
  assert.ok(hasSpan(text, result, 'from'), JSON.stringify(covered(text, result)));

  // The escape is whitespace, so no span may cover its two source characters.
  const escape = text.indexOf('\\n');
  assert.ok(
    !result.spans.some((span) => span.start < escape + 2 && span.end > escape),
    `the escape must stay unstyled: ${JSON.stringify(covered(text, result))}`,
  );
});

test('a text block decodes text-block escapes before mapping spans', async () => {
  // `\s` is a space in a text block, so `from` is a token on the same line.
  const text = '// language=sql\nString q = """\n  select *\\sfrom t\n  """;';
  const [result] = await analyze(text);
  assert.ok(hasSpan(text, result, 'from'), JSON.stringify(covered(text, result)));

  const escape = text.indexOf('\\s');
  assert.ok(
    !result.spans.some((span) => span.style.color === 'keyword' && span.start < escape + 2 && span.end > escape),
    `the escape must not be styled as a keyword: ${JSON.stringify(covered(text, result))}`,
  );
});

test('a text block shows a syntax hint and a single-line literal does not', async () => {
  const block = '// language=sql\nString q = """\n  select 1\n  """;';
  const [blockLiteral] = findJavaLiterals(block);
  const [blockResult] = await analyze(block);
  // The hint sits right after the opening delimiter, on the line that opens the block.
  assert.equal(blockLiteral.openerEnd, block.indexOf('"""') + 3);
  assert.equal(blockResult.hintOffset, block.indexOf('"""') + 3);

  const plain = '// language=sql\nString q = "select 1";';
  const [plainResult] = await analyze(plain);
  assert.equal(plainResult.hintOffset, undefined);
});

test('an annotation on a field does not reach a literal in a later method', async () => {
  const text = [
    'class Q {',
    '  @Language("SQL")',
    '  private static final String BY_FIELD = "SELECT id FROM t";',
    '',
    '  String later() {',
    '    return "select 1";',
    '  }',
    '}',
  ].join('\n');
  const literals = await analyze(text);
  const field = text.indexOf('"SELECT');
  const later = text.indexOf('"select 1"');

  assert.deepEqual(literals.map((item) => item.literal.start), [field], 'only the annotated field is denoted');
  assert.equal(literals[0].reason, 'annotation');
  assert.ok(!literals.some((item) => item.literal.start === later), 'the later method literal has no annotation');
});

test('an annotation on a parameter still denotes a literal in its declaration', async () => {
  // Java parameters have no default value, so the same declaration is the
  // method whose parameter carries the annotation.
  const text = 'void run(@Language("SQL") String sql) {\n  String q = "select * from t";\n}';
  const literals = await analyze(text);
  assert.equal(literals.length, 1);
  assert.equal(literals[0].reason, 'annotation');
  assert.equal(literals[0].syntax, 'sql');
  assert.ok(hasSpan(text, literals[0], 'from'), JSON.stringify(covered(text, literals[0])));
});

test('an annotation on a local does not reach a following statement', async () => {
  const text = [
    'void run() {',
    '  @Language("SQL") String q = "select 1";',
    '  String later = "select 2";',
    '}',
  ].join('\n');
  const literals = await analyze(text);
  const annotated = text.indexOf('"select 1"');
  const later = text.indexOf('"select 2"');

  assert.deepEqual(literals.map((item) => item.literal.start), [annotated], 'only the annotated local is denoted');
  assert.equal(literals[0].reason, 'annotation');
  assert.ok(!literals.some((item) => item.literal.start === later), 'the following statement has no annotation');
});
