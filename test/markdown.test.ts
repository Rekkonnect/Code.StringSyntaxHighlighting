import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { mergeSpans, StyleSpec, styleAt, StyledRange } from '../src/style';
import { parseMarkdown } from '../src/syntaxes/markdown';

function lines(markdown: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const text of markdown.split('\n')) {
    result.push({ text, sourceStart: offset });
    offset += text.length + 1;
  }
  return result;
}

function ranges(markdown: string, holes: Array<{ start: number; end: number }> = []): StyledRange[] {
  return mergeSpans(parseMarkdown(lines(markdown)), 0, markdown.length, holes);
}

function style(markdown: string, needle: string, delta = 0): StyleSpec | undefined {
  const offset = markdown.indexOf(needle);
  assert.notEqual(offset, -1, `missing ${needle}`);
  return styleAt(ranges(markdown), offset + delta);
}

test('headings, markers and inline emphasis compose', () => {
  const markdown = '# Hello **world**';
  const heading = style(markdown, 'Hello');
  assert.equal(heading?.color, 'keyword');
  assert.equal(heading?.bold, true);
  assert.equal(heading?.underline, true);

  const bold = style(markdown, 'world');
  assert.equal(bold?.color, 'keyword');
  assert.equal(bold?.bold, true);

  const marker = style(markdown, '**');
  assert.equal(marker?.color, 'muted');
});

test('inline code is shielded from emphasis', () => {
  const markdown = 'Use `**not bold**` now';
  const code = style(markdown, '**not bold**');
  assert.equal(code?.color, 'code');
  assert.equal(code?.background, 'code');
  assert.equal(code?.bold, undefined);
});

test('fenced code blocks are not parsed as markdown', () => {
  const markdown = ['# Title', '```', '**not bold**', '```', 'after'].join('\n');
  const code = style(markdown, '**not bold**');
  assert.equal(code?.color, 'code');
  assert.equal(code?.background, 'code');
  assert.equal(code?.bold, undefined);

  const after = style(markdown, 'after');
  assert.equal(after?.color, 'fg');
  assert.equal(after?.bold, undefined);

  const fence = style(markdown, '```');
  assert.equal(fence?.color, 'muted');
});

test('links distinguish label, destination and delimiters', () => {
  const markdown = 'See [docs](https://example.com) now';
  const label = style(markdown, 'docs');
  assert.equal(label?.color, 'link');
  assert.equal(label?.underline, true);

  const destination = style(markdown, 'https://example.com');
  assert.equal(destination?.color, 'muted');
  assert.equal(destination?.underline, true);

  const bracket = style(markdown, '[');
  assert.equal(bracket?.color, 'muted');
});

test('emphasis works but intraword underscores do not', () => {
  const markdown = '**bold** and *italic* and foo_bar_baz';
  assert.equal(style(markdown, 'bold')?.bold, true);
  assert.equal(style(markdown, 'italic')?.italic, true);
  assert.equal(style(markdown, 'bar')?.italic, undefined);
});

test('a bold link keeps the link colour', () => {
  const markdown = '# [docs](https://example.com)';
  const label = style(markdown, 'docs');
  assert.equal(label?.color, 'link');
  assert.equal(label?.underline, true);
  assert.equal(label?.bold, true);
});

test('list, task, quote and rule markers', () => {
  const list = style('- item', '-');
  assert.equal(list?.color, 'muted');
  assert.equal(style('- item', 'item')?.color, 'fg');

  const task = style('- [x] done', '[x]');
  assert.equal(task?.color, 'link');
  assert.equal(task?.bold, true);

  const quoteMarker = style('> quote', '>');
  assert.equal(quoteMarker?.color, 'muted');
  assert.equal(style('> quote', 'quote')?.color, 'muted');

  assert.equal(style('---', '---')?.color, 'muted');
});

test('tables style pipes and inline content', () => {
  const markdown = ['| A | B |', '| --- | --- |', '| **c** | d |'].join('\n');
  assert.equal(style(markdown, '| A')?.color, 'muted');
  assert.equal(style(markdown, '**c**')?.bold, true);
});

test('interpolation holes are not styled', () => {
  const markdown = 'Hello world';
  const offset = markdown.indexOf('world');
  const result = ranges(markdown, [{ start: offset, end: markdown.length }]);
  assert.equal(styleAt(result, offset), undefined);
  assert.equal(styleAt(result, 0)?.color, 'fg');
});

test('setext headings', () => {
  const markdown = 'Title\n===\n\nnext';
  const title = style(markdown, 'Title');
  assert.equal(title?.color, 'keyword');
  assert.equal(title?.bold, true);
  assert.equal(style(markdown, '===')?.color, 'muted');
});

