import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { kqlTarget } from '../../src/targets/kql';
import { findTarget, findTargetId } from '../../src/targets';
import { getRuntime, SyntaxNode } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

// The grammar parses this cleanly; `take` is deliberately absent (see below).
const sample = 'StormEvents | where State == "TEXAS"';

/** Highlights a KQL value through the real grammar, query and target mapping. */
async function highlightKql(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(kqlTarget.grammarId);
  assert.ok(grammar, 'the kql grammar did not load');
  const query = readFileSync(path.join(root, 'grammars', 'queries', kqlTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: kqlTarget, value, query });
}

/** Parses text and reports whether the tree contains any ERROR or missing node. */
async function hasError(text: string): Promise<boolean> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(kqlTarget.grammarId);
  assert.ok(grammar, 'the kql grammar did not load');
  const rootNode = runtime.parse(grammar, text);
  assert.ok(rootNode, 'the kql grammar did not parse');
  const visit = (node: SyntaxNode): boolean => {
    if (node.type === 'ERROR' || (node as unknown as { isMissing?: boolean }).isMissing) {
      return true;
    }
    return node.children.some(visit);
  };
  return visit(rootNode);
}

test('a where operator is captured as a keyword operator', async () => {
  const result = await highlightKql(sample);
  const start = sample.indexOf('where');
  const operator = result.spans.find(
    (span) => span.capture === 'keyword.operator' && span.start === start && span.end === start + 'where'.length,
  );
  assert.ok(operator, 'no keyword.operator span for where');
  assert.deepEqual(operator.style, { color: 'keyword' });
});

test('a column name is captured as a variable', async () => {
  const result = await highlightKql(sample);
  const start = sample.indexOf('State');
  const variable = result.spans.find(
    (span) => span.capture === 'variable' && span.start === start && span.end === start + 'State'.length,
  );
  assert.ok(variable, 'no variable span for State');
  assert.deepEqual(variable.style, { color: 'variable' });
});

test('a string literal is captured as a string', async () => {
  const result = await highlightKql(sample);
  const start = sample.indexOf('"TEXAS"');
  const string = result.spans.find(
    (span) => span.capture === 'string' && span.start === start && span.end === start + '"TEXAS"'.length,
  );
  assert.ok(string, 'no string span for "TEXAS"');
  assert.deepEqual(string.style, { color: 'string' });
});

test('the kusto alias denotes the same target', () => {
  assert.ok(kqlTarget.aliases.includes('kusto'));
  assert.equal(findTarget('KUSTO'), kqlTarget);
  assert.equal(findTargetId('kusto'), 'kql');
});

test('a capture absent from the mapping stays plain', async () => {
  const result = await highlightKql(sample);
  assert.ok(result.unmapped.includes('punctuation.delimiter'), 'the query should produce an unmapped delimiter capture');
  const pipe = sample.indexOf('|');
  assert.equal(
    result.spans.some((span) => span.start <= pipe && pipe < span.end),
    false,
    'the unmapped pipe delimiter should not produce a span',
  );
});

test('an empty value yields no spans', async () => {
  const result = await highlightKql('');
  assert.deepEqual(result.spans, []);
});

test('the known-good input parses without ERROR nodes', async () => {
  assert.equal(await hasError(sample), false, 'the clean sample should have no ERROR node');
});

test('take is a documented limit: the grammar reports it as an ERROR', async () => {
  assert.equal(await hasError('StormEvents | take 10'), true, 'take should produce an ERROR node in this grammar');
});
