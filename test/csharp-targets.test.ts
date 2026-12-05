import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeText, TargetResolver } from '../src/analyze';
import { styleAt } from '../src/style';
import { getRuntime } from '../src/treesitter';

/**
 * A C# literal whose `[StringSyntax]` id names a shipped tree-sitter target must
 * be highlighted by that target's grammar and query, with spans mapped back to
 * the source characters. The runtime is injected, so the pipeline stays free of
 * filesystem access; the real runtime is used here because a grammar is needed.
 */
const options = (resolve: TargetResolver, overrides: Partial<Parameters<typeof analyzeText>[1]> = {}) => ({
  enabledSyntaxes: [],
  honorLangComments: true,
  interpolatedStrings: true,
  maxLiteralLength: 200000,
  resolve,
  ...overrides,
});

const attributeResolver = (syntax: string): TargetResolver => async () => ({
  syntaxes: [{ syntax, evidence: `[StringSyntax("${syntax}")]` }],
});

test('a C# literal with [StringSyntax("css")] is highlighted by the css target', async () => {
  const code = String.raw`Stylesheet = """
      /* link */
      a.link:hover { color: #ffffff; }
      """;`;
  const analysis = await analyzeText(code, options(attributeResolver('css'), { runtime: await getRuntime() }));

  assert.equal(analysis.literals.length, 1);
  const literal = analysis.literals[0];
  assert.equal(literal.reason, 'attribute');
  assert.equal(literal.syntax, 'css');
  assert.equal(literal.colorizer, 'css');

  const comment = code.indexOf('/* link */');
  assert.equal(styleAt(literal.spans, comment + 1)?.color, 'comment');

  const tag = code.indexOf('a.link');
  assert.equal(styleAt(literal.spans, tag)?.color, 'tag');

  const property = code.indexOf('color');
  assert.equal(styleAt(literal.spans, property)?.color, 'key');

  const color = code.indexOf('#ffffff');
  assert.equal(styleAt(literal.spans, color)?.color, 'number');
});

test('a C# literal with [StringSyntax("json")] is highlighted by the json target', async () => {
  const code = String.raw`Manifest = """
      {
        "service": "catalog",
        "replicas": 3
      }
      """;`;
  const analysis = await analyzeText(code, options(attributeResolver('json'), { runtime: await getRuntime() }));

  assert.equal(analysis.literals.length, 1);
  const literal = analysis.literals[0];
  assert.equal(literal.reason, 'attribute');
  assert.equal(literal.syntax, 'json');
  assert.equal(literal.colorizer, 'json');

  const key = code.indexOf('"service"');
  assert.equal(styleAt(literal.spans, key + 1)?.color, 'key');

  const value = code.indexOf('"catalog"');
  assert.equal(styleAt(literal.spans, value + 1)?.color, 'string');

  const number = code.indexOf('3');
  assert.equal(styleAt(literal.spans, number)?.color, 'number');
});

test('a C# literal with an unknown syntax stays unsupported', async () => {
  const analysis = await analyzeText('Foo = """x""";', options(attributeResolver('cobol'), { runtime: await getRuntime() }));
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].syntax, 'cobol');
  assert.deepEqual(analysis.literals[0].spans, []);
});

test('a C# literal naming a target but running without a runtime stays unsupported', async () => {
  const analysis = await analyzeText('Foo = """x""";', options(attributeResolver('css')));
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.deepEqual(analysis.literals[0].spans, []);
});

test('a lang comment naming a target is highlighted by that target', async () => {
  const code = 'var x = /*lang=css*/ """a { color: red; }""";';
  const analysis = await analyzeText(code, options(attributeResolver('css'), { runtime: await getRuntime() }));
  assert.equal(analysis.literals[0].reason, 'lang-comment');
  assert.equal(analysis.literals[0].colorizer, 'css');
  const property = code.indexOf('color');
  assert.equal(styleAt(analysis.literals[0].spans, property)?.color, 'key');
});
