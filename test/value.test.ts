import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildValue, hasInterpolation, mapValueRange, ValueDialect } from '../src/value';

function value(content: string, dialect: ValueDialect, contentStart = 0) {
  return buildValue({ content, contentStart, dialect });
}

function codes(text: string): number[] {
  const result: number[] = [];
  for (let i = 0; i < text.length; i++) {
    result.push(text.charCodeAt(i));
  }
  return result;
}

test('the none dialect keeps the content exactly as written', () => {
  const result = value('a\\nb\\t', 'none');
  assert.equal(result.text, 'a\\nb\\t');
  assert.deepEqual(result.offsets, [0, 1, 2, 3, 4, 5]);
});

test('the c dialect decodes escapes', () => {
  const result = value('\\n\\t\\r\\\\\\"\\\'', 'c');
  assert.equal(result.text, '\n\t\r\\"\'');
  // Each decoded character is anchored to the backslash that produced it.
  assert.deepEqual(result.offsets, [0, 2, 4, 6, 8, 10]);
});

test('the c dialect decodes hex and unicode escapes', () => {
  const result = value('\\x41\\u0042\\u{43}', 'c');
  assert.equal(result.text, 'ABC');
  assert.deepEqual(result.offsets, [0, 4, 10]);
});

test('the c dialect keeps an unknown escape as written', () => {
  const result = value('a\\qb', 'c');
  assert.equal(result.text, 'a\\qb');
  assert.deepEqual(result.offsets, [0, 1, 2, 3]);
});

test('the c dialect keeps a hex escape without digits as written', () => {
  const result = value('\\xzz', 'c');
  assert.equal(result.text, '\\xzz');
  assert.deepEqual(result.offsets, [0, 1, 2, 3]);
});

test('the c dialect keeps a trailing backslash as written', () => {
  const result = value('end\\', 'c');
  assert.equal(result.text, 'end\\');
});

test('the c dialect decodes octal escapes', () => {
  const result = value('\\0\\101', 'c');
  assert.equal(result.text, '\0A');
});

test('the python dialect decodes octal, hex and unicode escapes', () => {
  const result = value('\\101\\x42\\u0043\\U0001F600', 'python');
  assert.equal(result.text, 'ABC\u{1F600}');
});

test('the python dialect drops a line continuation', () => {
  const result = value('a\\\nb', 'python');
  assert.equal(result.text, 'ab');
});

test('the ruby-double dialect decodes its escape set', () => {
  const result = value('\\e\\s\\u{1F600}\\101', 'ruby-double');
  assert.equal(result.text, '\x1b \u{1F600}A');
});

test('the ruby-single dialect only escapes backslash and single quote', () => {
  const result = value("a\\'b\\\"c", 'ruby-single');
  assert.equal(result.text, "a'b\\\"c");
});

test('the go-interpreted dialect decodes escapes', () => {
  const result = value('\\a\\x41\\U0001F600\\101', 'go-interpreted');
  assert.equal(result.text, '\x07A\u{1F600}A');
});

test('the rust dialect decodes escapes and a line continuation', () => {
  const result = value('\\0\\x41\\u{1F600}\\\n   x', 'rust');
  assert.equal(result.text, '\0A\u{1F600}x');
});

test('the java-text-block dialect decodes escapes and suppresses a line break', () => {
  const result = value('\\s\\b\\f\\\n   x', 'java-text-block');
  assert.equal(result.text, ' \b\fx');
});

test('the kotlin dialect decodes escapes including a dollar sign', () => {
  const result = value('\\$\\u0041', 'kotlin');
  assert.equal(result.text, '$A');
});

test('the kotlin dialect keeps an octal escape as written', () => {
  const result = value('\\101', 'kotlin');
  assert.equal(result.text, '\\101');
});

test('the elixir dialect decodes its escape set', () => {
  const result = value('\\d\\x{41}\\u{1F600}', 'elixir');
  assert.equal(result.text, '\x7fA\u{1F600}');
});

test('the js-template dialect decodes escapes and a line continuation', () => {
  const result = value('\\0\\u{1F600}\\\n  x', 'js-template');
  assert.equal(result.text, '\0\u{1F600}x');
});

test('offsets follow the source when the content starts later in the document', () => {
  const result = value('a\\nb', 'c', 10);
  assert.equal(result.text, 'a\nb');
  assert.deepEqual(result.offsets, [10, 11, 13]);
});

test('interpolation holes become spaces with no source offset', () => {
  const result = buildValue({ content: 'a${x}b', contentStart: 0, dialect: 'kotlin', holes: [{ start: 1, end: 5 }] });
  assert.equal(result.text, 'a    b');
  assert.deepEqual(result.offsets, [0, -1, -1, -1, -1, 5]);
  assert.deepEqual(result.holes, [{ start: 1, end: 5 }]);
  assert.equal(hasInterpolation(result), true);
});

test('newlines inside an interpolation hole are kept', () => {
  // `${x\ny}` spans source offsets 1..7: five hole characters plus the newline.
  const result = buildValue({
    content: 'a${x\ny}b',
    contentStart: 0,
    dialect: 'kotlin',
    holes: [{ start: 1, end: 7 }],
  });
  assert.equal(result.text, 'a   \n  b');
  assert.deepEqual(result.offsets, [0, -1, -1, -1, -1, -1, -1, 7]);
});

test('a value without holes is not interpolated', () => {
  assert.equal(hasInterpolation(value('plain', 'none')), false);
});

test('mapValueRange maps a plain range back to the source', () => {
  const result = value('hello', 'none');
  assert.deepEqual(mapValueRange(result, 1, 4), { start: 1, end: 4 });
});

test('mapValueRange anchors a decoded escape to its source text', () => {
  // Source `a\nb` where `\n` is two source characters at offsets 1..2.
  const result = value('a\\nb', 'c');
  assert.deepEqual(mapValueRange(result, 1, 2), { start: 1, end: 2 });
});

test('mapValueRange anchors an interpolation hole to its source text', () => {
  const result = buildValue({ content: 'a${x}b', contentStart: 0, dialect: 'kotlin', holes: [{ start: 1, end: 5 }] });
  assert.deepEqual(mapValueRange(result, 1, 5), { start: 1, end: 5 });
});

test('mapValueRange covers a whole literal that contains inserted characters', () => {
  const result = value('a\\nb', 'c');
  assert.deepEqual(mapValueRange(result, 0, 3), { start: 0, end: 4 });
});

test('mapValueRange collapses an empty range', () => {
  const result = value('abc', 'none');
  assert.deepEqual(mapValueRange(result, 2, 2), { start: 2, end: 2 });
});

test('non-ASCII content keeps one offset per code unit', () => {
  const text = 'é\u{1F600}';
  const result = value(text, 'none');
  assert.equal(result.text, text);
  // é is one code unit, the emoji is two: the map is per code unit, not per code point.
  assert.deepEqual(result.offsets, [0, 1, 2]);
  assert.deepEqual(codes(text), [0xe9, 0xd83d, 0xde00]);
});
