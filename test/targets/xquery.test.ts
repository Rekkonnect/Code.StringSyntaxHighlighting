import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { xqueryTarget } from '../../src/targets/xquery';
import { getRuntime, SyntaxNode } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

// The grammar parses this cleanly; every category below is visible in it.
const sample = [
  '(: active products :)',
  'declare variable $label as xs:string := "item";',
  'declare function local:render($product) { <title>{$product/title/text()}</title> };',
  'for $product in //catalog/product',
  'where $product/stock > 0',
  'order by $product/title',
  'return <item>{ $label, local:render($product) }</item>',
].join('\n');

/** Highlights an XQuery value through the real grammar, query and target mapping. */
async function highlightXQuery(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(xqueryTarget.grammarId);
  assert.ok(grammar, 'the xquery grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', xqueryTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: xqueryTarget, value, query });
}

/** Parses text and reports whether the tree contains any ERROR or missing node. */
async function hasError(text: string): Promise<boolean> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(xqueryTarget.grammarId);
  assert.ok(grammar, 'the xquery grammar did not load');
  const rootNode = runtime.parse(grammar, text);
  assert.ok(rootNode, 'the xquery grammar did not parse');
  const visit = (node: SyntaxNode): boolean => {
    if (node.type === 'ERROR' || (node as unknown as { isMissing?: boolean }).isMissing) {
      return true;
    }
    return node.children.some(visit);
  };
  return visit(rootNode);
}

test('a variable name is captured as a variable', async () => {
  const text = 'for $x in //a return $x';
  const result = await highlightXQuery(text);
  const start = text.lastIndexOf('x');
  const variable = result.spans.find(
    (span) => span.capture === 'variable.name' && span.start === start && span.end === start + 1,
  );
  assert.ok(variable, 'no variable span for the return expression');
  assert.deepEqual(variable.style, { color: 'variable' });
});

test('a function name is captured as a function', async () => {
  const text = 'sum(//a)';
  const result = await highlightXQuery(text);
  const fn = result.spans.find(
    (span) => span.capture === 'function.name' && span.start === 0 && span.end === 3,
  );
  assert.ok(fn, 'no function span for sum');
  assert.deepEqual(fn.style, { color: 'command' });
});

test('a keyword token is captured as a keyword', async () => {
  const text = 'for $x in //a return $x';
  const result = await highlightXQuery(text);
  const keyword = result.spans.find(
    (span) => span.capture === 'keyword' && span.start === 0 && span.end === 3,
  );
  assert.ok(keyword, 'no keyword span for for');
  assert.deepEqual(keyword.style, { color: 'keyword', bold: true });
});

test('a string literal is captured as a string', async () => {
  const text = '(: total :) "a"';
  const result = await highlightXQuery(text);
  const quote = text.indexOf('"');
  const inner = quote + 1;
  const literal = result.spans.find(
    (span) => span.capture === 'string' && span.start === inner && span.end === inner + 1,
  );
  assert.ok(literal, 'no string span for the literal text');
  assert.deepEqual(literal.style, { color: 'string' });
});

test('a comment is captured as a comment', async () => {
  const text = '(: total :) 1';
  const result = await highlightXQuery(text);
  const comment = result.spans.find(
    (span) => span.capture === 'comment' && span.start === 0 && span.end === 11,
  );
  assert.ok(comment, 'no comment span');
  assert.deepEqual(comment.style, { color: 'comment', italic: true });
});

test('a number is captured as a number', async () => {
  const text = 'let $x := 1 return $x + 2';
  const result = await highlightXQuery(text);
  const one = result.spans.find(
    (span) => span.capture === 'number' && span.start === text.indexOf('1') && span.end === text.indexOf('1') + 1,
  );
  assert.ok(one, 'no number span for the bound value');
  assert.deepEqual(one.style, { color: 'number' });
});

test('a type name is captured as a type', async () => {
  const text = 'declare variable $x as xs:string := "a"; $x';
  const result = await highlightXQuery(text);
  const start = text.indexOf('xs:string');
  const type = result.spans.find(
    (span) => span.capture === 'type.name' && span.start === start && span.end === start + 9,
  );
  assert.ok(type, 'no type span for the sequence type');
  assert.deepEqual(type.style, { color: 'type' });
});

