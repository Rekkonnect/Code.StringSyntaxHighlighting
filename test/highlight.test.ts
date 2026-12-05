import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlightSourceSpans, highlightValue, toSourceSpans } from '../src/highlight';
import { Grammar, Query, SyntaxNode, TreeSitterRuntime } from '../src/treesitter';
import { TreeSitterTarget } from '../src/targets/types';
import { buildValue, EmbeddedValue } from '../src/value';

interface FakeNode {
  readonly type: string;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly text: string;
}

const target: TreeSitterTarget = {
  id: 'sql',
  aliases: [],
  grammarId: 'sql',
  highlights: 'sql.highlights.scm',
  captures: {
    keyword: { color: 'keyword' },
    string: { color: 'string' },
    'comment.line': { color: 'comment', italic: true },
  },
  shipped: true,
};

/** A runtime stub whose grammar returns one node per capture name. */
function runtimeFor(captures: Array<{ name: string; start: number; end: number }>): TreeSitterRuntime {
  const nodes = new Map<string, FakeNode>();

  return {
    ready: true,
    error: undefined,
    root: '.',
    failed: new Set<string>(),
    loadGrammar: async (id: string) => ({ id, language: { id } }),
    grammar: (id: string) => ({ id, language: { id } }),
    parse: (_grammar: Grammar, text: string) => {
      const root: FakeNode = { type: 'source_file', startIndex: 0, endIndex: text.length, text };
      for (const capture of captures) {
        nodes.set(capture.name, {
          type: capture.name,
          startIndex: capture.start,
          endIndex: capture.end,
          text: text.slice(capture.start, capture.end),
        });
      }
      return (root as unknown) as SyntaxNode;
    },
    compileQuery: (_grammar: Grammar, _source: string) => {
      const query: Query = {
        captureNames: captures.map((capture) => capture.name),
        captures: (node: SyntaxNode) => {
          const result: Array<{ name: string; node: SyntaxNode }> = [];
          for (const capture of captures) {
            const captured = nodes.get(capture.name);
            if (captured && captured.startIndex >= node.startIndex && captured.endIndex <= node.endIndex) {
              result.push({ name: capture.name, node: (captured as unknown) as SyntaxNode });
            }
          }
          return result;
        },
      };
      return query;
    },
    runQuery: (query: Query, node: SyntaxNode) => query.captures(node),
  };
}

function valueOf(text: string, contentStart = 0): EmbeddedValue {
  return buildValue({ content: text, contentStart, dialect: 'none' });
}

test('mapped captures become styled spans', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([
    { name: 'keyword', start: 0, end: 6 },
    { name: 'number', start: 7, end: 8 },
  ]);
  const result = highlightValue({ runtime, target, value, query: '(source_file) @keyword' });
  assert.deepEqual(result.spans, [
    { capture: 'keyword', start: 0, end: 6, style: { color: 'keyword' }, priority: 31 },
  ]);
  assert.deepEqual(result.unmapped, ['number']);
});

test('captures without a mapping stay plain', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([
    { name: 'keyword', start: 0, end: 6 },
    { name: 'nothing.mapped', start: 7, end: 8 },
  ]);
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.equal(result.spans.length, 1);
  assert.deepEqual(result.unmapped, ['nothing.mapped']);
});

test('a dotted capture name maps when the target lists it', () => {
  const value = valueOf('-- note');
  const runtime = runtimeFor([{ name: 'comment.line', start: 0, end: 7 }]);
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.deepEqual(result.spans, [
    { capture: 'comment.line', start: 0, end: 7, style: { color: 'comment', italic: true }, priority: 34 },
  ]);
});

test('a missing grammar yields no spans and no unmapped captures', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([]);
  runtime.grammar = () => undefined;
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.deepEqual(result, { spans: [], unmapped: [] });
});

test('a grammar that fails to parse yields no spans', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([]);
  runtime.parse = () => undefined;
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.deepEqual(result, { spans: [], unmapped: [] });
});

test('an uncompilable query yields no spans', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([{ name: 'keyword', start: 0, end: 6 }]);
  runtime.compileQuery = () => undefined;
  const result = highlightValue({ runtime, target, value, query: '(((' });
  assert.deepEqual(result, { spans: [], unmapped: [] });
});

test('an empty capture produces no span', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([{ name: 'keyword', start: 3, end: 3 }]);
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.deepEqual(result.spans, []);
});

test('spans map back to source ranges', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([{ name: 'keyword', start: 0, end: 6 }]);
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.deepEqual(toSourceSpans(value, result.spans), [{ start: 0, end: 6, style: { color: 'keyword' } }]);
});

test('spans map back through escape-decoded text', () => {
  // Source `select\n1` where `\n` is two source characters.
  const value = buildValue({ content: 'select\\n1', contentStart: 10, dialect: 'c' });
  assert.equal(value.text, 'select\n1');
  const runtime = runtimeFor([{ name: 'keyword', start: 0, end: 6 }]);
  const result = highlightValue({ runtime, target, value, query: 'x' });
  assert.deepEqual(toSourceSpans(value, result.spans), [{ start: 10, end: 16, style: { color: 'keyword' } }]);
});

test('highlightSourceSpans reports both the ranges and the unmapped captures', () => {
  const value = valueOf('select 1');
  const runtime = runtimeFor([
    { name: 'keyword', start: 0, end: 6 },
    { name: 'unknown', start: 7, end: 8 },
  ]);
  const result = highlightSourceSpans({ runtime, target, value, query: 'x' });
  assert.deepEqual(result.spans, [{ start: 0, end: 6, style: { color: 'keyword' } }]);
  assert.deepEqual(result.unmapped, ['unknown']);
});
