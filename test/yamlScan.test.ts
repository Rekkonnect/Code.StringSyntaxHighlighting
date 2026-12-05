import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanYamlScalars } from '../src/yamlScan';

test('block scalars are reported with their path and dedented content', () => {
  const text = [
    'name: x',
    'notes: |',
    '  # Heading',
    '',
    '    indented code',
    'other: 1',
  ].join('\n');
  const [, notes] = scanYamlScalars(text);

  assert.deepEqual(notes.path, ['notes']);
  assert.equal(notes.style, 'block');
  assert.deepEqual(
    notes.lines.map((line) => line.text),
    ['# Heading', '', '  indented code'],
  );
  assert.equal(text.slice(notes.start, notes.headerEnd), '|');
  assert.equal(notes.contentStart, text.indexOf('  # Heading'));
  assert.equal(text.slice(notes.contentEnd - 3, notes.contentEnd), 'ode');
  assert.equal(notes.lines[0].sourceStart, text.indexOf('# Heading'));
});

test('sequence items and nested keys build the path', () => {
  const text = [
    'items:',
    '  - body: plain',
    '    md: |',
    '      **bold**',
    '  - md: |',
    '      second',
    'last: "done"',
  ].join('\n');
  const scalars = scanYamlScalars(text);

  assert.deepEqual(
    scalars.map((scalar) => scalar.path),
    [['items', '[]', 'body'], ['items', '[]', 'md'], ['items', '[]', 'md'], ['last']],
  );
  assert.equal(scalars[1].lines[0].text, '**bold**');
  assert.equal(scalars[2].lines[0].text, 'second');
});

test('a key at the same column as a sequence is its parent', () => {
  const scalars = scanYamlScalars(['key:', '- a', '- b', 'other: c'].join('\n'));
  assert.deepEqual(
    scalars.map((scalar) => scalar.path),
    [['key', '[]'], ['key', '[]'], ['other']],
  );
});

test('literal blocks keep chomping and explicit indentation indicators', () => {
  const text = ['a: |-', '   two spaces', 'b: |2', '    body', 'c: x'].join('\n');
  const [a, b, c] = scanYamlScalars(text);
  assert.equal(a.lines[0].text, 'two spaces');
  assert.equal(b.lines[0].text, '  body');
  assert.equal(c.path.join('.'), 'c');
});

test('quoted scalars use the text between the quotes', () => {
  const scalars = scanYamlScalars(`single: 'a # b'\ndouble: "c"  # comment\nkey: "it's"`);
  assert.deepEqual(
    scalars.map((scalar) => [scalar.style, scalar.lines[0].text]),
    [
      ['single', 'a # b'],
      ['double', 'c'],
      ['double', "it's"],
    ],
  );
});

test('quoted scalars decode escapes and doubled quotes', () => {
  const escaped = scanYamlScalars('key: "line\\nnext"')[0];
  assert.equal(escaped.value?.text, 'line\nnext');
  // The decoded newline maps to the backslash that produced it.
  assert.equal(escaped.value?.offsets[4], 'key: "line\\nnext"'.indexOf('\\'));

  const doubled = scanYamlScalars("key: 'it''s'")[0];
  assert.equal(doubled.value?.text, "it's");
  // The decoded quote maps to the first of the two source characters.
  assert.equal(doubled.value?.offsets[2], "key: 'it''s'".indexOf("''"));
});

test('multi-line quoted scalars are reported with their lines joined', () => {
  const text = ['key: "first', 'bogus: not-a-key', 'end"', 'after: "x"'].join('\n');
  const scalars = scanYamlScalars(text);
  assert.deepEqual(
    scalars.map((scalar) => scalar.path),
    [['key'], ['after']],
  );
  assert.equal(scalars[0].value?.text, 'first bogus: not-a-key end');
});

