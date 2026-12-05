import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText, directiveComment, resolveDenotation } from '../src/denotation';
import { allHosts, HostAdapter, HostLiteral, hosts, shippedHosts } from '../src/hosts';
import { supportedSyntaxIds } from '../src/syntaxes';
import { shippedTargetIds, targets } from '../src/targets';
import { allTargets } from '../src/targets/registry';
import { Grammar, Query, SyntaxNode, TreeSitterRuntime } from '../src/treesitter';
import { TreeSitterTarget } from '../src/targets/types';

/**
 * A target the tests can inject through `AnalyzeHostOptions.resolveTarget`, so
 * the pipeline can run without shipping a real target.
 */
const sqlTarget: TreeSitterTarget = {
  id: 'sql',
  aliases: [],
  grammarId: 'sql',
  highlights: 'sql.highlights.scm',
  captures: { keyword: { color: 'keyword' } },
  shipped: true,
  contentGate: (value, hasInterpolation) => {
    if (hasInterpolation) {
      return false;
    }
    return /^\s*(?:select|with|insert|update|delete|create|alter|drop|pragma|merge)\b/i.test(value);
  },
};

/** The resolved target the tests inject, with its content gate. */
const resolveSql = () => ({
  id: 'sql',
  target: sqlTarget,
  colorizer: false,
  contentGate: sqlTarget.contentGate,
});

function literal(overrides: Partial<HostLiteral> = {}): HostLiteral {
  return {
    start: 0,
    end: 5,
    contentStart: 1,
    contentEnd: 4,
    content: 'abc',
    dialect: 'none',
    holes: [],
    multiLine: false,
    ...overrides,
  };
}

function host(overrides: Partial<HostAdapter> = {}): HostAdapter {
  return {
    id: 'java',
    languageIds: ['java'],
    grammarId: 'java',
    commentStyles: ['slash-slash', 'slash-star'],
    annotations: ['Language'],
    templateTags: [],
    callSites: [],
    findLiterals: () => [],
    shipped: false,
    ...overrides,
  };
}

interface FakeNode {
  readonly type: string;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly text: string;
}

/** A runtime stub that can parse any grammar and capture a keyword at [0, 6). */
function runtimeFor(options: { failGrammar?: boolean } = {}): TreeSitterRuntime {
  return {
    ready: true,
    error: undefined,
    root: '.',
    failed: new Set<string>(),
    loadGrammar: async (id: string) => (options.failGrammar ? undefined : { id, language: { id } }),
    grammar: (id: string) => (options.failGrammar ? undefined : { id, language: { id } }),
    parse: (_grammar: Grammar, text: string) =>
      ({
        type: 'source_file',
        startIndex: 0,
        endIndex: text.length,
        startPosition: { row: 0, column: 0 },
        endPosition: { row: 0, column: text.length },
        childCount: 0,
        children: [],
        namedChildren: [],
        isNamed: true,
        text,
      } as unknown) as SyntaxNode,
    compileQuery: (_grammar: Grammar, _source: string) => {
      const query: Query = {
        captureNames: ['keyword'],
        captures: (node: SyntaxNode) => {
          const end = Math.min(6, node.endIndex);
          const captured: FakeNode = { type: 'keyword', startIndex: 0, endIndex: end, text: node.text.slice(0, end) };
          return [{ name: 'keyword', node: (captured as unknown) as SyntaxNode }];
        },
      };
      return query;
    },
    runQuery: (query: Query, node: SyntaxNode) => query.captures(node),
  };
}

test('shipped targets appear in the registry and supported syntaxes', () => {
  assert.deepEqual(targets, allTargets.filter((target) => target.shipped));
  assert.deepEqual(
    shippedTargetIds,
    targets.map((target) => target.id),
  );
  // The hand-written colorizers, then every target a unit has shipped.
  assert.deepEqual(supportedSyntaxIds, [
    'markdown',
    'yaml',
    'toml',
    'xml',
    'latex',
    'toon',
    'graphql',
    'codeql',
    'sql',
    'jsonpointer',
    'jsonpath',
    ...shippedTargetIds,
  ]);
});

