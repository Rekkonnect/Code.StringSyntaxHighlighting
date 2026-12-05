import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeText, TargetResolver } from '../src/analyze';
import { ContentLine } from '../src/content';
import { normalizeEnabledSyntaxes } from '../src/enabled';
import { highlightFence, prepareFences } from '../src/fences';
import { mergeSpans, styleAt } from '../src/style';
import { fenceColorizers } from '../src/syntaxes/markdown';
import { getRuntime } from '../src/treesitter';
import { resolveTarget } from '../src/targets';

/**
 * The csharp target: the tree-sitter C# grammar colours C# named by its id, by
 * one of its aliases (cs, C#, c-sharp), in any case, in a `[StringSyntax]`
 * attribute, a markdown fence or an enabledSyntaxes entry.
 */

const snippet = [
  'public sealed class Product',
  '{',
  '    public string Name { get; init; } = "";',
  '}',
].join('\n');

function lines(text: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    result.push({ text: line, sourceStart: offset });
    offset += line.length + 1;
  }
  return result;
}

const attribute = (syntax: string): TargetResolver => async () => ({
  syntaxes: [{ syntax, evidence: `[StringSyntax("${syntax}")]` }],
});

test('every C# name denotes the csharp target', () => {
  for (const name of ['csharp', 'CSharp', 'cs', 'CS', 'C#', 'c-sharp']) {
    assert.equal(resolveTarget(name)?.target?.id, 'csharp', name);
  }
});

test('a [StringSyntax] literal named with any C# name is highlighted by the C# grammar', async () => {
  const code = String.raw`Source = """
    ${snippet.split('\n').join('\n    ')}
    """;`;
  const runtime = await getRuntime();

  for (const name of ['csharp', 'C#', 'cs']) {
    const analysis = await analyzeText(code, {
      enabledSyntaxes: [],
      honorLangComments: true,
      interpolatedStrings: true,
      maxLiteralLength: 200000,
      resolve: attribute(name),
      runtime,
    });
    assert.equal(analysis.literals.length, 1, name);
    const literal = analysis.literals[0];
    assert.equal(literal.reason, 'attribute', name);
    assert.ok(literal.spans.length > 0, name);

    assert.equal(styleAt(literal.spans, code.indexOf('class'))?.color, 'keyword', `${name}: class`);
    assert.equal(styleAt(literal.spans, code.indexOf('Product'))?.color, 'type', `${name}: Product`);
  }
});

test('a markdown fence in any C# spelling is highlighted by the C# grammar', async () => {
  const runtime = await getRuntime();
  for (const info of ['csharp', 'cs', 'C#']) {
    const text = '```' + info + '\n' + snippet + '\n```';
    const document = lines(text);
    const context = await prepareFences(document, runtime, fenceColorizers());
    const prepared = context.get(0);
    assert.ok(prepared, `the ${info} fence was not prepared`);

    const spans = highlightFence(document, prepared, runtime, fenceColorizers());
    const ranges = mergeSpans(spans, 0, text.length, []);
    assert.equal(styleAt(ranges, text.indexOf('class'))?.color, 'keyword', `${info}: class`);
    assert.equal(styleAt(ranges, text.indexOf('Product'))?.color, 'type', `${info}: Product`);
  }
});

test('enabledSyntaxes accepts every C# name and keeps one csharp entry', () => {
  assert.deepEqual([...new Set(normalizeEnabledSyntaxes(['C#', 'cs', 'csharp']))], ['csharp']);
});
