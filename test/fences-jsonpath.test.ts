import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { SyntaxSpan, mergeSpans, styleAt } from '../src/style';
import { jsonPathColorizer } from '../src/syntaxes/jsonpath';
import { jsonPointerColorizer } from '../src/syntaxes/jsonpointer';
import { markdownColorizer } from '../src/syntaxes/markdown';

/**
 * A ```jsonpath or ```jsonpointer fence inside a markdown literal must be
 * colored by its own hand colorizer, with the same spans the bare text gets.
 * The markdown colorizer hands the block lines their document `sourceStart`, so
 * the fence spans land on the same characters as the bare text's.
 */

function lines(text: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    result.push({ text: line, sourceStart: offset });
    offset += line.length + 1;
  }
  return result;
}

function signature(spans: readonly SyntaxSpan[]): unknown[] {
  return spans.map((span) => [
    span.start,
    span.end,
    span.style.color ?? null,
    span.style.bold ?? false,
    span.style.italic ?? false,
  ]);
}

/** The fence content's spans, in coordinates relative to the content start. */
async function fencedSpans(syntax: string, body: string): Promise<SyntaxSpan[]> {
  const markdown = '```' + syntax + '\n' + body + '\n```';
  const document = lines(markdown);
  const context = (await markdownColorizer.prepare?.(document)) ?? undefined;
  const contentStart = document[1].sourceStart;
  const contentEnd = contentStart + document[1].text.length;
  const spans = markdownColorizer.colorize(document, context).filter(
    (span) => span.priority >= 30 && span.start >= contentStart && span.end <= contentEnd,
  );
  return spans.map((span) => ({ ...span, start: span.start - contentStart, end: span.end - contentStart }));
}

test('a jsonpath fence in a markdown literal matches the bare text', async () => {
  const body = '$.store.book[?(@.price < 10)].title';
  const fence = await fencedSpans('jsonpath', body);
  const bare = jsonPathColorizer.colorize(lines(body));
  assert.deepEqual(signature(fence), signature(bare));

  const markdown = '```jsonpath\n' + body + '\n```';
  const ranges = mergeSpans(
    markdownColorizer.colorize(lines(markdown), (await markdownColorizer.prepare?.(lines(markdown))) ?? undefined),
    0,
    markdown.length,
    [],
  );
  assert.equal(styleAt(ranges, markdown.indexOf('$'))?.color, 'variable');
  assert.equal(styleAt(ranges, markdown.indexOf('?'))?.color, 'keyword');
  assert.equal(styleAt(ranges, markdown.indexOf('10'))?.color, 'number');
});

test('a jsonpointer fence in a markdown literal matches the bare text', async () => {
  const body = '/store/book/0/a~1b';
  const fence = await fencedSpans('jsonpointer', body);
  const bare = jsonPointerColorizer.colorize(lines(body));
  assert.deepEqual(signature(fence), signature(bare));

  const markdown = '```jsonpointer\n' + body + '\n```';
  const ranges = mergeSpans(
    markdownColorizer.colorize(lines(markdown), (await markdownColorizer.prepare?.(lines(markdown))) ?? undefined),
    0,
    markdown.length,
    [],
  );
  assert.equal(styleAt(ranges, markdown.indexOf('store'))?.color, 'key');
  assert.equal(styleAt(ranges, markdown.indexOf('0'))?.color, 'number');
  assert.equal(styleAt(ranges, markdown.indexOf('~1'))?.color, 'string');
});
