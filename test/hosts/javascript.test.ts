import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText, resolveDenotation } from '../../src/denotation';
import { findJavaScriptLiterals, javascriptHost } from '../../src/hosts/javascript';
import { HostLiteral } from '../../src/hosts/types';
import { TreeSitterRuntime } from '../../src/treesitter';

/** Every literal in `text`, found by the shipped host. */
function literals(text: string): HostLiteral[] {
  return javascriptHost.findLiterals(text);
}

/** The single literal in `text`, failing the test when the count is different. */
function only(text: string): HostLiteral {
  const found = literals(text);
  assert.equal(found.length, 1, `expected one literal in ${JSON.stringify(text)}: ${JSON.stringify(found)}`);
  return found[0];
}

/** Resolves the denotation of a literal found in `text`. */
function denote(text: string, literal: HostLiteral = only(text)) {
  return resolveDenotation({ text, literal, host: javascriptHost });
}

/**
 * A runtime with no grammars. The SQL target is a hand-written colorizer, so the
 * pipeline never takes the tree-sitter path here.
 */
function offlineRuntime(): TreeSitterRuntime {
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

async function analyze(text: string, inferFromCallSites = true) {
  return analyzeHostText(text, {
    host: javascriptHost,
    enabledSyntaxes: [],
    inferFromCallSites,
    maxLiteralLength: 200000,
    runtime: offlineRuntime(),
  });
}

/** The source text each styled range covers. */
function covered(text: string, spans: readonly { start: number; end: number }[]): string[] {
  return spans.map((span) => text.slice(span.start, span.end));
}

// --- Literals -------------------------------------------------------------

test('the javascript host is shipped for .js and .jsx', () => {
  assert.equal(javascriptHost.shipped, true);
  assert.deepEqual(javascriptHost.languageIds, ['javascript', 'javascriptreact']);
  assert.equal(javascriptHost.grammarId, 'javascript');
  assert.equal(javascriptHost.grammarForLanguageId('javascript'), 'javascript');
  assert.equal(javascriptHost.grammarForLanguageId('javascriptreact'), 'javascript');
  assert.equal(javascriptHost.findLiterals, findJavaScriptLiterals);
  assert.deepEqual(javascriptHost.templateTags, ['sql', 'gql', 'graphql', 'css', 'html', 'xml']);
});

test('a double-quoted string is a literal and keeps its escapes as written', () => {
  const text = 'const q = "SELECT \\"id\\" FROM t";';
  const literal = only(text);
  assert.equal(literal.content, 'SELECT \\"id\\" FROM t');
  assert.equal(literal.dialect, 'js-template');
  assert.deepEqual(literal.holes, []);
  assert.equal(literal.multiLine, false);
  assert.equal(literal.start, text.indexOf('"'));
  assert.equal(literal.end, text.lastIndexOf('"') + 1);
  assert.equal(literal.contentStart, literal.start + 1);
  assert.equal(literal.contentEnd, literal.end - 1);
});

test('a single-quoted string is a literal', () => {
  const literal = only("const q = 'SELECT 1';");
  assert.equal(literal.content, 'SELECT 1');
  assert.equal(literal.dialect, 'js-template');
});

test('a template literal records each interpolation hole', () => {
  const text = 'const q = `SELECT * FROM ${table} WHERE id = ${id}`;';
  const literal = only(text);
  assert.equal(literal.content, 'SELECT * FROM ${table} WHERE id = ${id}');
  assert.deepEqual(
    literal.holes.map((hole) => text.slice(hole.start, hole.end)),
    ['${table}', '${id}'],
  );
});

test('a nested template inside a hole does not split the outer literal', () => {
  const text = 'const q = `SELECT ${lookup(`${column}`)} FROM t`;';
  const literal = only(text);
  assert.equal(literal.holes.length, 1);
  assert.equal(text.slice(literal.holes[0].start, literal.holes[0].end), '${lookup(`${column}`)}');
});

test('String.raw is a literal whose escapes are not decoded', () => {
  const text = 'const p = String.raw`C:\\temp\\new`;';
  const literal = only(text);
  assert.equal(literal.dialect, 'none');
  assert.equal(literal.tag, undefined);
  assert.equal(literal.content, 'C:\\temp\\new');
});

test('comments and regular expressions are not literals', () => {
  const text = [
    '// const a = "not a literal";',
    "/* const b = 'also not'; */",
    'const re = /["\']/g;',
    'const real = "yes";',
  ].join('\n');
  const found = literals(text);
  assert.equal(found.length, 1);
  assert.equal(found[0].content, 'yes');
});

test('a regular expression that contains a backtick does not hide a later template', () => {
  const text = 'const re = /`/;\nconst q = sql`SELECT 1`;';
  const found = literals(text);
  assert.equal(found.length, 1);
  assert.equal(found[0].tag, 'sql');
});

test('division is not mistaken for a regular expression', () => {
  const text = 'const half = total / 2;\nconst q = "SELECT 1";';
  const found = literals(text);
  assert.equal(found.length, 1);
  assert.equal(found[0].content, 'SELECT 1');
});

test('a template spanning lines is a multi-line literal, a single-line one is not', () => {
  assert.equal(only('const q = sql`SELECT 1`;').multiLine, false);
  assert.equal(only('const q = sql`\nSELECT 1\n`;').multiLine, true);
});

// --- Denotations ----------------------------------------------------------

test('each contract tag denotes its target', () => {
  for (const tag of ['sql', 'gql', 'graphql', 'css', 'html', 'xml']) {
    const text = 'const q = ' + tag + '`SELECT 1`;';
    const denotation = denote(text);
    assert.equal(denotation?.reason, 'tagged-template', tag);
    assert.equal(denotation?.target, tag, tag);
  }
});

test('whitespace between a tag and its template still denotes', () => {
  const text = 'const q = sql `SELECT 1`;';
  assert.equal(denote(text)?.target, 'sql');
});

test('Prisma $queryRaw is a parameterized tag that denotes SQL', () => {
  const text = 'const rows = prisma.$queryRaw`SELECT * FROM users`;';
  const denotation = denote(text);
  assert.equal(denotation?.reason, 'tagged-template');
  assert.equal(denotation?.target, 'sql');
});

test('a parameterized $queryRaw tag keeps its hole and still denotes SQL', () => {
  const text = 'const rows = prisma.$queryRaw`SELECT * FROM users WHERE id = ${id}`;';
  const literal = only(text);
  assert.equal(literal.holes.length, 1);
  assert.equal(denote(text, literal)?.target, 'sql');
});

test('a bare /*sql*/ comment before a template is the accepted tag variant', () => {
  const text = 'const q = /*sql*/`SELECT 1`;';
  const denotation = denote(text);
  assert.equal(denotation?.target, 'sql');
});

test('a language= directive comment before a template is a comment directive', () => {
  const text = 'const q = /* language=sql */ `SELECT 1`;';
  const denotation = denote(text);
  assert.equal(denotation?.reason, 'comment-directive');
  assert.equal(denotation?.target, 'sql');
});

test('a tag the host does not list is not a denotation', () => {
  assert.equal(denote('const q = htmlx`SELECT 1`;'), undefined);
});

test('calling a tag name as a function is not a denotation', () => {
  assert.equal(denote('const q = sql("SELECT 1");'), undefined);
});

test('String.raw is a literal form, not a denotation', () => {
  assert.equal(denote('const q = String.raw`SELECT 1`;'), undefined);
});

test('a bare comment before a quoted string is not a denotation', () => {
  assert.equal(denote('const q = /*sql*/ "SELECT 1";'), undefined);
});

test('a bare comment separated from the template by code is not a denotation', () => {
  const text = 'const a = /*sql*/ 1;\nconst b = `SELECT 1`;';
  assert.equal(denote(text), undefined);
});

// --- Call sites -----------------------------------------------------------

test('query at argument 0 is a SQL call site', () => {
  const text = 'const rows = db.query("SELECT id FROM users");';
  const denotation = denote(text);
  assert.equal(denotation?.reason, 'call-site');
  assert.equal(denotation?.target, 'sql');
  assert.equal(denotation?.evidence, 'query(0)');
});

test('execute is gated by the SQL content gate', () => {
  assert.equal(denote('await db.execute("INSERT INTO users (id) VALUES (1)");')?.target, 'sql');
  assert.equal(denote('await db.execute("not a statement");'), undefined);
});

test('an interpolated execute is rejected by the SQL gate', () => {
  assert.equal(denote('await db.execute(`SELECT * FROM ${table}`);'), undefined);
});

test('Prisma $queryRawUnsafe and $executeRawUnsafe are call sites', () => {
  assert.equal(
    denote('const r = await prisma.$queryRawUnsafe("DELETE FROM users WHERE id = 1");')?.target,
    'sql',
  );
  assert.equal(
    denote("const r = await prisma.$executeRawUnsafe('UPDATE users SET name = 1');")?.target,
    'sql',
  );
  // The gate applies to the unsafe call sites too.
  assert.equal(denote('const r = await prisma.$queryRawUnsafe("hello");'), undefined);
});

test('a call site allows whitespace and a comment before the literal', () => {
  const text = 'db.query(\n  /* hint */ "SELECT 1",\n);';
  assert.equal(denote(text)?.target, 'sql');
});

test('a literal at argument 1 is not a call site', () => {
  const text = 'db.query("first", "SELECT 1");';
  const found = literals(text);
  assert.equal(found.length, 2);
  assert.equal(found[0].callee, 'query');
  assert.equal(found[1].callee, undefined);
  assert.equal(denote(text, found[1]), undefined);
});

test('a callee the host does not list is not a call site', () => {
  assert.equal(denote('const q = db.createQuery("SELECT 1");'), undefined);
  assert.equal(denote('const q = db.notQuery("SELECT 1");'), undefined);
});

test('call sites are off when inferFromCallSites is false', () => {
  const text = 'db.query("SELECT 1");';
  const denotation = resolveDenotation({
    text,
    literal: only(text),
    host: javascriptHost,
    options: { inferFromCallSites: false },
  });
  assert.equal(denotation, undefined);
});

// --- Pipeline -------------------------------------------------------------

test('the pipeline highlights a tagged SQL template in source coordinates', async () => {
  const text = 'const q = sql`SELECT id FROM users`;';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'tagged-template');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
  const words = covered(text, result.spans);
  assert.ok(words.includes('SELECT'), JSON.stringify(words));
  assert.ok(words.includes('FROM'), JSON.stringify(words));
  assert.equal(result.hintOffset, undefined);
});

