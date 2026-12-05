import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { jsonTarget } from '../../src/targets/json';
import { findTarget, findTargetId } from '../../src/targets';
import { getRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

const sample = '{"name": "demo", "count": 3, "enabled": true, "extra": null}';
const commented = '{\n  // note\n  "a": "x\\ny"\n}';

/** Highlights a JSON value through the real grammar, query and target mapping. */
async function highlightJson(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(jsonTarget.grammarId);
  assert.ok(grammar, 'the json grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', jsonTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: jsonTarget, value, query });
}

test('an object key is captured as a key', async () => {
  const result = await highlightJson(sample);
  const start = sample.indexOf('"name"');
  const key = result.spans.find(
    (span) => span.capture === 'string.special.key' && span.start === start && span.end === start + 6,
  );
  assert.ok(key, 'no key span for the object key');
  assert.deepEqual(key.style, { color: 'key' });
});

test('a string value is captured as a string', async () => {
  const result = await highlightJson(sample);
  const start = sample.indexOf('"demo"');
  const string = result.spans.find(
    (span) => span.capture === 'string' && span.start === start && span.end === start + 6,
  );
  assert.ok(string, 'no string span for the value');
  assert.deepEqual(string.style, { color: 'string' });
});

test('a number is captured as a number', async () => {
  const result = await highlightJson(sample);
  const start = sample.indexOf('3');
  const number = result.spans.find(
    (span) => span.capture === 'number' && span.start === start && span.end === start + 1,
  );
  assert.ok(number, 'no number span for the count value');
  assert.deepEqual(number.style, { color: 'number' });
});

test('true and null share the constant.builtin capture', async () => {
  const result = await highlightJson(sample);
  const trueStart = sample.indexOf('true');
  const nullStart = sample.indexOf('null');
  const literals = result.spans.filter((span) => span.capture === 'constant.builtin');
  assert.equal(literals.length, 2, 'expected one span each for true and null');
  assert.ok(literals.some((span) => span.start === trueStart && span.end === trueStart + 4));
  assert.ok(literals.some((span) => span.start === nullStart && span.end === nullStart + 4));
  for (const span of literals) {
    assert.deepEqual(span.style, { color: 'boolean' });
  }
});

test('a comment is captured as a comment', async () => {
  const result = await highlightJson(commented);
  const start = commented.indexOf('// note');
  const comment = result.spans.find(
    (span) => span.capture === 'comment' && span.start === start && span.end === start + 7,
  );
  assert.ok(comment, 'no comment span for the JSONC comment');
  assert.deepEqual(comment.style, { color: 'comment', italic: true });
});

test('an escape sequence is unmapped and stays plain', async () => {
  const result = await highlightJson(commented);
  assert.ok(result.unmapped.includes('escape'), 'the query should produce an unmapped escape capture');
  assert.equal(
    result.spans.some((span) => span.capture === 'escape'),
    false,
    'the unmapped escape should not produce a span',
  );
});

test('the jsonc alias resolves to the json target', () => {
  assert.ok(jsonTarget.aliases.includes('jsonc'));
  assert.equal(findTarget('JSONC'), jsonTarget);
  assert.equal(findTargetId('jsonc'), 'json');
});

test('an empty value yields no spans', async () => {
  const result = await highlightJson('');
  assert.deepEqual(result.spans, []);
});
