import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { mergeSpans, StyleSpec, styleAt } from '../src/style';
import { jsonPointerColorizer } from '../src/syntaxes/jsonpointer';

function lines(text: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    result.push({ text: line, sourceStart: offset });
    offset += line.length + 1;
  }
  return result;
}

function styles(text: string) {
  const ranges = mergeSpans(jsonPointerColorizer.colorize(lines(text)), 0, text.length, []);
  return (needle: string, delta = 0): StyleSpec | undefined => {
    const offset = text.indexOf(needle);
    assert.notEqual(offset, -1, `missing ${needle}`);
    return styleAt(ranges, offset + delta);
  };
}

test('jsonpointer leading slash is plain, tokens are keys and numbers', () => {
  const text = '/store/book/0/a~1b';
  const style = styles(text);

  assert.equal(style('/')?.color, 'fg', 'the leading slash stays plain');
  assert.equal(style('/store', 1)?.color, 'key');
  assert.equal(style('book')?.color, 'key');
  assert.equal(style('0')?.color, 'number');
  assert.equal(style('a~1b', 0)?.color, 'key');
  assert.equal(style('a~1b', 3)?.color, 'key');
});

test('jsonpointer escape sequences take the string colour', () => {
  const text = '/a~1b/m~0n';
  const style = styles(text);

  assert.equal(style('~1')?.color, 'string');
  assert.equal(style('~0')?.color, 'string');
});

test('the empty pointer produces no span', () => {
  assert.deepEqual(jsonPointerColorizer.colorize(lines('')), []);
});

test('a lone slash is plain and produces no token span', () => {
  const text = '/';
  const style = styles(text);

  assert.equal(style('/')?.color, 'fg');
  assert.equal(jsonPointerColorizer.colorize(lines('/')).length, 1, 'only the base span');
});
