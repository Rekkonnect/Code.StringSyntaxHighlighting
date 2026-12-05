import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { analyzeText, TargetResolver } from '../src/analyze';
import { analyzeHostText } from '../src/denotation';
import { normalizeEnabledSyntaxes } from '../src/enabled';
import { prepareFences, resolveFenceGrammar } from '../src/fences';
import { elixirHost } from '../src/hosts/elixir';
import { javaHost } from '../src/hosts/java';
import { javascriptHost } from '../src/hosts/javascript';
import { rubyHost } from '../src/hosts/ruby';
import { languageAliases, normalizeLanguageName } from '../src/languageAliases';
import { findColorizer, supportedSyntaxIds } from '../src/syntaxes';
import { fenceColorizers } from '../src/syntaxes/markdown';
import { getRuntime, loadManifest, TreeSitterRuntime } from '../src/treesitter';
import { resolveTarget } from '../src/targets';
import { shippedTargetIds } from '../src/targets/registry';

/** A runtime with no grammars: the colorizers used here need none. */
function runtime(): TreeSitterRuntime {
  return {
    ready: false,
    error: 'not used',
    root: '.',
    failed: new Set<string>(),
    loadGrammar: async () => undefined,
    grammar: () => undefined,
    parse: () => undefined,
    compileQuery: () => undefined,
    runQuery: () => [],
  };
}

