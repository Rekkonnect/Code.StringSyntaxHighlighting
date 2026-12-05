import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText } from '../src/denotation';
import { HostAdapter, HostLiteral } from '../src/hosts/types';
import { TreeSitterRuntime } from '../src/treesitter';

/**
 * A fake host adapter whose literal finder returns exactly one literal. SQL is
 * the main use case for a hand-written colorizer inside a host string, so the
 * tests drive it through a `// language=sql` directive.
 */
function hostWith(literal: HostLiteral): HostAdapter {
  return {
    id: 'java',
    languageIds: ['java'],
    grammarId: 'java',
    commentStyles: ['slash-slash'],
    annotations: [],
    templateTags: [],
    callSites: [],
    findLiterals: () => [literal],
    shipped: false,
  };
}

/** A runtime with no grammars: these tests never take the tree-sitter path. */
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

const options = (host: HostAdapter) => ({
  host,
  enabledSyntaxes: [],
  inferFromCallSites: true,
  maxLiteralLength: 200000,
  runtime: runtime(),
});

/** The source offsets of the styled ranges that cover `text`. */
function ranges(text: string, spans: readonly { start: number; end: number; style: unknown }[]): string[] {
  return spans.map((span) => text.slice(span.start, span.end));
}

test('a sql denotation highlights SELECT and FROM in source coordinates', async () => {
  const text = '// language=sql\nvar q = "SELECT * FROM t";';
  const literalStart = text.indexOf('"');
  const analysis = await analyzeHostText(
    text,
    options(
      hostWith({
        start: literalStart,
        end: text.lastIndexOf('"') + 1,
        contentStart: literalStart + 1,
        contentEnd: text.lastIndexOf('"'),
        content: 'SELECT * FROM t',
        dialect: 'c',
        holes: [],
        multiLine: false,
      }),
    ),
  );

  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.colorizer, 'sql');

  const select = text.indexOf('SELECT');
  const from = text.indexOf('FROM');
  assert.ok(result.spans.some((span) => span.start === select && span.end === select + 6), 'SELECT is highlighted');
  assert.ok(result.spans.some((span) => span.start === from && span.end === from + 4), 'FROM is highlighted');

  const covered = ranges(text, result.spans);
  assert.ok(covered.includes('SELECT'), `SELECT covered: ${JSON.stringify(covered)}`);
  assert.ok(covered.includes('FROM'), `FROM covered: ${JSON.stringify(covered)}`);
});

test('a multi-line value with an escape puts the spans on the right source characters', async () => {
  // The literal content is `select *\nfrom t`, where `\n` is a C escape.
  const text = '// language=sql\nvar q = "select *\\nfrom t";';
  const literalStart = text.indexOf('"');
  const analysis = await analyzeHostText(
    text,
    options(
      hostWith({
        start: literalStart,
        end: text.lastIndexOf('"') + 1,
        contentStart: literalStart + 1,
        contentEnd: text.lastIndexOf('"'),
        content: 'select *\\nfrom t',
        dialect: 'c',
        holes: [],
        multiLine: true,
      }),
    ),
  );

  const result = analysis.literals[0];
  assert.equal(result.reason, 'comment-directive');

  // `from` sits after the escaped newline, so it must land on the real source
  // characters rather than on the escape.
  const from = text.indexOf('from');
  assert.ok(result.spans.some((span) => span.start === from && span.end === from + 4), 'FROM is on the source characters');

  const covered = ranges(text, result.spans);
  assert.ok(covered.includes('select'), `select covered: ${JSON.stringify(covered)}`);
  assert.ok(covered.includes('from'), `from covered: ${JSON.stringify(covered)}`);

  // The decoded newline is the escape's own source text, and it is whitespace,
  // so no span may cover it: the escape must not be mistaken for a token.
  const escapeStart = text.indexOf('\\n');
  const escapeEnd = escapeStart + 2;
  assert.ok(
    !result.spans.some((span) => span.start < escapeEnd && span.end > escapeStart),
    `no span may cover the escaped newline: ${JSON.stringify(ranges(text, result.spans))}`,
  );
});

test('interpolation holes produce no spans inside the hole', async () => {
  const text = '// language=sql\nvar q = "select * from ${table}";';
  const literalStart = text.indexOf('"');
  const holeStart = text.indexOf('${');
  const holeEnd = text.indexOf('}', holeStart) + 1;
  const analysis = await analyzeHostText(
    text,
    options(
      hostWith({
        start: literalStart,
        end: text.lastIndexOf('"') + 1,
        contentStart: literalStart + 1,
        contentEnd: text.lastIndexOf('"'),
        content: 'select * from ${table}',
        dialect: 'kotlin',
        holes: [{ start: holeStart, end: holeEnd }],
        multiLine: false,
      }),
    ),
  );

  const result = analysis.literals[0];
  const covered = ranges(text, result.spans);

  assert.ok(covered.includes('select'), `select covered: ${JSON.stringify(covered)}`);
  assert.ok(covered.includes('from'), `from covered: ${JSON.stringify(covered)}`);

  // The hole itself is not styled, and neither are its contents.
  const holeText = text.slice(holeStart, holeEnd);
  assert.ok(!covered.includes(holeText), `the hole must not be covered: ${JSON.stringify(covered)}`);
  assert.ok(!covered.includes('${table}'), `the hole expression must not be covered: ${JSON.stringify(covered)}`);

  const select = text.indexOf('select');
  assert.ok(result.spans.some((span) => span.start === select && span.end === select + 6), 'SELECT is on its source characters');
});

test('a denotation with no colorizer and no target stays unsupported', async () => {
  const text = '// language=klingon\nvar q = "select 1";';
  const literalStart = text.indexOf('"');
  const analysis = await analyzeHostText(
    text,
    options(
      hostWith({
        start: literalStart,
        end: text.lastIndexOf('"') + 1,
        contentStart: literalStart + 1,
        contentEnd: text.lastIndexOf('"'),
        content: 'select 1',
        dialect: 'c',
        holes: [],
        multiLine: false,
      }),
    ),
  );

  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'klingon');
  assert.deepEqual(analysis.literals[0].spans, []);
});
