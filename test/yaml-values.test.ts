import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeYamlText, SchemaRoot } from '../src/yamlAnalyze';
import { scanYamlScalars } from '../src/yamlScan';
import { styleAt } from '../src/style';

/**
 * The value model for the YAML forms the scanner previously skipped.
 * Folded blocks, multi-line scalars and decoded escapes are rebuilt as a
 * logical value with a per-character source map, so a colorizer's spans land
 * on the source characters.
 */

const schemaUri = 'file:///schemas/values.schema.json';

const schema: SchemaRoot = {
  uri: schemaUri,
  root: {
    type: 'object',
    properties: {
      folded: { type: 'string', contentMediaType: 'text/markdown' },
      multi: { type: 'string', contentMediaType: 'text/markdown' },
      quoted: { type: 'string', contentMediaType: 'text/markdown' },
      single: { type: 'string', contentMediaType: 'text/markdown' },
      blank: { type: 'string', contentMediaType: 'text/markdown' },
    },
  },
};

const options = {
  enabledSyntaxes: [] as string[],
  maxLiteralLength: 200000,
  schemas: [schema],
};

test('a folded block joins its lines with a space mapped to no source', () => {
  const text = ['folded: >', '  one', '  two', 'next: x'].join('\n');
  const [folded] = scanYamlScalars(text);
  assert.ok(folded.value);
  assert.equal(folded.value.text, 'one two');
  const space = folded.value.text.indexOf(' ');
  assert.equal(folded.value.offsets[space], -1);
  // The characters that come from the source keep their offsets.
  assert.equal(folded.value.offsets[0], text.indexOf('one'));
  assert.equal(folded.value.offsets[4], text.indexOf('two'));
});

test('a folded block keeps blank lines as newlines', () => {
  const text = ['folded: >', '  one', '', '  two'].join('\n');
  const [folded] = scanYamlScalars(text);
  assert.ok(folded.value);
  assert.equal(folded.value.text, 'one\ntwo');
  assert.equal(folded.value.offsets[3], -1);
});

test('a multi-line plain scalar joins its continuation lines', () => {
  const text = ['multi: first line', '  second **bold**', 'next: x'].join('\n');
  const [multi] = scanYamlScalars(text);
  assert.ok(multi.value);
  assert.equal(multi.value.text, 'first line second **bold**');
  assert.equal(multi.value.offsets[10], -1);
  assert.equal(multi.value.offsets[11], text.indexOf('second'));
});

test('double-quoted escapes are decoded with the C dialect', () => {
  const cases: Array<[string, string]> = [
    ['key: "a\\nb"', 'a\nb'],
    ['key: "a\\tb"', 'a\tb'],
    ['key: "a\\\\b"', 'a\\b'],
    ['key: "a\\"b"', 'a"b'],
    ['key: "\\u0041"', 'A'],
    ['key: "\\x41"', 'A'],
  ];
  for (const [source, expected] of cases) {
    const [scalar] = scanYamlScalars(source);
    assert.ok(scalar.value, source);
    assert.equal(scalar.value.text, expected, source);
    // Every decoded character maps to the escape's backslash, not to nothing.
    assert.ok(scalar.value.offsets.every((offset) => offset >= 0), source);
  }
});

test("single-quoted '' decodes to one quote mapped to the two source characters", () => {
  const source = "key: 'it''s'";
  const [scalar] = scanYamlScalars(source);
  assert.ok(scalar.value);
  assert.equal(scalar.value.text, "it's");
  assert.equal(scalar.value.offsets[2], source.indexOf("''"));
  assert.equal(source[scalar.value.offsets[2]], "'");
  assert.equal(source[scalar.value.offsets[2] + 1], "'");
});

test('multi-line quoted scalars fold their line breaks to spaces', () => {
  const text = ['quoted: "first', '  second **bold**"'].join('\n');
  const [quoted] = scanYamlScalars(text);
  assert.ok(quoted.value);
  assert.equal(quoted.value.text, 'first second **bold**');
  assert.equal(quoted.value.offsets[5], -1);
});

test('a folded block is colorized from the folded value, not the source lines', () => {
  const text = ['folded: >', '  # Heading', '  body **bold**', 'next: x'].join('\n');
  const analysis = analyzeYamlText(text, options);
  const folded = analysis.literals.find((literal) => literal.target.name === 'folded');

  assert.ok(folded);
  assert.equal(folded.colorizer, 'markdown');
  // The heading marker is on the first content line.
  assert.equal(styleAt(folded.spans, text.indexOf('# Heading') + 2)?.color, 'keyword');
  // The bold marker is on the second content line, across the folded space.
  assert.equal(styleAt(folded.spans, text.indexOf('**bold**') + 1)?.bold, true);
});

test('a multi-line plain scalar is colorized from the joined value', () => {
  const text = ['multi: first line', '  second **bold**', 'next: x'].join('\n');
  const analysis = analyzeYamlText(text, options);
  const multi = analysis.literals.find((literal) => literal.target.name === 'multi');

  assert.ok(multi);
  assert.equal(multi.colorizer, 'markdown');
  assert.equal(styleAt(multi.spans, text.indexOf('**bold**') + 1)?.bold, true);
});

test('a double-quoted scalar maps decoded escapes back to the source', () => {
  const text = 'quoted: "a\\nb **bold**"';
  const analysis = analyzeYamlText(text, options);
  const quoted = analysis.literals.find((literal) => literal.target.name === 'quoted');

  assert.ok(quoted);
  assert.equal(quoted.colorizer, 'markdown');
  // The bold span lands on the source characters of `**bold**`.
  assert.equal(styleAt(quoted.spans, text.indexOf('**bold**') + 1)?.bold, true);
});

test("a single-quoted scalar maps a decoded quote back to its source", () => {
  const text = "single: 'it''s **bold**'";
  const analysis = analyzeYamlText(text, options);
  const single = analysis.literals.find((literal) => literal.target.name === 'single');

  assert.ok(single);
  assert.equal(single.colorizer, 'markdown');
  assert.equal(styleAt(single.spans, text.indexOf('**bold**') + 1)?.bold, true);
});

test('a folded block with a blank line keeps its newline and stays one literal', () => {
  const text = ['blank: >', '  # one', '', '  two', 'next: x'].join('\n');
  const analysis = analyzeYamlText(text, options);
  const blank = analysis.literals.find((literal) => literal.target.name === 'blank');

  assert.ok(blank);
  assert.equal(blank.colorizer, 'markdown');
  assert.equal(styleAt(blank.spans, text.indexOf('# one') + 2)?.color, 'keyword');
  // `two` starts a new line, so it is normal text rather than part of the heading.
  assert.equal(styleAt(blank.spans, text.indexOf('two'))?.color, 'fg');
});
