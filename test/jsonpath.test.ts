import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { mergeSpans, StyleSpec, styleAt } from '../src/style';
import { jsonPathColorizer } from '../src/syntaxes/jsonpath';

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
  const ranges = mergeSpans(jsonPathColorizer.colorize(lines(text)), 0, text.length, []);
  return (needle: string, delta = 0): StyleSpec | undefined => {
    const offset = text.indexOf(needle);
    assert.notEqual(offset, -1, `missing ${needle}`);
    return styleAt(ranges, offset + delta);
  };
}

test('jsonpath root, dot names, filter marker and numbers', () => {
  const text = '$.store.book[?(@.price < 10)].title';
  const style = styles(text);

  assert.equal(style('$')?.color, 'variable');
  assert.equal(style('.store', 1)?.color, 'key');
  assert.equal(style('book')?.color, 'key');
  assert.equal(style('.')?.color, 'keyword', 'the dot operator is an operator');
  assert.equal(style('?')?.color, 'keyword');
  assert.equal(style('?')?.bold, true);
  assert.equal(style('@')?.color, 'variable');
  assert.equal(style('<')?.color, 'keyword');
  assert.equal(style('10')?.color, 'number');
  assert.equal(style('title')?.color, 'key');
});

test('jsonpath brackets, parentheses and commas are plain', () => {
  const text = 'length(@.items, 2)';
  const style = styles(text);

  assert.equal(style('(')?.color, 'fg');
  assert.equal(style(')')?.color, 'fg');
  assert.equal(style(',')?.color, 'fg');
});

test('jsonpath descendant operator and wildcard', () => {
  const text = '$..author';
  const style = styles(text);

  assert.equal(style('..')?.color, 'keyword');
  assert.equal(style('author')?.color, 'key');

  const wildcard = styles('$.store[*]');
  assert.equal(wildcard('*')?.color, 'keyword');
  assert.equal(wildcard('store')?.color, 'key');
});

test('jsonpath bracket names are keys', () => {
  const text = "$['store'][\"book\"][0]";
  const style = styles(text);

  assert.equal(style("'store'")?.color, 'key');
  assert.equal(style('"book"')?.color, 'key');
  assert.equal(style('0')?.color, 'number');
});

test('jsonpath slices are numbers around a colon operator', () => {
  const text = '$[0:2]';
  const style = styles(text);

  assert.equal(style('0')?.color, 'number');
  assert.equal(style(':')?.color, 'keyword');
  assert.equal(style('2')?.color, 'number');

  const openEnded = styles('$[1:]');
  assert.equal(openEnded('1')?.color, 'number');
  assert.equal(openEnded(':')?.color, 'keyword');
});

test('jsonpath filter with &&, a string literal and booleans', () => {
  const text = '$.items[?(@.price < 10 && @.stock > 0 && @.active == true)]';
  const style = styles(text);

  assert.equal(style('&&')?.color, 'keyword');
  assert.equal(style('<')?.color, 'keyword');
  assert.equal(style('>')?.color, 'keyword');
  assert.equal(style('10')?.color, 'number');
  assert.equal(style('true')?.color, 'boolean');

  const literal = styles('$.items[?(@.name == "Ada")]');
  assert.equal(literal('"Ada"')?.color, 'string');

  const nul = styles('$.items[?(@.name == null)]');
  assert.equal(nul('null')?.color, 'boolean');
});

test('jsonpath function names are commands when called', () => {
  const text = 'length(@.items)';
  const style = styles(text);

  assert.equal(style('length')?.color, 'command');
  assert.equal(style('length')?.bold, true);
  assert.equal(style('@')?.color, 'variable');
  assert.equal(style('items')?.color, 'key');
});
