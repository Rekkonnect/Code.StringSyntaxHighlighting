import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { analyzeText, AnalyzeOptions, LiteralAnalysis, TargetResolver } from '../src/analyze';
import { AnalyzeHostOptions, analyzeHostText } from '../src/denotation';
import { javaHost } from '../src/hosts/java';
import { getRuntime, TreeSitterRuntime } from '../src/treesitter';

// Compiled to out/test, so the repository root is two levels up.
const root = path.resolve(__dirname, '..', '..');

const syntaxFor: Record<string, string> = { Style: 'css', Query: 'sql' };

async function analysisWith(enabledSyntaxes: string[], text: string): Promise<LiteralAnalysis[]> {
  const resolve: TargetResolver = async (target) => {
    const syntax = syntaxFor[target.name ?? ''];
    return syntax
      ? { syntaxes: [{ syntax, evidence: `[StringSyntax("${syntax}")]` }], definition: 'probe.cs:1' }
      : { syntaxes: [], definition: 'probe.cs:1' };
  };
  const options: AnalyzeOptions = {
    enabledSyntaxes,
    honorLangComments: true,
    interpolatedStrings: true,
    maxLiteralLength: 200000,
    resolve,
    runtime: await getRuntime({ root }),
  };
  return (await analyzeText(text, options)).literals;
}

const text = 'Style = "a { color: red; }";\nQuery = "SELECT 1";';

function find(literals: readonly LiteralAnalysis[], syntax: string): LiteralAnalysis | undefined {
  return literals.find((literal) => literal.syntax === syntax);
}

test('the default setting allows every supported syntax', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.contributes.configuration.properties['stringSyntaxColorizer.enabledSyntaxes'].default, []);
});

test('an empty list colorizes a tree-sitter target and a hand colorizer', async () => {
  const literals = await analysisWith([], text);
  assert.ok((find(literals, 'css')?.spans.length ?? 0) > 0, 'css must be colored by default');
  assert.ok((find(literals, 'sql')?.spans.length ?? 0) > 0, 'sql must be colored by default');
});

test('a list that omits a tree-sitter target disables that target', async () => {
  const literals = await analysisWith(['sql'], text);
  const css = find(literals, 'css');
  assert.equal(css?.reason, 'disabled-syntax', 'css is not in the list');
  assert.equal(css?.spans.length, 0);
  assert.ok((find(literals, 'sql')?.spans.length ?? 0) > 0, 'sql is in the list');
});

test('a list naming a tree-sitter target by alias enables it', async () => {
  const literals = await analysisWith(['css'], text);
  assert.ok((find(literals, 'css')?.spans.length ?? 0) > 0, 'css is in the list');
  assert.equal(find(literals, 'sql')?.reason, 'disabled-syntax', 'sql is not in the list');
});

test('a lang comment naming a disabled target is not colored', async () => {
  const commented = 'var s = /*lang=css*/ "a { color: red; }";';
  const literals = await analysisWith(['sql'], commented);
  assert.equal(literals[0]?.reason, 'disabled-syntax');
  assert.equal(literals[0]?.spans.length, 0);
});

test('a java host literal denoted as sql is hidden when java is not in the list', async () => {
  const hostText = '// language=sql\nString q = "SELECT 1";';
  const runtime: TreeSitterRuntime = await getRuntime({ root });
  const hostOptions = (enabledSyntaxes: string[]): AnalyzeHostOptions => ({
    host: javaHost,
    enabledSyntaxes,
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime,
  });
  const restricted = await analyzeHostText(hostText, hostOptions(['java']));
  assert.equal(restricted.literals[0]?.reason, 'disabled-syntax');
  const open = await analyzeHostText(hostText, hostOptions([]));
  assert.ok((open.literals[0]?.spans.length ?? 0) > 0, 'sql must be colored when nothing is restricted');
});