test('a tagged sql template names sql, so its hint is hidden', async () => {
  const text = 'const q = sql`\nSELECT id\nFROM users\n`;';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.hintOffset, undefined);
  assert.ok(covered(text, result.spans).includes('SELECT'));
});

test('a hole receives no span and the surrounding SQL still highlights', async () => {
  const text = 'const q = sql`SELECT * FROM ${table}`;';
  const result = (await analyze(text)).literals[0];
  const holeStart = text.indexOf('${');
  const holeEnd = text.indexOf('}', holeStart) + 1;
  assert.ok(
    result.spans.every((span) => span.end <= holeStart || span.start >= holeEnd),
    JSON.stringify(result.spans),
  );
  assert.ok(covered(text, result.spans).includes('SELECT'));
});

test('a decoded escape maps the following keyword onto its source characters', async () => {
  const text = 'const q = sql`SELECT id\\nFROM users`;';
  const result = (await analyze(text)).literals[0];
  const from = text.indexOf('FROM');
  assert.ok(
    result.spans.some((span) => span.start === from && span.end === from + 4),
    JSON.stringify(result.spans),
  );
});

test('a gated call site flows through the pipeline, and a rejected one is not a candidate', async () => {
  const accepted = await analyze('await db.execute("SELECT 1");');
  assert.equal(accepted.candidateCount, 1);
  assert.equal(accepted.literals[0].reason, 'call-site');
  assert.equal(accepted.literals[0].syntax, 'sql');

  const rejected = await analyze('await db.execute("not a statement");');
  assert.equal(rejected.candidateCount, 0);
  assert.deepEqual(rejected.literals, []);
});

test('a bare comment denotation flows through the pipeline', async () => {
  const text = 'const q = /*sql*/`SELECT 1`;';
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].syntax, 'sql');
  assert.ok(covered(text, analysis.literals[0].spans).includes('SELECT'));
});

test('a JSX attribute string is a literal but not a candidate', async () => {
  const text = 'const el = <div title="users">{sql`SELECT id FROM users`}</div>;';
  assert.equal(literals(text).length, 2);
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].syntax, 'sql');
});
