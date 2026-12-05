import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildContentLines } from '../src/content';
import { lexCSharp } from '../src/csharp';

function linesOf(code: string, index = 0) {
  const { strings } = lexCSharp(code);
  assert.ok(strings[index]);
  return buildContentLines(code, strings[index]);
}

test('raw strings are dedented using the closing delimiter indentation', () => {
  const code = ['var s = """', '    # Hi', '    - item', '    """;'].join('\n');
  const lines = linesOf(code);
  assert.deepEqual(lines.map((line) => line.text), ['# Hi', '- item']);
  assert.equal(code.slice(lines[0].sourceStart, lines[0].sourceStart + 4), '# Hi');
  assert.equal(code.slice(lines[1].sourceStart, lines[1].sourceStart + 6), '- item');
});

test('raw strings with deeper indentation keep relative indentation', () => {
  const code = ['var s = """', '            # Hi', '              - item', '            """;'].join('\n');
  const lines = linesOf(code);
  assert.deepEqual(lines.map((line) => line.text), ['# Hi', '  - item']);
});

test('single-line raw strings are not treated as padding', () => {
  const code = 'var s = """# Hi""";';
  assert.deepEqual(linesOf(code).map((line) => line.text), ['# Hi']);
});

test('verbatim multiline strings are not dedented', () => {
  const code = 'var s = @"# Hi\n  - item";';
  assert.deepEqual(linesOf(code).map((line) => line.text), ['# Hi', '  - item']);
});

test('interpolation holes become spaces of the same length', () => {
  const code = 'var s = $"a {x + 1} b";';
  const lines = linesOf(code);
  const expected = 'a {x + 1} b';
  assert.equal(lines[0].text.length, expected.length);
  assert.equal(lines[0].text.indexOf('b'), expected.indexOf('b'));
  assert.equal(lines[0].text.replace(/ /g, ''), 'ab');
});

test('raw strings with CRLF have correct source offsets', () => {
  const code = 'var s = """\r\n    # Hi\r\n    """;';
  const lines = linesOf(code);
  assert.deepEqual(lines.map((line) => line.text), ['# Hi']);
  assert.notEqual(code.slice(lines[0].sourceStart, lines[0].sourceStart + 1), '\r');
  assert.equal(code.slice(lines[0].sourceStart, lines[0].sourceStart + 4), '# Hi');
});