test('the host registry exposes exactly the shipped hosts', () => {
  const shipped = allHosts.filter((item) => item.shipped);
  assert.deepEqual(shippedHosts, shipped);
  assert.deepEqual(hosts, shipped);
});

test('every contract target has a stub with a grammar and query', () => {
  assert.deepEqual(
    allTargets.map((target) => target.id),
    ['csharp', 'css', 'json', 'xpath', 'xquery', 'xaml', 'sparql', 'kql', 'promql'],
  );
  for (const target of allTargets) {
    assert.ok(target.grammarId, `${target.id} must name a grammar`);
    assert.ok(target.highlights, `${target.id} must name a highlight query`);
    if (target.shipped) {
      assert.ok(Object.keys(target.captures).length > 0, `${target.id} must map at least one capture when shipped`);
    }
  }
});

test('the xaml target uses the xml grammar', () => {
  const xaml = allTargets.find((target) => target.id === 'xaml');
  assert.equal(xaml?.grammarId, 'xml');
});

test('every contract host has a stub, and unshipped stubs find no literals', () => {
  assert.deepEqual(
    allHosts.map((item) => item.id),
    ['java', 'kotlin', 'python', 'ruby', 'javascript', 'typescript', 'go', 'rust', 'elixir'],
  );
  for (const item of allHosts) {
    assert.ok(item.grammarId, `${item.id} must name a grammar`);
    assert.ok(item.languageIds.length > 0, `${item.id} must name its language ids`);
    if (!item.shipped) {
      assert.deepEqual(item.findLiterals('any'), [], `${item.id} must have an empty literal finder`);
    }
  }
});

test('a language directive comment denotes the literal', () => {
  const text = '// language=sql\nvar s = "select 1";';
  const literalStart = text.indexOf('"');
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: literalStart, contentStart: literalStart + 1, contentEnd: literalStart + 10, content: 'select 1' }),
    host: host(),
  });
  assert.equal(denotation?.reason, 'comment-directive');
  assert.equal(denotation?.target, 'sql');
});

test('a lang= directive with prefix and suffix parameters still denotes', () => {
  const text = '// lang=sql prefix=aa suffix=bb\nvar s = "x";';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"') }),
    host: host(),
  });
  assert.equal(denotation?.target, 'sql');
});

test('a directive is case-insensitive', () => {
  const text = '// LANGUAGE=SQL\nvar s = "x";';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"') }),
    host: host(),
  });
  assert.equal(denotation?.target, 'SQL');
});

test('a directive separated from the literal by code is not a denotation', () => {
  const text = '// language=sql\nvar q = 1;\nvar s = "x";';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.lastIndexOf('"') }),
    host: host(),
  });
  assert.equal(denotation, undefined);
});

test('a block comment directive denotes the literal', () => {
  const text = '/* language=sql */\nvar s = "x";';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"') }),
    host: host(),
  });
  assert.equal(denotation?.reason, 'comment-directive');
  assert.equal(denotation?.target, 'sql');
});

test('a hash directive is only read for hosts that use hash comments', () => {
  const text = '# language=sql\ns = "x"';
  const literalStart = text.indexOf('"');
  const withHash = resolveDenotation({
    text,
    literal: literal({ start: literalStart }),
    host: host({ commentStyles: ['hash'] }),
  });
  assert.equal(withHash?.target, 'sql');

  const withoutHash = resolveDenotation({
    text,
    literal: literal({ start: literalStart }),
    host: host({ commentStyles: ['slash-slash'] }),
  });
  assert.equal(withoutHash, undefined);
});

test('a directive comment must start the comment', () => {
  assert.equal(directiveComment('// not a directive\nvar s = "x"', 18, ['slash-slash']), undefined);
});

test('an @Language annotation denotes the literal', () => {
  const text = 'void M(@Language("SQL") String q) {\n  var s = "select 1";\n}';
  const literalStart = text.indexOf('"select');
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: literalStart, contentStart: literalStart + 1, contentEnd: literalStart + 10, content: 'select 1' }),
    host: host(),
  });
  assert.equal(denotation?.reason, 'annotation');
  assert.equal(denotation?.target, 'SQL');
});