test('an element name is captured as a tag', async () => {
  const text = '//catalog/product';
  const result = await highlightXQuery(text);
  const element = result.spans.find(
    (span) => span.capture === 'element.name' && span.start === 2 && span.end === 9,
  );
  assert.ok(element, 'no element span for catalog');
  assert.deepEqual(element.style, { color: 'key' });
});

test('a path separator is captured as an operator', async () => {
  const text = '//a/b';
  const result = await highlightXQuery(text);
  const operator = result.spans.find(
    (span) => span.capture === 'operator' && span.start === 3 && span.end === 4,
  );
  assert.ok(operator, 'no operator span for /');
  assert.deepEqual(operator.style, { color: 'tag' });
});

test('a direct attribute name is captured as an attribute', async () => {
  const text = '<item id="1"/>';
  const result = await highlightXQuery(text);
  const name = result.spans.find(
    (span) => span.capture === 'attribute.name' && span.start === 6 && span.end === 8,
  );
  assert.ok(name, 'no attribute span for id');
  assert.deepEqual(name.style, { color: 'attribute' });
  const value = result.spans.find(
    (span) => span.capture === 'string' && span.start === 10 && span.end === 11,
  );
  assert.ok(value, 'no string span for the attribute value');
  assert.deepEqual(value.style, { color: 'string' });
});

test('an enclosed expression brace is captured as punctuation', async () => {
  const text = '<item>{ $label }</item>';
  const result = await highlightXQuery(text);
  const open = result.spans.find(
    (span) => span.capture === 'punctuation' && span.start === 6 && span.end === 7,
  );
  assert.ok(open, 'no punctuation span for the opening brace');
  assert.deepEqual(open.style, { color: 'muted' });
  const close = result.spans.find(
    (span) => span.capture === 'punctuation' && span.start === 15 && span.end === 16,
  );
  assert.ok(close, 'no punctuation span for the closing brace');
});

test('a direct element constructor shows its tag name and text distinctly', async () => {
  const text = '<title>hello</title>';
  const result = await highlightXQuery(text);
  const tag = result.spans.find(
    (span) => span.capture === 'element.name' && span.start === 1 && span.end === 6,
  );
  assert.ok(tag, 'no element span for the tag name');
  assert.deepEqual(tag.style, { color: 'key' });
  const textNode = result.spans.find(
    (span) => span.capture === 'string' && span.start === 7 && span.end === 12,
  );
  assert.ok(textNode, 'no string span for the element text');
  assert.deepEqual(textNode.style, { color: 'string' });
});

test('every capture of the showcase is mapped', async () => {
  const result = await highlightXQuery(sample);
  assert.deepEqual(result.unmapped, []);
});

test('a limit: module namespace does not parse', async () => {
  assert.equal(
    await hasError('module namespace x = "urn:x"; 1'),
    true,
    'module namespace should be an ERROR node',
  );
  assert.equal(
    await hasError('declare namespace x = "urn:x"; 1'),
    false,
    'declare namespace should parse cleanly',
  );
});

test('a limit: the namespace axis does not parse', async () => {
  assert.equal(await hasError('//a/namespace::b'), true, 'the namespace axis should be an ERROR node');
});

test('a limit: the arrow operator does not parse', async () => {
  assert.equal(await hasError('$x => 1'), true, 'the arrow operator should be an ERROR node');
});

test('a limit: a type expression alone does not parse', async () => {
  assert.equal(await hasError('element()*'), true, 'a bare type should be an ERROR node');
  assert.equal(
    await hasError('declare variable $x as xs:string := "a"; $x'),
    false,
    'a type inside a declaration should parse cleanly',
  );
});

test('a limit: a comment alone is not a program', async () => {
  assert.equal(await hasError('(: c :)'), true, 'a comment alone should be an ERROR node');
  assert.equal(await hasError('(: c :) 1'), false, 'a comment next to an expression should parse');
});

test('an empty value yields no spans', async () => {
  const result = await highlightXQuery('');
  assert.deepEqual(result.spans, []);
});
