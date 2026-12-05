import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { sparqlTarget } from '../../src/targets/sparql';
import { getRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

const sample = 'PREFIX ex: <http://example.org/> SELECT ?s WHERE { ?s ex:p "x" . } LIMIT 10 # note';

/** Highlights a SPARQL value through the real grammar, query and target mapping. */
async function highlightSparql(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(sparqlTarget.grammarId);
  assert.ok(grammar, 'the sparql grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', sparqlTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: sparqlTarget, value, query });
}

test('SELECT is captured as a keyword', async () => {
  const result = await highlightSparql(sample);
  const start = sample.indexOf('SELECT');
  const keyword = result.spans.find(
    (span) => span.capture === 'keyword' && span.start === start && span.end === start + 'SELECT'.length,
  );
  assert.ok(keyword, 'no keyword span for SELECT');
  assert.deepEqual(keyword.style, { color: 'keyword', bold: true });
});

test('a variable is captured as a variable', async () => {
  const result = await highlightSparql(sample);
  const start = sample.indexOf('?s');
  const variable = result.spans.find(
    (span) => span.capture === 'variable' && span.start === start && span.end === start + '?s'.length,
  );
  assert.ok(variable, 'no variable span for ?s');
  assert.deepEqual(variable.style, { color: 'variable' });
});

test('a string literal is captured as a string', async () => {
  const result = await highlightSparql(sample);
  const start = sample.indexOf('"x"');
  const string = result.spans.find(
    (span) => span.capture === 'string' && span.start === start && span.end === start + '"x"'.length,
  );
  assert.ok(string, 'no string span for "x"');
  assert.deepEqual(string.style, { color: 'string' });
});

test('a comment is captured as a comment', async () => {
  const result = await highlightSparql(sample);
  const comment = result.spans.find((span) => span.capture === 'comment');
  assert.ok(comment, 'no comment span');
  assert.equal(comment.start, sample.indexOf('# note'));
  assert.equal(comment.end, sample.length);
  assert.deepEqual(comment.style, { color: 'comment', italic: true });
});

test('a limit number is captured as a number', async () => {
  const result = await highlightSparql(sample);
  const start = sample.indexOf('10');
  const number = result.spans.find(
    (span) => span.capture === 'number' && span.start === start && span.end === start + '10'.length,
  );
  assert.ok(number, 'no number span for the LIMIT value');
  assert.deepEqual(number.style, { color: 'number' });
});

test('a capture absent from the mapping stays plain', async () => {
  const result = await highlightSparql(sample);
  assert.ok(result.unmapped.includes('punctuation.delimiter'), 'the query should produce an unmapped delimiter capture');
  // The statement terminator, not the dot inside "example.org".
  const dot = sample.indexOf('.', sample.indexOf('"x"'));
  assert.equal(
    result.spans.some((span) => span.start <= dot && dot < span.end),
    false,
    'the unmapped delimiter should not produce a span',
  );
});

test('an empty value yields no spans', async () => {
  const result = await highlightSparql('');
  assert.deepEqual(result.spans, []);
});