test('an annotation the host does not list is not a denotation', () => {
  const text = '@Other("sql")\nvar s = "select 1"';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"select') }),
    host: host({ annotations: [] }),
  });
  assert.equal(denotation, undefined);
});

test('a tagged template denotes the literal when the host lists the tag', () => {
  const text = 'var q = sql`select 1`;';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('`'), tag: 'sql' }),
    host: host({ templateTags: ['sql'] }),
  });
  assert.equal(denotation?.reason, 'tagged-template');
  assert.equal(denotation?.target, 'sql');
});

test('a tag the host does not list is not a denotation', () => {
  const text = 'var q = css`body {}`;';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('`'), tag: 'css' }),
    host: host({ templateTags: ['sql'] }),
  });
  assert.equal(denotation, undefined);
});

test('an upper-case heredoc identifier denotes the literal', () => {
  const text = 'x = <<~SQL\nselect 1\nSQL';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('<<'), heredoc: 'SQL' }),
    host: host(),
  });
  assert.equal(denotation?.reason, 'heredoc');
  assert.equal(denotation?.target, 'SQL');
});

test('a lower-case heredoc identifier denotes the literal', () => {
  const text = 'x = <<~sql\nselect 1\nsql';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('<<'), heredoc: 'sql' }),
    host: host(),
  });
  assert.equal(denotation?.reason, 'heredoc');
  assert.equal(denotation?.target, 'sql');
});

test('a heredoc identifier that names no target is not a denotation', () => {
  const text = 'x = <<~RUBY\nputs 1\nRUBY';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('<<'), heredoc: 'RUBY' }),
    host: host(),
  });
  // The resolver reports the raw id; the registry decides whether it is usable.
  assert.equal(denotation?.reason, 'heredoc');
  assert.equal(denotation?.target, 'RUBY');
});

test('a lower-case heredoc identifier that names no target is still reported', () => {
  const text = 'x = <<~ruby\nputs 1\nruby';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('<<'), heredoc: 'ruby' }),
    host: host(),
  });
  assert.equal(denotation?.reason, 'heredoc');
  assert.equal(denotation?.target, 'ruby');
});

test('a call site applies when the content gate accepts', () => {
  const text = 'stmt.executeQuery("select 1")';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"'), content: 'select 1', callee: 'executeQuery', argument: 0 }),
    host: host({ callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }] }),
  });
  assert.equal(denotation?.reason, 'call-site');
  assert.equal(denotation?.target, 'sql');
});

test('a call site does not apply when the content gate rejects the value', () => {
  const text = 'stmt.executeQuery("explain select 1")';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"'), content: 'explain select 1', callee: 'executeQuery', argument: 0 }),
    host: host({ callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }] }),
  });
  assert.equal(denotation, undefined);
});

test('a call site does not apply to an interpolated literal', () => {
  const text = 'stmt.executeQuery("select ${x}")';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"'), content: 'select ${x}', holes: [{ start: 9, end: 13 }], callee: 'executeQuery', argument: 0 }),
    host: host({ callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }] }),
  });
  assert.equal(denotation, undefined);
});

test('a call site is skipped when inferFromCallSites is off', () => {
  const text = 'stmt.executeQuery("select 1")';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"'), content: 'select 1', callee: 'executeQuery', argument: 0 }),
    host: host({ callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }] }),
    options: { inferFromCallSites: false },
  });
  assert.equal(denotation, undefined);
});

test('a call site for a different argument index does not apply', () => {
  const text = 'exec("select 1", arg)';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"'), content: 'select 1', callee: 'exec', argument: 0 }),
    host: host({ callSites: [{ callee: 'exec', argument: 1, target: 'sql' }] }),
  });
  assert.equal(denotation, undefined);
});

test('an explicit denotation wins over a call site', () => {
  const text = '// language=sql\nstmt.executeQuery("select 1")';
  const denotation = resolveDenotation({
    text,
    literal: literal({ start: text.indexOf('"'), content: 'select 1', callee: 'executeQuery', argument: 0 }),
    host: host({ callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }] }),
  });
  assert.equal(denotation?.reason, 'comment-directive');
});

