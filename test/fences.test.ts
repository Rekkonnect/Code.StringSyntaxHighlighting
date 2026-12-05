import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { fenceAt, prepareFences, scanFences } from '../src/fences';
import { markdownColorizer } from '../src/syntaxes/markdown';
import { mergeSpans, StyleSpec, styleAt } from '../src/style';
import { getRuntime, TreeSitterRuntime } from '../src/treesitter';
import { ColorizerContext } from '../src/syntaxes';

/** Builds document lines the way a C# raw string's content lines are built. */
function lines(text: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    result.push({ text: line, sourceStart: offset });
    offset += line.length + 1;
  }
  return result;
}

/** The style of the first range covering `offset`, through a prepared call. */
async function style(markdown: string, offset: number): Promise<StyleSpec | undefined> {
  const document = lines(markdown);
  const context = (await markdownColorizer.prepare?.(document)) ?? undefined;
  const ranges = mergeSpans(markdownColorizer.colorize(document, context), 0, markdown.length, []);
  return styleAt(ranges, offset);
}

/** A runtime whose grammars never load: everything stays plain. */
function emptyRuntime(root: string): TreeSitterRuntime {
  return {
    ready: false,
    error: 'not used',
    root,
    failed: new Set<string>(),
    loadGrammar: async () => undefined,
    grammar: () => undefined,
    parse: () => undefined,
    compileQuery: () => undefined,
    runQuery: () => [],
  };
}

test('scanFences finds a closed fence and its info string', () => {
  const document = lines('before\n```yaml\nkey: value\n```\nafter');
  const fences = scanFences(document);
  assert.equal(fences.length, 1);
  assert.equal(fences[0].startLine, 1);
  assert.equal(fences[0].endLine, 3);
  assert.equal(fences[0].info, 'yaml');
});

test('scanFences keeps an unterminated fence open to the last line', () => {
  const document = lines('```json\n{"a":1}');
  const fences = scanFences(document);
  assert.equal(fences.length, 1);
  assert.equal(fences[0].startLine, 0);
  assert.equal(fences[0].endLine, 1);
  assert.equal(fences[0].info, 'json');
});

test('scanFences ignores a tilde fence closed by backticks and vice versa', () => {
  const document = lines('~~~ruby\nputs 1\n```\nstill code\n~~~');
  const fences = scanFences(document);
  assert.equal(fences.length, 1);
  assert.equal(fences[0].info, 'ruby');
  assert.equal(fences[0].endLine, 4);
  assert.equal(fenceAt(fences, 3)?.info, 'ruby');
});

test('scanFences reads only the first word of the info string', () => {
  const document = lines('```yaml title="config"\nkey: value\n```');
  assert.equal(scanFences(document)[0].info, 'yaml');
});

test('an unknown info string keeps the block plain', async () => {
  const markdown = '```cobol\nHELLO WORLD\n```';
  const context = await prepareFences(lines(markdown), await getRuntime());
  assert.equal(context.size, 0, 'an unknown grammar must not be prepared');

  const code = await style(markdown, markdown.indexOf('HELLO'));
  assert.equal(code?.color, 'code');
  assert.equal(code?.background, 'code');
});

test('a grammar that fails to load keeps the block plain and does not throw', async () => {
  const markdown = '```json\n{"a":1}\n```';
  const context = await prepareFences(lines(markdown), emptyRuntime('.'));
  assert.equal(context.size, 0, 'a grammar that never loads must not be prepared');
  const colorizerContext: ColorizerContext = { fences: context };
  assert.doesNotThrow(() => markdownColorizer.colorize(lines(markdown), colorizerContext));
});

test('a json fence is highlighted with the expected spans', async () => {
  const markdown = '```json\n{"service": "catalog", "replicas": 3}\n```';
  const key = await style(markdown, markdown.indexOf('"service"'));
  assert.equal(key?.color, 'key');

  const number = await style(markdown, markdown.indexOf('3'));
  assert.equal(number?.color, 'number');
});

test('a css fence is highlighted with the expected spans', async () => {
  const markdown = '```css\na.link { color: #fff; }\n```';
  const tag = await style(markdown, markdown.indexOf('a.link'));
  assert.equal(tag?.color, 'tag');

  const property = await style(markdown, markdown.indexOf('color'));
  assert.equal(property?.color, 'key');
});

test('a host grammar with a highlight query is recognized', async () => {
  const markdown = '```python\nSELECT * FROM t\n```';
  const runtime = await getRuntime();
  const context = await prepareFences(lines(markdown), runtime);
  assert.equal(context.size, 1, 'python has a highlight query');
  assert.ok(runtime.grammar('python'), 'the python grammar should have loaded');
});

test('a fence inside an interpolated C# literal keeps the hole unstyled', async () => {
  const markdown = '```json\n{"a": "{value}"}\n```';
  const document = lines(markdown);
  const hole = { start: markdown.indexOf('{value}'), end: markdown.indexOf('{value}') + '{value}'.length };
  const context = await markdownColorizer.prepare?.(document);
  const ranges = mergeSpans(
    markdownColorizer.colorize(document, context),
    0,
    markdown.length,
    [hole],
  );
  assert.equal(styleAt(ranges, hole.start + 1), undefined, 'the hole must stay unstyled');
  assert.equal(styleAt(ranges, markdown.indexOf('"a"'))?.color, 'key');
});

test('a plain fence keeps the code background and no grammar spans', async () => {
  const markdown = ['```', '**not bold**', '```'].join('\n');
  const code = await style(markdown, markdown.indexOf('**not bold**'));
  assert.equal(code?.color, 'code');
  assert.equal(code?.background, 'code');
  assert.equal(code?.bold, undefined);
});

test('the markdown colorizer still parses markdown outside fences', async () => {
  const markdown = '# Title\n\n```yaml\nkey: value\n```\n\n**bold**';
  const heading = await style(markdown, markdown.indexOf('Title'));
  assert.equal(heading?.color, 'keyword');

  const bold = await style(markdown, markdown.indexOf('bold') + 1);
  assert.equal(bold?.bold, true);

  const yamlKey = await style(markdown, markdown.indexOf('key'));
  assert.equal(yamlKey?.color, 'key');
});

test('the host path highlights a fenced block the same way', async () => {
  const { analyzeHostText } = await import('../src/denotation');
  const { javaHost } = await import('../src/hosts/java');
  const text = '// language=markdown\nString doc = """\n# Title\n\n```yaml\nkey: value\n```\n""";\n';
  const runtime = await getRuntime();
  const result = await analyzeHostText(text, {
    host: javaHost,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime,
  });
  const literal = result.literals[0];
  assert.ok(literal, 'the markdown literal was analyzed');
  assert.equal(literal.colorizer, 'markdown');
  assert.equal(styleAt(literal.spans, text.indexOf('key'))?.color, 'key');
  assert.equal(styleAt(literal.spans, text.indexOf('value'))?.color, 'string');
});

test('prepareFences loads each grammar once per document', async () => {
  const markdown = '```json\n{"a":1}\n```\n\n```json\n{"b":2}\n```';
  const runtime = await getRuntime();
  let loads = 0;
  const counting: TreeSitterRuntime = {
    ...runtime,
    loadGrammar: async (id) => {
      loads++;
      return runtime.loadGrammar(id);
    },
  };
  const context = await prepareFences(lines(markdown), counting);
  assert.equal(context.size, 2, 'both fences are prepared');
  assert.equal(loads, 1, 'the json grammar is loaded once');
});
