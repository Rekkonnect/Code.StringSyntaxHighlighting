import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { promqlTarget } from '../../src/targets/promql';
import { getRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

// Known-good input: this grammar parses it without ERROR nodes.
const sample = 'sum(rate(http_requests_total{job="api"}[5m])) by (job)';

/** Highlights a PromQL value through the real grammar, query and target mapping. */
async function highlightPromql(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(promqlTarget.grammarId);
  assert.ok(grammar, 'the promql grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', promqlTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: promqlTarget, value, query });
}

test('a metric name is captured as a variable', async () => {
  const result = await highlightPromql(sample);
  const start = sample.indexOf('http_requests_total');
  const metric = result.spans.find(
    (span) => span.capture === 'metric_name' && span.start === start && span.end === start + 'http_requests_total'.length,
  );
  assert.ok(metric, 'no metric_name span');
  assert.deepEqual(metric.style, { color: 'variable' });
});

test('a function name is captured as a function', async () => {
  const result = await highlightPromql(sample);
  const start = sample.indexOf('sum');
  const fn = result.spans.find(
    (span) => span.capture === 'function_name' && span.start === start && span.end === start + 'sum'.length,
  );
  assert.ok(fn, 'no function_name span for sum');
  assert.deepEqual(fn.style, { color: 'command' });
});

test('a label value is captured as a string', async () => {
  const result = await highlightPromql(sample);
  const start = sample.indexOf('"api"');
  const labelValue = result.spans.find(
    (span) => span.capture === 'label_value' && span.start === start && span.end === start + '"api"'.length,
  );
  assert.ok(labelValue, 'no label_value span for "api"');
  assert.deepEqual(labelValue.style, { color: 'string' });
});

test('a duration unit is captured as a number', async () => {
  const result = await highlightPromql(sample);
  const start = sample.indexOf('[5m]') + 2;
  const unit = result.spans.find(
    (span) => span.capture === 'number' && span.start === start && span.end === start + 'm'.length,
  );
  assert.ok(unit, 'no number span for the m unit');
  assert.deepEqual(unit.style, { color: 'number' });
});

test('a float literal and an operator are captured', async () => {
  const result = await highlightPromql('1 + 2.5 * 3');
  const float = result.spans.find((span) => span.capture === 'float_literal' && span.start === 4 && span.end === 7);
  assert.ok(float, 'no float_literal span for 2.5');
  assert.deepEqual(float.style, { color: 'number' });
  const plus = result.spans.find((span) => span.capture === 'operator' && span.start === 2 && span.end === 3);
  assert.ok(plus, 'no operator span for +');
  assert.deepEqual(plus.style, { color: 'keyword' });
});

test('a string literal is captured as a string', async () => {
  const result = await highlightPromql('label_replace(v, "dst", "$1", "src", "(.*)")');
  const start = result.spans.findIndex((span) => span.capture === 'string_literal');
  assert.ok(start >= 0, 'no string_literal span');
  assert.deepEqual(result.spans[start].style, { color: 'string' });
});

test('offset is captured as a keyword', async () => {
  const result = await highlightPromql('http_requests_total offset 5m');
  const start = result.spans.find((span) => span.capture === 'keyword');
  assert.ok(start, 'no keyword span for offset');
  assert.deepEqual(start.style, { color: 'keyword', bold: true });
});

test('a comment is captured as a comment', async () => {
  const result = await highlightPromql('sum(x) # note');
  const comment = result.spans.find((span) => span.capture === 'comment');
  assert.ok(comment, 'no comment span');
  assert.deepEqual(comment.style, { color: 'comment', italic: true });
});

test('end() is styled as a function', async () => {
  const result = await highlightPromql('end()');
  // Alone, `end()` parses as a function_call; the grammar only exposes the
  // anonymous `end()` token in some contexts, which the query also captures.
  const fn = result.spans.find(
    (span) => (span.capture === 'function' || span.capture === 'function_name') && span.start === 0 && span.end === 3,
  );
  assert.ok(fn, 'no function span for end()');
  assert.deepEqual(fn.style, { color: 'command' });
});

test('a capture absent from the mapping stays plain', async () => {
  const result = await highlightPromql(sample);
  assert.ok(result.unmapped.includes('punctuation.bracket'), 'the query should produce an unmapped bracket capture');
  const brace = sample.indexOf('{');
  assert.equal(
    result.spans.some((span) => span.start <= brace && brace < span.end),
    false,
    'the unmapped brace should not produce a span',
  );
});

test('an empty value yields no spans', async () => {
  const result = await highlightPromql('');
  assert.deepEqual(result.spans, []);
});

test('the regex keywords are a documented limit: `and` produces no span', async () => {
  const result = await highlightPromql('a and b');
  const and = 'a and b'.indexOf('and');
  assert.equal(
    result.spans.some((span) => span.start <= and && and < span.end),
    false,
    'and is a regex token with no child node, so it must stay plain',
  );
  assert.equal(result.unmapped.includes('and'), false, 'the query never captures and');
});