test('a literal with no denotation is not a candidate', async () => {
  const analysis = await analyzeHostText('var s = "select 1";', {
    host: host({ findLiterals: () => [literal({ start: 9, contentStart: 10, contentEnd: 19, content: 'select 1' })] }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

test('an unknown grammar makes its host unsupported instead of crashing', async () => {
  // A tree-sitter target, so the grammar path is exercised; `sql` itself now
  // resolves to a hand-written colorizer and highlights.
  const text = '// language=sql\nvar s = "select 1";';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 25, contentEnd: 33, content: 'select 1' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor({ failGrammar: true }),
    resolveTarget: resolveSql,
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'sql');
  assert.deepEqual(analysis.literals[0].spans, []);
});

test('a denotation naming an unknown target is reported as unsupported', async () => {
  const text = '// language=klingon\nvar s = "select 1";';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 29, contentEnd: 37, content: 'select 1' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'klingon');
});

test('a missing highlight query is reported as unsupported', async () => {
  const text = '// language=sql\nvar s = "select 1";';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 25, contentEnd: 33, content: 'select 1' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    resolveTarget: resolveSql,
    readQuery: () => undefined,
  });
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
});

test('an overlong literal is reported as too long', async () => {
  const text = '// language=sql\nvar s = "select 1";';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 25, contentEnd: 33, content: 'select 1' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 4,
    runtime: runtimeFor(),
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'too-long');
});

test('the whole pipeline maps query spans back to source ranges', async () => {
  const text = '// language=sql\nvar s = "select 1";';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 25, contentEnd: 33, content: 'select 1' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    resolveTarget: resolveSql,
    readQuery: () => '(source_file) @keyword',
  });
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');
  assert.deepEqual(result.spans, [{ start: 25, end: 31, style: { color: 'keyword' } }]);
});

test('a heredoc that names its language carries no hint offset', async () => {
  const text = 'x = <<~SQL\nselect 1\nSQL';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('<<'), contentStart: 11, contentEnd: 20, content: 'select 1', multiLine: true, heredoc: 'SQL' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    resolveTarget: resolveSql,
    readQuery: () => '(source_file) @keyword',
  });
  const result = analysis.literals[0];
  assert.equal(result.reason, 'heredoc');
  assert.equal(result.target.kind, 'heredoc');
  // SQL names sql, so the hint is hidden (see test/hints.test.ts).
  assert.equal(result.hintOffset, undefined);
  assert.deepEqual(result.spans, [{ start: 11, end: 17, style: { color: 'keyword' } }]);
});

test('a single-line literal carries no hint offset', async () => {
  const text = '// language=sql\nvar s = "select 1";';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 25, contentEnd: 33, content: 'select 1' })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    resolveTarget: resolveSql,
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.literals[0].hintOffset, undefined);
});

test('a call site flows through the pipeline with its content gate', async () => {
  const text = 'stmt.executeQuery("select 1")';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 19, contentEnd: 28, content: 'select 1', callee: 'executeQuery', argument: 0 })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    resolveTarget: resolveSql,
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.literals[0].reason, 'call-site');
  assert.deepEqual(analysis.literals[0].spans, [{ start: 19, end: 25, style: { color: 'keyword' } }]);
});

test('a call site the gate rejects does not become a candidate', async () => {
  const text = 'stmt.executeQuery("explain select 1")';
  const analysis = await analyzeHostText(text, {
    host: host({
      commentStyles: ['slash-slash'],
      callSites: [{ callee: 'executeQuery', argument: 0, target: 'sql' }],
      findLiterals: () => [literal({ start: text.indexOf('"'), contentStart: 19, contentEnd: 36, content: 'explain select 1', callee: 'executeQuery', argument: 0 })],
    }),
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtimeFor(),
    resolveTarget: resolveSql,
    readQuery: () => '(source_file) @keyword',
  });
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.literals, []);
});

