import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tokenizeMarkupExtension, MarkupToken } from '../../src/targets/xamlMarkup';

/**
 * Pure tests for the XAML markup-extension sub-tokenizer. They use the value
 * text directly, with no grammar: the contract is that a quoted value whose
 * content is exactly one balanced `{...}` group is tokenized, and everything
 * else is left alone.
 */

function tokens(text: string): MarkupToken[] {
  return tokenizeMarkupExtension(text);
}

/** Every token of a markup value, as `capture:text` in document order. */
function parts(text: string): string[] {
  return tokens(text).map((token) => `${token.capture}:${text.slice(token.start, token.end)}`);
}

/** The punctuation of a value, which is the braces: the quotes are the string capture. */
function braces(text: string): string {
  const first = tokens(text)[0];
  const last = tokens(text)[tokens(text).length - 1];
  return `${text.slice(first.start, first.end)}${text.slice(last.start, last.end)}`;
}

test('a simple binding tokenizes as extension, value and punctuation', () => {
  const text = '"{Binding Value}"';
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:Binding',
    'markup.value:Value',
    'markup.punctuation:}',
  ]);
  assert.equal(braces(text), '{}');
});

test('a key keeps the equals sign with the name', () => {
  const text = '"{Binding Path=Items[0], Mode=TwoWay}"';
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:Binding',
    'markup.key:Path=',
    'markup.value:Items',
    'markup.punctuation:[',
    'markup.value:0',
    'markup.punctuation:]',
    'markup.punctuation:,',
    'markup.key:Mode=',
    'markup.value:TwoWay',
    'markup.punctuation:}',
  ]);
});

test('the path after a key is a value, not a key', () => {
  const text = '"{Binding Path=Items[0]}"';
  const path = tokens(text).find((token) => text.slice(token.start, token.end) === 'Items');
  assert.ok(path, 'no token for the path segment');
  assert.equal(path.capture, 'markup.value');
});

test('a static resource value is a value', () => {
  const text = '"{StaticResource Brush}"';
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:StaticResource',
    'markup.value:Brush',
    'markup.punctuation:}',
  ]);
});

test('a quoted string argument is one value token', () => {
  const text = "\"{Binding StringFormat='Hello {0}'}\"";
  const stringToken = tokens(text).find((token) => text.slice(token.start, token.end) === "'Hello {0}'");
  assert.ok(stringToken, 'no token for the quoted string');
  assert.equal(stringToken.capture, 'markup.value');
});

test('a namespaced static value keeps the colon in the name', () => {
  const text = '"{x:Static local:Config.Name}"';
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:x:Static',
    'markup.value:local:Config.Name',
    'markup.punctuation:}',
  ]);
});

test('a nested extension is tokenized recursively', () => {
  const text = '"{Binding Source={StaticResource Model}, Path=Title}"';
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:Binding',
    'markup.key:Source=',
    'markup.punctuation:{',
    'markup.extension:StaticResource',
    'markup.value:Model',
    'markup.punctuation:}',
    'markup.punctuation:,',
    'markup.key:Path=',
    'markup.value:Title',
    'markup.punctuation:}',
  ]);
});

test('a number is a value', () => {
  const text = '"{Binding Offset=42}"';
  const number = tokens(text).find((token) => text.slice(token.start, token.end) === '42');
  assert.ok(number, 'no token for the number');
  assert.equal(number.capture, 'markup.value');
});

test('a negative decimal number is one value', () => {
  const text = '"{Binding Offset=-1.5}"';
  const number = tokens(text).find((token) => text.slice(token.start, token.end) === '-1.5');
  assert.ok(number, 'no token for the number');
  assert.equal(number.capture, 'markup.value');
});

test('an unclosed brace is not a markup extension', () => {
  assert.deepEqual(tokens('"{Binding Value"'), []);
});

test('nested unbalanced braces are not a markup extension', () => {
  assert.deepEqual(tokens('"{Binding {Foo}"'), []);
});

test('an extra closing brace is not a markup extension', () => {
  assert.deepEqual(tokens('"{Binding Value}}"'), []);
});

test('a bare value is not a markup extension', () => {
  assert.deepEqual(tokens('"Hello"'), []);
});

test('text around the braces is not a markup extension', () => {
  assert.deepEqual(tokens('"a {Binding} b"'), []);
});

test('a single-quoted value is tokenized', () => {
  const text = "'{Binding Value}'";
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:Binding',
    'markup.value:Value',
    'markup.punctuation:}',
  ]);
});

test('an empty group yields the braces only', () => {
  assert.deepEqual(parts('"{ }"'), ['markup.punctuation:{', 'markup.punctuation:}']);
});

test('an empty string yields nothing', () => {
  assert.deepEqual(tokens('""'), []);
});

test('offsets follow the base offset', () => {
  const text = '"{Binding Value}"';
  const result = tokenizeMarkupExtension(text, 100);
  // The value is `"{Binding Value}"`: the braces are at 1 and 15.
  assert.deepEqual(
    result.map((token) => `${token.capture}:${token.start}:${token.end}`),
    [
      'markup.punctuation:101:102',
      'markup.extension:102:109',
      'markup.value:110:115',
      'markup.punctuation:115:116',
    ],
  );
  assert.equal(text.slice(1, 2), '{');
  assert.equal(text.slice(15, 16), '}');
});

test('an unexpected character is left plain', () => {
  const text = '"{Binding $}"';
  assert.deepEqual(parts(text), [
    'markup.punctuation:{',
    'markup.extension:Binding',
    'markup.punctuation:$',
    'markup.punctuation:}',
  ]);
});