async function hostAnalysis(text: string, host = rubyHost) {
  return analyzeHostText(text, {
    host,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
}

test('every alias canonical id is a shipped syntax or grammar', () => {
  const root = path.resolve(__dirname, '..', '..');
  const manifest = loadManifest(root);
  assert.ok(manifest.ok, manifest.error ?? 'the grammar manifest must load');
  const grammarIds = new Set((manifest.manifest ?? { grammars: [] }).grammars.map((entry) => entry.id));
  const known = new Set([...supportedSyntaxIds, ...shippedTargetIds, ...grammarIds]);
  const missing = [...languageAliases]
    .filter(([, canonical]) => !known.has(canonical))
    .map(([name, canonical]) => `${name} -> ${canonical}`);
  assert.deepEqual(missing, [], 'every alias must resolve to a shipped id');
});

test('normalizeLanguageName trims, lowercases, drops a leading dot and resolves aliases', () => {
  assert.equal(normalizeLanguageName(' SQL '), 'sql');
  assert.equal(normalizeLanguageName('.SQL'), 'sql');
  assert.equal(normalizeLanguageName('js'), 'javascript');
  assert.equal(normalizeLanguageName('text/markdown'), 'markdown');
  assert.equal(normalizeLanguageName('Cobol'), 'cobol');
  assert.equal(normalizeLanguageName('   '), undefined);
});

test('C# names resolve to the csharp target, not to a colorizer', () => {
  for (const name of ['cs', 'C#', 'CSharp', 'c-sharp']) {
    assert.equal(resolveTarget(name)?.target?.id, 'csharp', name);
    assert.equal(findColorizer(name), undefined, name);
  }
});

test('heredoc identifiers denote their language in any case', async () => {
  for (const marker of ['<<~sql', '<<~Sql', '<<-SQL']) {
    const identifier = marker.slice(2);
    const text = `q = ${marker}\nSELECT 1\n${identifier}\n`;
    const literal = (await hostAnalysis(text)).literals[0];
    assert.equal(literal?.reason, 'heredoc', marker);
    assert.equal(literal?.syntax, 'sql', marker);
    assert.ok((literal?.spans.length ?? 0) > 0, marker);
  }
});

test('a GQL tag denotes graphql in any case', async () => {
  for (const tag of ['GQL', 'gql']) {
    const text = `const q = ${tag}\`\nquery { users { id } }\n\`;`;
    const literal = (await hostAnalysis(text, javascriptHost)).literals[0];
    assert.equal(literal?.reason, 'tagged-template', tag);
    assert.equal(literal?.syntax, 'graphql', tag);
    assert.ok((literal?.spans.length ?? 0) > 0, tag);
  }
});

test('elixir sigils denote sql in any case', async () => {
  for (const sigil of ['~Sql', '~sql']) {
    const text = `q = ${sigil}(SELECT 1)`;
    const literal = (await hostAnalysis(text, elixirHost)).literals[0];
    assert.equal(literal?.reason, 'tagged-template', sigil);
    assert.equal(literal?.syntax, 'sql', sigil);
    assert.ok((literal?.spans.length ?? 0) > 0, sigil);
  }
});

test('a directive comment names its language in any case', async () => {
  const text = '// language=SQL\nString q = "SELECT 1";';
  const literal = (await hostAnalysis(text, javaHost)).literals[0];
  assert.equal(literal?.reason, 'comment-directive');
  assert.equal(literal?.syntax, 'sql');
  assert.ok((literal?.spans.length ?? 0) > 0);
});

test('an @Language annotation names its language in any case', async () => {
  const text = '@Language("sql")\nString q = "SELECT 1";';
  const literal = (await hostAnalysis(text, javaHost)).literals[0];
  assert.equal(literal?.reason, 'annotation');
  assert.equal(literal?.syntax, 'sql');
  assert.ok((literal?.spans.length ?? 0) > 0);
});

test('a [StringSyntax] attribute names its language in any case', async () => {
  const code = String.raw`Query = "SELECT 1";`;
  const resolve: TargetResolver = async () => ({
    syntaxes: [{ syntax: 'SQL', evidence: '[StringSyntax("SQL")]' }],
    definition: 'probe.cs:1',
  });
  const literal = (
    await analyzeText(code, {
      enabledSyntaxes: [],
      honorLangComments: true,
      interpolatedStrings: true,
      maxLiteralLength: 200000,
      resolve,
      runtime: await getRuntime(),
    })
  ).literals[0];
  assert.equal(literal?.reason, 'attribute');
  assert.equal(literal?.colorizer, 'sql');
  assert.ok((literal?.spans.length ?? 0) > 0);
});

test('a fence info string names its grammar in any case', async () => {
  const runtime = await getRuntime();
  const colorizers = fenceColorizers();
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['SQL', 'sql'],
    ['Sql', 'sql'],
    ['js', 'javascript'],
    ['TS', 'typescript'],
  ];
  for (const [info, expected] of cases) {
    const grammar = resolveFenceGrammar(runtime, info, colorizers);
    assert.ok(grammar, info);
    assert.equal(grammar?.id, expected, info);
  }
});

test('a js fence loads the javascript grammar through prepareFences', async () => {
  const runtime = await getRuntime();
  const lines = [
    { text: '```js', sourceStart: 0 },
    { text: 'const x = 1;', sourceStart: 6 },
    { text: '```', sourceStart: 19 },
  ];
  const prepared = (await prepareFences(lines, runtime, fenceColorizers())).get(0);
  assert.ok(prepared, 'the js fence must be prepared');
  assert.equal(prepared.grammar?.id, 'javascript');
  assert.ok((prepared.query ?? '').length > 0, 'the javascript query must be read');
});

test('enabledSyntaxes names resolve case-insensitively and by alias', () => {
  assert.deepEqual([...normalizeEnabledSyntaxes(['SQL'])], ['sql']);
  assert.deepEqual([...normalizeEnabledSyntaxes(['Sql', 'yaml'])].sort(), ['sql', 'yaml']);
  assert.deepEqual([...normalizeEnabledSyntaxes(['gql'])], ['graphql']);
  assert.deepEqual([...normalizeEnabledSyntaxes(['js'])], []);
});

test('an unknown name resolves to nothing and stays plain', async () => {
  assert.equal(normalizeLanguageName('cobol'), 'cobol');
  assert.equal(findColorizer('cobol'), undefined);
  assert.equal(resolveTarget('cobol'), undefined);
  assert.deepEqual([...normalizeEnabledSyntaxes(['cobol'])], []);
  const runtime = await getRuntime();
  assert.equal(resolveFenceGrammar(runtime, 'cobol', fenceColorizers()), undefined);

  const literal = (await hostAnalysis('// language=cobol\nString q = "x";', javaHost)).literals[0];
  assert.equal(literal?.reason, 'unsupported-syntax');
  assert.deepEqual(literal?.spans, []);
});