test('plain scalars drop trailing comments', () => {
  const scalars = scanYamlScalars(['key: value # note', 'next: 2'].join('\n'));
  assert.deepEqual(
    scalars.map((scalar) => [scalar.path.join('.'), scalar.lines[0].text]),
    [
      ['key', 'value'],
      ['next', '2'],
    ],
  );
});

test('a plain scalar that continues on the next line is reported as one value', () => {
  const text = ['key: first line', '  second line', 'next: 2'].join('\n');
  const scalars = scanYamlScalars(text);

  assert.deepEqual(
    scalars.map((scalar) => scalar.path.join('.')),
    ['key', 'next'],
  );
  const key = scalars[0];
  assert.equal(key.value?.text, 'first line second line');
  assert.equal(key.lines.map((line) => line.text).join('|'), 'first line|second line');
  assert.equal(key.end, text.indexOf('second line') + 'second line'.length);

  // A blank line inside the scalar becomes a newline.
  const blankBetween = ['key: first', '', '  second', 'next: 2'].join('\n');
  assert.equal(scanYamlScalars(blankBetween)[0].value?.text, 'first\nsecond');
});

test('folded block scalars join their lines with spaces and keep blank lines', () => {
  const text = ['folded: >', '  one', '  # two', 'next: |', '  # heading'].join('\n');
  const scalars = scanYamlScalars(text);
  assert.deepEqual(
    scalars.map((scalar) => [scalar.path.join('.'), scalar.style]),
    [
      ['folded', 'block'],
      ['next', 'block'],
    ],
  );
  assert.equal(scalars[0].value?.text, 'one # two');
  assert.equal(scalars[0].lines.map((line) => line.text).join('|'), 'one|# two');
  assert.equal(scalars[1].lines[0].text, '# heading');

  const blank = ['f: >', '  one', '', '  two'].join('\n');
  assert.equal(scanYamlScalars(blank)[0].value?.text, 'one\ntwo');
});

test('aliases are not reported, because they point at another node', () => {
  const scalars = scanYamlScalars(['base: &b text', 'copy: *b', 'other: x'].join('\n'));
  assert.deepEqual(
    scalars.map((scalar) => scalar.path.join('.')),
    ['base', 'other'],
  );
});

test('a multi-line flow collection is skipped with all of its lines', () => {
  const text = [
    'list: [',
    '  first,',
    "  it's, # comment with a quote",
    '  "last: not a key"',
    ']',
    'map: {',
    '  inner: value',
    '}',
    'name: done',
  ].join('\n');
  assert.deepEqual(
    scanYamlScalars(text).map((scalar) => scalar.path.join('.')),
    ['name'],
  );
});

test('a key with its value on the following indented line', () => {
  const scalars = scanYamlScalars(['key:', '  some text', 'after: y'].join('\n'));
  assert.deepEqual(
    scalars.map((scalar) => [scalar.path.join('.'), scalar.lines[0].text]),
    [
      ['key', 'some text'],
      ['after', 'y'],
    ],
  );
});

test('comments, document markers, anchors and tags', () => {
  const text = [
    '# top comment',
    '---',
    'first: &anchor !!str |',
    '  body',
    '...',
    '---',
    'second: !tag "x"',
  ].join('\r\n');
  const scalars = scanYamlScalars(text);
  assert.deepEqual(
    scalars.map((scalar) => [scalar.path.join('.'), scalar.style]),
    [
      ['first', 'block'],
      ['second', 'double'],
    ],
  );
  assert.equal(scalars[0].lines[0].text, 'body');
});

test('flow collections and byte order marks', () => {
  const scalars = scanYamlScalars('﻿list: [a, b]\nmap: {k: v}\nname: n');
  assert.deepEqual(scalars.map((scalar) => scalar.path), [['name']]);
});

test('an empty block scalar is reported without lines', () => {
  const [scalar] = scanYamlScalars('notes: |\nnext: 1');
  assert.equal(scalar.path.join('.'), 'notes');
  assert.deepEqual(scalar.lines, []);
  assert.equal(scalar.contentStart, scalar.contentEnd);
});
