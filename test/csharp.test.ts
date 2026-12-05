import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lexCSharp } from '../src/csharp';

test('finds regular, verbatim and raw strings', () => {
  const code = String.raw`var a = "one";
var b = @"two ""quoted""";
var c = """
    three
    """;
var d = """single""";`;

  const { strings } = lexCSharp(code);
  assert.equal(strings.length, 4);
  assert.deepEqual(strings.map((literal) => literal.kind), ['regular', 'verbatim', 'raw', 'raw']);

  assert.equal(code.slice(strings[0].contentStart, strings[0].contentEnd), 'one');
  assert.equal(code.slice(strings[1].contentStart, strings[1].contentEnd), 'two ""quoted""');
  assert.equal(code.slice(strings[2].contentStart, strings[2].contentEnd), '\n    three\n    ');
  assert.equal(code.slice(strings[3].contentStart, strings[3].contentEnd), 'single');
});

test('handles escaped quotes and does not treat quotes in comments as strings', () => {
  const code = String.raw`// "not a string"
/* "neither" */
var s = "a \" b";
var t = 'x';`;

  const { strings } = lexCSharp(code);
  assert.equal(strings.length, 1);
  assert.equal(code.slice(strings[0].contentStart, strings[0].contentEnd), String.raw`a \" b`);
});

test('finds interpolation holes in regular interpolated strings', () => {
  const code = 'var s = $"a {x + 1} b {Foo("inner")} c";';
  const { strings } = lexCSharp(code);
  assert.equal(strings.length, 1);

  const outer = strings[0];
  assert.equal(outer.interpolated, true);
  assert.equal(outer.holes.length, 2);
  assert.equal(code.slice(outer.holes[0].start, outer.holes[0].end), '{x + 1}');
  assert.equal(code.slice(outer.holes[1].start, outer.holes[1].end), '{Foo("inner")}');
});

test('finds interpolation holes in raw interpolated strings', () => {
  const code = 'var s = $$"""{"value": {{x}}}""";';
  const { strings } = lexCSharp(code);
  assert.equal(strings.length, 1);
  assert.equal(strings[0].kind, 'raw');
  assert.equal(strings[0].holes.length, 1);
  assert.equal(code.slice(strings[0].holes[0].start, strings[0].holes[0].end), '{{x}}');
});

test('handles verbatim interpolated prefix order', () => {
  for (const prefix of ['@$', '$@']) {
    const code = `var s = ${prefix}"a {x} b";`;
    const { strings } = lexCSharp(code);
    assert.equal(strings.length, 1, prefix);
    assert.equal(strings[0].kind, 'verbatim');
    assert.equal(strings[0].interpolated, true);
    assert.equal(strings[0].holes.length, 1);
  }
});

test('empty strings have sane boundaries', () => {
  const code = 'var a = ""; var b = @"";';
  const { strings } = lexCSharp(code);
  assert.equal(strings.length, 2);
  for (const literal of strings) {
    assert.equal(literal.contentEnd, literal.contentStart);
  }
});

test('an unterminated regular string does not swallow the next line', () => {
  const code = 'var s = "oops\nvar t = "fine";';
  const { strings } = lexCSharp(code);
  assert.equal(strings.length, 2);
  assert.equal(code.slice(strings[1].contentStart, strings[1].contentEnd), 'fine');
});

test('tokens around literals skip the literal contents', () => {
  const code = 'Foo = """a ; } ( = b"""; Bar();';
  const { tokens } = lexCSharp(code);
  assert.deepEqual(
    tokens.map((token) => token.text),
    ['Foo', '=', ';', 'Bar', '(', ')', ';'],
  );
});
