import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { xpathTarget } from '../../src/targets/xpath';
import { getRuntime, SyntaxNode } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

// The grammar parses this cleanly; every category below is visible in it.
const sample = '//catalog/product[@status="active"]/title';

/** Highlights an XPath value through the real grammar, query and target mapping. */
async function highlightXPath(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(xpathTarget.grammarId);
  assert.ok(grammar, 'the xpath grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', xpathTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: xpathTarget, value, query });
}

/** Parses text and reports whether the tree contains any ERROR or missing node. */
async function hasError(text: string): Promise<boolean> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(xpathTarget.grammarId);
  assert.ok(grammar, 'the xpath grammar did not load');
  const rootNode = runtime.parse(grammar, text);
  assert.ok(rootNode, 'the xpath grammar did not parse');
  const visit = (node: SyntaxNode): boolean => {
    if (node.type === 'ERROR' || (node as unknown as { isMissing?: boolean }).isMissing) {
      return true;
    }
    return node.children.some(visit);
  };
  return visit(rootNode);
}

/** True when some span covers the whole `[start, end)` range. */
function covers(result: HighlightResult, start: number, end: number): boolean {
  return result.spans.some((span) => span.start <= start && span.end >= end);
}

test('an element name is captured as a node test', async () => {
  const result = await highlightXPath(sample);
  const catalog = result.spans.find(
    (span) => span.capture === 'xpath.node_test' && span.start === 2 && span.end === 9,
  );
  assert.ok(catalog, 'no node-test span for the element name');
  assert.deepEqual(catalog.style, { color: 'key' });
});

test('an attribute name is captured as an attribute key', async () => {
  const result = await highlightXPath(sample);
  const status = result.spans.find(
    (span) => span.capture === 'xpath.key.attribute' && span.start === 19 && span.end === 25,
  );
  assert.ok(status, 'no attribute span for @status');
  assert.deepEqual(status.style, { color: 'attribute' });
});

test('a string literal is captured as a string', async () => {
  const result = await highlightXPath(sample);
  const literal = result.spans.find(
    (span) => span.capture === 'xpath.string' && span.start === 26 && span.end === 34,
  );
  assert.ok(literal, 'no string span for the predicate value');
  assert.deepEqual(literal.style, { color: 'string' });
});

test('a number is captured as a number', async () => {
  const text = '//a[1]';
  const result = await highlightXPath(text);
  const number = result.spans.find(
    (span) => span.capture === 'xpath.number' && span.start === 4 && span.end === 5,
  );
  assert.ok(number, 'no number span for the positional predicate');
  assert.deepEqual(number.style, { color: 'number' });
});

test('a function name is captured as a function', async () => {
  const text = 'count(//a)';
  const result = await highlightXPath(text);
  const fn = result.spans.find(
    (span) => span.capture === 'xpath.function' && span.start === 0 && span.end === 5,
  );
  assert.ok(fn, 'no function span for count');
  assert.deepEqual(fn.style, { color: 'type' });
});

test('path and attribute operators are captured as operators', async () => {
  const result = await highlightXPath(sample);
  const descendant = result.spans.find(
    (span) => span.capture === 'xpath.operator.path' && span.start === 0 && span.end === 2,
  );
  assert.ok(descendant, 'no operator span for //');
  assert.deepEqual(descendant.style, { color: 'tag' });
  const slash = result.spans.find(
    (span) => span.capture === 'xpath.operator.path' && span.start === 35 && span.end === 36,
  );
  assert.ok(slash, 'no operator span for /');
  const at = result.spans.find(
    (span) => span.capture === 'xpath.operator.at' && span.start === 18 && span.end === 19,
  );
  assert.ok(at, 'no operator span for @');
  assert.deepEqual(at.style, { color: 'tag' });
});

test('predicate brackets are captured as punctuation', async () => {
  const text = '//a[1]';
  const result = await highlightXPath(text);
  const open = result.spans.find(
    (span) => span.capture === 'xpath.punctuation.bracket' && span.start === 3 && span.end === 4,
  );
  assert.ok(open, 'no punctuation span for [');
  assert.deepEqual(open.style, { color: 'muted' });
  const close = result.spans.find(
    (span) => span.capture === 'xpath.punctuation.bracket' && span.start === 5 && span.end === 6,
  );
  assert.ok(close, 'no punctuation span for ]');
});

test('an axis name is captured as a node test and its separator as an operator', async () => {
  const text = 'child::book/title';
  const result = await highlightXPath(text);
  const axis = result.spans.find(
    (span) => span.capture === 'xpath.node_test' && span.start === 0 && span.end === 5,
  );
  assert.ok(axis, 'no node-test span for the axis name');
  const separator = result.spans.find(
    (span) => span.capture === 'xpath.operator.axis' && span.start === 5 && span.end === 7,
  );
  assert.ok(separator, 'no operator span for ::');
  assert.deepEqual(separator.style, { color: 'tag' });
});

test('a kind test is captured as a node test', async () => {
  const text = '//a/text()';
  const result = await highlightXPath(text);
  const kind = result.spans.find(
    (span) => span.capture === 'xpath.node_test' && span.start === 4 && span.end === 10,
  );
  assert.ok(kind, 'no node-test span for text()');
});

test('the wildcard is captured as a node test', async () => {
  const text = '//a/*';
  const result = await highlightXPath(text);
  const wildcard = result.spans.find(
    (span) => span.capture === 'xpath.node_test' && span.start === 4 && span.end === 5,
  );
  assert.ok(wildcard, 'no node-test span for *');
});

test('every capture of the sample is mapped', async () => {
  const result = await highlightXPath(sample);
  assert.deepEqual(result.unmapped, []);
});

test('a limit: an axis name used as an element does not parse', async () => {
  assert.equal(await hasError('/root/child'), true, 'child as an element should be an ERROR node');
  assert.equal(await hasError('/root/a'), false, '/root/a should parse cleanly');
});

test('a limit: spaces around = do not parse', async () => {
  assert.equal(
    await hasError('//a[ @id = "1" ]'),
    true,
    'spaces around = should be an ERROR node',
  );
  assert.equal(await hasError('//a[@id="1"]'), false, 'no spaces around = should parse cleanly');
});

test('a limit: multi-line input is a single expression', async () => {
  assert.equal(await hasError('//a\n//b'), true, 'two expressions on two lines should be an ERROR node');
});

test('a limit: = is not a token, so it stays plain', async () => {
  const text = '//a[@id="1"]';
  const result = await highlightXPath(text);
  assert.equal(covers(result, 7, 8), false, 'the = operator should not be captured');
});

test('a limit: XPath keyword operators are hidden, so no keyword capture exists', async () => {
  const text = '//a and //b';
  const result = await highlightXPath(text);
  assert.equal(covers(result, 3, 8), false, 'the and operator should not be captured');
  assert.equal(
    result.spans.some((span) => span.capture === 'xpath.keyword'),
    false,
    'the query should not emit a keyword capture',
  );
});

test('a limit: the union | is hidden, so it stays plain', async () => {
  const text = '//a | //b';
  const result = await highlightXPath(text);
  assert.equal(covers(result, 4, 5), false, 'the union | should not be captured');
});

test('an empty value yields no spans', async () => {
  const result = await highlightXPath('');
  assert.deepEqual(result.spans, []);
});
