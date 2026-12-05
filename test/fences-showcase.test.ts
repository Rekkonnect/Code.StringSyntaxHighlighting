import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { analyzeText, LiteralAnalysis, TargetResolver } from '../src/analyze';
import { getRuntime } from '../src/treesitter';
import { cssTarget } from '../src/targets/css';
import { jsonTarget } from '../src/targets/json';

/**
 * Regression test for the markdown-fences showcase.
 *
 * MarkdownFencesShowcase.cs is an indented C# raw string (closing indent 12),
 * so every fence block is dedented. A fence span must land on the source
 * characters it names: a running-offset mapping drifts left by the indent on
 * every line. The expected colours come from the targets' own capture maps,
 * not from the implementation's output.
 */

// Compiled to out/test, so the repository root is two levels up.
const root = path.resolve(__dirname, '..', '..');
const showcase = readFileSync(path.join(root, 'showcase', 'embedded', 'MarkdownFencesShowcase.cs'), 'utf8');

const resolve: TargetResolver = async (target) =>
  target.name === 'Instructions'
    ? {
        syntaxes: [{ syntax: 'markdown', evidence: '[StringSyntax("markdown")]' }],
        definition: 'MarkdownFencesShowcase.cs:11',
      }
    : { syntaxes: [] };

async function analyzeShowcase(): Promise<LiteralAnalysis> {
  const runtime = await getRuntime();
  const analysis = await analyzeText(showcase, {
    enabledSyntaxes: [],
    honorLangComments: true,
    interpolatedStrings: true,
    maxLiteralLength: 200000,
    resolve,
    runtime,
  });
  const literal = analysis.literals.find((item) => item.target.name === 'Instructions');
  assert.ok(literal, 'the markdown literal was analyzed');
  return literal;
}

/** Every span whose range is exactly the token at `start`. */
function exactSpans(literal: LiteralAnalysis, start: number, token: string) {
  return literal.spans.filter((span) => span.start === start && span.end === start + token.length);
}

/** The index of `token` at or after `from`; the test fails when it is absent. */
function indexOfFrom(text: string, token: string, from: number): number {
  const index = text.indexOf(token, from);
  assert.ok(index >= from, `${token} is not in the showcase after offset ${from}`);
  return index;
}

test('the css fence styles the selector tag, class name and pseudo class', async () => {
  const literal = await analyzeShowcase();
  const selector = indexOfFrom(showcase, 'a.link:hover', 0);

  const tag = exactSpans(literal, selector, 'a');
  assert.equal(tag.length, 1, 'the selector tag must be one span');
  assert.equal(tag[0].style.color, cssTarget.captures['tag'].color);

  // The css query captures the `class_name` node, which excludes the leading
  // `.` (an unmapped punctuation delimiter), so the class selector's styled
  // span covers exactly the class name.
  const className = exactSpans(literal, selector + 2, 'link');
  assert.equal(className.length, 1, 'the class name must be one span');
  assert.equal(className[0].style.color, cssTarget.captures['property'].color);

  const pseudo = exactSpans(literal, selector + 7, 'hover');
  assert.equal(pseudo.length, 1, 'the pseudo class must be one span');
  assert.equal(pseudo[0].style.color, cssTarget.captures['attribute'].color);
});

test('the css fence styles the property name', async () => {
  const literal = await analyzeShowcase();
  const selector = indexOfFrom(showcase, 'a.link:hover', 0);
  const property = indexOfFrom(showcase, 'color', selector);

  const span = exactSpans(literal, property, 'color');
  assert.equal(span.length, 1, 'the property name must be one span');
  assert.equal(span[0].style.color, cssTarget.captures['property'].color);
});

test('the json fence styles a value string and a key as one span each', async () => {
  const literal = await analyzeShowcase();

  const value = exactSpans(literal, showcase.indexOf('"catalog"'), '"catalog"');
  assert.equal(value.length, 1, 'the value string must be one span');
  assert.equal(value[0].style.color, jsonTarget.captures['string'].color);

  const key = exactSpans(literal, showcase.indexOf('"service"'), '"service"');
  assert.equal(key.length, 1, 'the key must be one span');
  assert.equal(key[0].style.color, jsonTarget.captures['string.special.key'].color);
});
