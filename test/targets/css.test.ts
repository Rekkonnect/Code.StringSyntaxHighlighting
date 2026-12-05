import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { cssTarget } from '../../src/targets/css';
import { getRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

const sample = '/* link */\na.link:hover { color: #fff; margin: 0 auto; }';

/** Highlights a CSS value through the real grammar, query and target mapping. */
async function highlightCss(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(cssTarget.grammarId);
  assert.ok(grammar, 'the css grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', cssTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: cssTarget, value, query });
}

test('a selector tag is captured as a tag', async () => {
  const result = await highlightCss(sample);
  const start = sample.indexOf('a.link');
  const tag = result.spans.find((span) => span.capture === 'tag' && span.start === start && span.end === start + 1);
  assert.ok(tag, 'no tag span for the selector');
  assert.deepEqual(tag.style, { color: 'tag' });
});

test('a property name is captured as a property', async () => {
  const result = await highlightCss(sample);
  const start = sample.indexOf('color');
  const property = result.spans.find((span) => span.capture === 'property' && span.start === start);
  assert.ok(property, 'no property span for the property name');
  assert.deepEqual(property.style, { color: 'key' });
});

test('a number is captured as a number', async () => {
  const result = await highlightCss(sample);
  const start = sample.indexOf('0 auto');
  const number = result.spans.find(
    (span) => span.capture === 'number' && span.start === start && span.end === start + 1,
  );
  assert.ok(number, 'no number span for the margin value');
  assert.deepEqual(number.style, { color: 'number' });
});

test('a comment is captured as a comment', async () => {
  const result = await highlightCss(sample);
  const comment = result.spans.find((span) => span.capture === 'comment');
  assert.ok(comment, 'no comment span');
  assert.equal(comment.start, 0);
  assert.equal(comment.end, sample.indexOf('\n'));
  assert.deepEqual(comment.style, { color: 'comment', italic: true });
});

test('a capture absent from the mapping stays plain', async () => {
  const result = await highlightCss(sample);
  assert.ok(result.unmapped.includes('punctuation.bracket'), 'the query should produce an unmapped bracket capture');
  const brace = sample.indexOf('{');
  assert.equal(
    result.spans.some((span) => span.start <= brace && brace < span.end),
    false,
    'the unmapped bracket should not produce a span',
  );
});

test('an empty value yields no spans', async () => {
  const result = await highlightCss('');
  assert.deepEqual(result.spans, []);
});
