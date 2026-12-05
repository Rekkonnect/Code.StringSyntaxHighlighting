import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import {
  Fence,
  fenceValue,
  highlightFence,
  prepareFences,
  resolveFenceGrammar,
  scanFences,
} from '../src/fences';
import { SyntaxSpan } from '../src/style';
import { getRuntime, TreeSitterRuntime } from '../src/treesitter';
import { SyntaxNode } from '../src/treesitter/types';

/**
 * Fence grammar highlighting must land on the right source characters
 * when the block is dedented. The helper below builds `ContentLine`s the way
 * `src/content.ts buildContentLines` does for a C# raw literal whose closing
 * delimiter is indented by `indent`: each source content line carries `indent`
 * leading spaces, `text` is the dedented line and `sourceStart` is the offset of
 * its first dedented character.
 */

/**
 * Splits a raw document into lines, dedenting only the lines `dedent` selects.
 * `src/content.ts buildContentLines` strips `min(leading, closingIndent)`.
 */
function splitDedented(
  raw: string,
  indent: number,
  dedent: (index: number) => boolean,
): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  raw.split('\n').forEach((line, index) => {
    const leading = dedent(index) ? (/^[ \t]*/.exec(line)?.[0].length ?? 0) : 0;
    const strip = dedent(index) ? Math.min(leading, indent) : 0;
    result.push({ text: line.slice(strip), sourceStart: offset + strip });
    offset += line.length + 1;
  });
  return result;
}

/** `cLines(text, indent)`: every line of `text` is a dedented content line. */
function cLines(text: string, indent: number): ContentLine[] {
  const raw = text
    .split('\n')
    .map((line) => (line.length > 0 ? ' '.repeat(indent) + line : line))
    .join('\n');
  return splitDedented(raw, indent, () => true);
}

/** A whole fence document: opening line, dedented content lines, closing line. */
function fenceDocument(
  info: string,
  content: readonly string[],
  indent: number,
): { lines: ContentLine[]; source: string } {
  const open = '```' + info;
  const close = '```';
  const body = content
    .map((line) => (line.length > 0 ? ' '.repeat(indent) + line : line))
    .join('\n');
  const source = open + '\n' + body + '\n' + close;
  const shift = open.length + 1;
  const lines: ContentLine[] = [
    { text: open, sourceStart: 0 },
    ...cLines(content.join('\n'), indent).map((line) => ({
      text: line.text,
      sourceStart: line.sourceStart + shift,
    })),
    { text: close, sourceStart: shift + body.length + 1 },
  ];
  return { lines, source };
}

/** Every `startIndex`/`endIndex` of a parse tree, in value coordinates. */
function treeBoundaries(root: SyntaxNode): ReadonlySet<number> {
  const set = new Set<number>();
  const walk = (node: SyntaxNode): void => {
    set.add(node.startIndex);
    set.add(node.endIndex);
    for (const child of node.children ?? []) {
      walk(child);
    }
  };
  walk(root);
  return set;
}

/**
 * The value index a document offset belongs to: the character at that offset,
 * or, for an end offset, the index just past it. `-1` when there is no such
 * offset (a span that only covered an inserted newline).
 */
function docToValue(offsets: readonly number[], doc: number): number {
  for (let i = 0; i < offsets.length; i++) {
    if (offsets[i] === doc) {
      return i;
    }
  }
  for (let i = 0; i < offsets.length; i++) {
    if (offsets[i] === doc - 1) {
      return i + 1;
    }
  }
  return -1;
}

interface Analysis {
  readonly lines: readonly ContentLine[];
  readonly source: string;
  readonly fence: Fence;
  readonly spans: readonly SyntaxSpan[];
  readonly value: string;
  readonly offsets: readonly number[];
  readonly bounds: ReadonlySet<number> | undefined;
}

/** Runs the real fence pipeline on a sample at one indent. */
async function analyze(
  lang: string,
  content: readonly string[],
  indent: number,
): Promise<Analysis> {
  const { lines, source } = fenceDocument(lang, content, indent);
  const runtime: TreeSitterRuntime = await getRuntime();
  const context = await prepareFences(lines, runtime);
  const fence = scanFences(lines)[0];
  assert.ok(fence, `${lang}: the sample must contain a fence`);
  const prepared = context.get(fence.startLine);
  const spans = prepared ? highlightFence(lines, prepared, runtime) : [];

  const value = fenceValue(lines, fence);
  const grammarId = prepared?.grammar
    ? (prepared.grammar.target?.grammarId ?? prepared.grammar.id)
    : undefined;
  const entry = grammarId ? runtime.grammar(grammarId) : undefined;
  const tree = entry ? runtime.parse(entry, value.text) : undefined;

  return {
    lines,
    source,
    fence,
    spans,
    value: value.text,
    offsets: value.offsets,
    bounds: tree ? treeBoundaries(tree) : undefined,
  };
}

/** (covered source text, color, bold, italic) for every grammar span. */
interface Signature {
  readonly text: string;
  readonly color: string | null;
  readonly bold: boolean;
  readonly italic: boolean;
}

function signature(spans: readonly SyntaxSpan[], source: string): Signature[] {
  return spans.map((span) => ({
    text: source.slice(span.start, span.end),
    color: span.style.color ?? null,
    bold: !!span.style.bold,
    italic: !!span.style.italic,
  }));
}

interface ExpectedToken {
  readonly token: string;
  readonly color: string;
}

interface FenceCase {
  readonly lang: string;
  readonly content: readonly string[];
  readonly rows: readonly ExpectedToken[];
}

/**
 * One sample per language, 6-10 lines, with real tokens of that grammar:
 * keywords, identifiers, strings, numbers, comments, punctuation and at least
 * one indentation-sensitive line. The `rows` are written from the target's
 * capture mapping or the generic capture rule and the grammar's node names.
 */
const CASES: readonly FenceCase[] = [
  {
    lang: 'css',
    content: [
      '/* layout */',
      'a.link:hover {',
      '  color: #fff;',
      '  margin: 0 auto;',
      '}',
      '@media screen {',
      '  .card { width: 100px; }',
      '}',
    ],
    rows: [
      { token: '/* layout */', color: 'comment' },
      { token: 'a', color: 'tag' },
      { token: 'link', color: 'key' },
      { token: 'hover', color: 'attribute' },
      { token: 'color', color: 'key' },
      { token: '#fff', color: 'number' },
      { token: '@media', color: 'keyword' },
      { token: '0', color: 'number' },
      { token: 'px', color: 'type' },
    ],
  },
  {
    lang: 'json',
    content: [
      '{',
      '  "service": "catalog",',
      '  "replicas": 3,',
      '  "enabled": true,',
      '  "tags": ["api", "edge"]',
      '}',
    ],
    rows: [
      { token: '"service"', color: 'key' },
      { token: '"catalog"', color: 'string' },
      { token: '3', color: 'number' },
      { token: 'true', color: 'boolean' },
      { token: '"api"', color: 'string' },
    ],
  },
  {
    lang: 'jsonc',
    content: [
      '{',
      '  // comment line',
      '  "service": "catalog",',
      '  "replicas": 3',
      '}',
    ],
    rows: [
      { token: '// comment line', color: 'comment' },
      { token: '"service"', color: 'key' },
      { token: '"catalog"', color: 'string' },
      { token: '3', color: 'number' },
    ],
  },
  {
    lang: 'xpath',
    // One line: the grammar parses a single expression, so newline-separated
    // expressions become ERROR nodes. Element names are `xpath.node_test`,
    // attribute names are `xpath.key.attribute`, strings `xpath.string`.
    content: ['/root/a[@id="1"][@class="x"][@href="y"]'],
    rows: [
      { token: 'root', color: 'key' },
      { token: 'a', color: 'key' },
      { token: 'id', color: 'attribute' },
      { token: 'class', color: 'attribute' },
      { token: 'href', color: 'attribute' },
      { token: '"1"', color: 'string' },
      { token: '"x"', color: 'string' },
      { token: '"y"', color: 'string' },
    ],
  },
  {
    lang: 'xquery',
    content: ['for $x in //a', 'let $y := 1', 'return $x'],
    rows: [
      { token: 'for', color: 'keyword' },
      { token: 'in', color: 'keyword' },
      { token: 'let', color: 'keyword' },
      { token: ':=', color: 'tag' },
      { token: 'return', color: 'keyword' },
      { token: 'x', color: 'variable' },
      { token: 'y', color: 'variable' },
      { token: '1', color: 'number' },
    ],
  },
  {
    lang: 'xaml',
    content: [
      '<Window x:Class="App.Main"',
      '        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">',
      '  <Button Content="Run" x:Name="runButton" />',
      '</Window>',
    ],
    rows: [
      { token: 'Window', color: 'tag' },
      { token: 'x:Class', color: 'attribute' },
      { token: '"App.Main"', color: 'string' },
      { token: 'Button', color: 'tag' },
      { token: 'Content', color: 'attribute' },
      { token: '"Run"', color: 'string' },
      { token: 'x:Name', color: 'attribute' },
    ],
  },
  {
    lang: 'sparql',
    content: [
      'PREFIX ex: <http://example.org/>',
      'SELECT ?name',
      'WHERE {',
      '  ?name ex:label "Widget" .',
      '}',
      'LIMIT 10',
    ],
    rows: [
      { token: 'PREFIX', color: 'keyword' },
      { token: 'SELECT', color: 'keyword' },
      { token: '?name', color: 'variable' },
      { token: 'ex:label', color: 'type' },
      { token: '"Widget"', color: 'string' },
      { token: 'LIMIT', color: 'keyword' },
      { token: '10', color: 'number' },
    ],
  },
  {
    lang: 'kql',
    content: [
      'StormEvents',
      '| where State == "WA"',
      '| summarize Total = count() by Category',
      '| order by Total desc',
      '| limit 5',
    ],
    rows: [
      { token: 'StormEvents', color: 'variable' },
      { token: 'where', color: 'keyword' },
      { token: 'State', color: 'variable' },
      { token: '"WA"', color: 'string' },
      { token: 'summarize', color: 'keyword' },
      { token: 'count', color: 'command' },
      { token: 'by', color: 'keyword' },
      { token: 'Category', color: 'variable' },
      { token: 'order by', color: 'keyword' },
      { token: 'desc', color: 'keyword' },
    ],
  },
  {
    lang: 'promql',
    content: ['# Total requests per second', 'rate(http_requests_total{job="api"}[5m])'],
    rows: [
      { token: '# Total requests per second', color: 'comment' },
      { token: 'rate', color: 'command' },
      { token: 'http_requests_total', color: 'variable' },
      { token: 'job', color: 'attribute' },
      { token: '"api"', color: 'string' },
      { token: 'm', color: 'number' },
    ],
  },
  {
    lang: 'xml',
    content: [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<root id="main">',
      '  <item>text</item>',
      '  <!-- note -->',
      '</root>',
    ],
    rows: [
      { token: 'xml', color: 'keyword' },
      { token: 'version', color: 'key' },
      { token: '1.0', color: 'number' },
      { token: 'encoding', color: 'key' },
      { token: 'UTF-8', color: 'string' },
      { token: 'id', color: 'key' },
      { token: '"main"', color: 'string' },
      { token: '<!-- note -->', color: 'comment' },
    ],
  },
  {
    lang: 'java',
    content: [
      'public class Greeter {',
      '  // greet the user',
      '  private String name = "world";',
      '  public void greet() {',
      '    int count = 3;',
      '    System.out.println(name + count);',
      '  }',
      '}',
    ],
    rows: [
      { token: 'public', color: 'keyword' },
      { token: 'class', color: 'keyword' },
      { token: 'Greeter', color: 'type' },
      { token: '// greet the user', color: 'comment' },
      { token: 'private', color: 'keyword' },
      { token: 'String', color: 'type' },
      { token: '"world"', color: 'string' },
      { token: 'void', color: 'type' },
      { token: 'greet', color: 'command' },
      { token: 'int', color: 'type' },
      { token: '3', color: 'number' },
      { token: 'System', color: 'type' },
      { token: 'println', color: 'command' },
    ],
  },
  {
    lang: 'kotlin',
    content: [
      '// greet the user',
      'fun greet(name: String): Int {',
      '    val count = 3',
      '    println("hello $name")',
      '    return count',
      '}',
    ],
    rows: [
      { token: '// greet the user', color: 'comment' },
      { token: 'fun', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'String', color: 'type' },
      { token: 'Int', color: 'type' },
      { token: 'val', color: 'keyword' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: 'println', color: 'command' },
      { token: '"hello $name"', color: 'string' },
    ],
  },
  {
    lang: 'python',
    content: [
      '# greet the user',
      'def greet(name):',
      '    count = 3',
      '    print("hello " + name)',
      '    return count',
    ],
    rows: [
      { token: '# greet the user', color: 'comment' },
      { token: 'def', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: 'print', color: 'command' },
      { token: '"hello "', color: 'string' },
      { token: 'return', color: 'keyword' },
    ],
  },
  {
    lang: 'ruby',
    content: [
      '# greet the user',
      'def greet(name)',
      '  count = 3',
      '  puts "hello #{name}"',
      '  count',
      'end',
    ],
    rows: [
      { token: '# greet the user', color: 'comment' },
      { token: 'def', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'count', color: 'command' },
      { token: '3', color: 'number' },
      { token: 'puts', color: 'command' },
      { token: '"hello #{name}"', color: 'string' },
      { token: 'end', color: 'keyword' },
    ],
  },
  {
    lang: 'javascript',
    content: [
      '// greet the user',
      'function greet(name) {',
      '  const count = 3;',
      '  console.log("hello " + name);',
      '  return count;',
      '}',
    ],
    rows: [
      { token: '// greet the user', color: 'comment' },
      { token: 'function', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'const', color: 'keyword' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: 'console', color: 'variable' },
      { token: 'log', color: 'command' },
      { token: '"hello "', color: 'string' },
      { token: 'return', color: 'keyword' },
    ],
  },
  {
    // The typescript fence query is the JavaScript query followed by the
    // TypeScript query, so it carries JS strings, numbers, comments and
    // keywords plus the TS type captures.
    lang: 'typescript',
    content: [
      '// greet the user',
      'interface User {',
      '  name: string;',
      '}',
      'function greet(user: User): string {',
      '  const count = 3;',
      '  return "hello " + user.name;',
      '}',
    ],
    rows: [
      { token: '// greet the user', color: 'comment' },
      { token: 'interface', color: 'keyword' },
      { token: 'User', color: 'type' },
      { token: 'function', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'user', color: 'variable' },
      { token: 'const', color: 'keyword' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: '"hello "', color: 'string' },
    ],
  },
  {
    // tsx ships no query of its own; the fence uses the same composed query as
    // typescript, compiled against the tsx grammar.
    lang: 'tsx',
    content: [
      '// greet the user',
      'interface User {',
      '  name: string;',
      '}',
      'function greet(user: User): string {',
      '  const count = 3;',
      '  return "hello " + user.name;',
      '}',
    ],
    rows: [
      { token: '// greet the user', color: 'comment' },
      { token: 'interface', color: 'keyword' },
      { token: 'User', color: 'type' },
      { token: 'function', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'user', color: 'variable' },
      { token: 'const', color: 'keyword' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: '"hello "', color: 'string' },
    ],
  },
  {
    lang: 'go',
    content: [
      'package main',
      '',
      '// greet the user',
      'func greet(name string) int {',
      '    count := 3',
      '    println("hello " + name)',
      '    return count',
      '}',
    ],
    rows: [
      { token: 'package', color: 'keyword' },
      { token: 'func', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'string', color: 'type' },
      { token: 'int', color: 'type' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: 'println', color: 'command' },
      { token: '"hello "', color: 'string' },
      { token: 'return', color: 'keyword' },
    ],
  },
  {
    lang: 'rust',
    content: [
      '// greet the user',
      'fn greet(name: String) -> i32 {',
      '    let count = 3;',
      '    println!("hello {}", name);',
      '    count',
      '}',
    ],
    rows: [
      { token: '// greet the user', color: 'comment' },
      { token: 'fn', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'String', color: 'type' },
      { token: 'i32', color: 'type' },
      { token: 'let', color: 'keyword' },
      // rust maps integer_literal to constant.builtin, but the node text is a
      // number, so captureStyle paints it as a number.
      { token: '3', color: 'number' },
      // The macro is captured as the `macro` identifier plus the `!` token.
      { token: 'println', color: 'command' },
      { token: '"hello {}"', color: 'string' },
    ],
  },
  {
    lang: 'elixir',
    content: [
      '# greet the user',
      'defmodule Greeter do',
      '  def greet(name) do',
      '    count = 3',
      '    IO.puts("hello #{name}")',
      '    count',
      '  end',
      'end',
    ],
    rows: [
      { token: '# greet the user', color: 'comment' },
      { token: 'defmodule', color: 'keyword' },
      { token: 'Greeter', color: 'type' },
      { token: 'do', color: 'keyword' },
      { token: 'def', color: 'keyword' },
      { token: 'greet', color: 'command' },
      { token: 'name', color: 'variable' },
      { token: 'count', color: 'variable' },
      { token: '3', color: 'number' },
      { token: 'IO', color: 'type' },
      { token: 'puts', color: 'command' },
      { token: '"hello #{name}"', color: 'string' },
      { token: 'end', color: 'keyword' },
    ],
  },
];

for (const c of CASES) {
  test(`${c.lang} fence P1: indent 0 and indent 12 render the same spans`, async () => {
    const atZero = await analyze(c.lang, c.content, 0);
    const atIndent = await analyze(c.lang, c.content, 12);
    assert.deepEqual(
      signature(atIndent.spans, atIndent.source),
      signature(atZero.spans, atZero.source),
      `${c.lang}: spans differ between indent 0 and indent 12`,
    );
  });

  test(`${c.lang} fence P2: every span boundary is a parse-tree boundary`, async () => {
    const a = await analyze(c.lang, c.content, 12);
    assert.ok(a.bounds, `${c.lang}: the sample must parse`);
    for (const span of a.spans) {
      const text = JSON.stringify(a.source.slice(span.start, span.end));
      const start = docToValue(a.offsets, span.start);
      const end = docToValue(a.offsets, span.end);
      assert.ok(
        start >= 0 && a.bounds.has(start),
        `${c.lang}: span start ${span.start} (${text}) maps to value ${start}, not a tree boundary`,
      );
      assert.ok(
        end >= 0 && a.bounds.has(end),
        `${c.lang}: span end ${span.end} (${text}) maps to value ${end}, not a tree boundary`,
      );
    }
  });

  test(`${c.lang} fence P3: expected tokens are covered with their colour`, async () => {
    const a = await analyze(c.lang, c.content, 12);
    assert.ok(c.rows.length >= 3, `${c.lang}: at least three expected tokens`);
    for (const row of c.rows) {
      const match = a.spans.find(
        (span) =>
          a.source.slice(span.start, span.end) === row.token &&
          span.style.color === row.color,
      );
      assert.ok(
        match,
        `${c.lang}: no span covers ${JSON.stringify(row.token)} exactly with color ${row.color}`,
      );
    }
  });

  test(`${c.lang} fence P4: no span leaves the fence content`, async () => {
    const a = await analyze(c.lang, c.content, 12);
    const first = a.lines[a.fence.startLine + 1];
    const last = a.lines[a.fence.endLine - 1];
    const contentStart = first.sourceStart;
    const contentEnd = last.sourceStart + last.text.length;
    const opening = a.lines[a.fence.startLine];
    const openingEnd = opening.sourceStart + opening.text.length;
    for (const span of a.spans) {
      assert.ok(
        span.start >= contentStart && span.end <= contentEnd,
        `${c.lang}: span [${span.start},${span.end}) leaves the fence content [${contentStart},${contentEnd})`,
      );
    }
    assert.ok(
      !a.spans.some(
        (span) =>
          span.start < openingEnd && span.end > opening.sourceStart,
      ),
      `${c.lang}: a grammar span covers the opening fence line or its info string`,
    );
  });
}

test('an unknown language stays plain', async () => {
  const runtime = await getRuntime();
  assert.equal(resolveFenceGrammar(runtime, 'cobol'), undefined);
  const a = await analyze('cobol', ['DISPLAY "HI".'], 12);
  assert.equal(a.spans.length, 0, 'an unknown grammar must not be highlighted');
});

test('kql cannot capture the take operator', async () => {
  const a = await analyze('kql', ['StormEvents | take 10'], 12);
  const take = a.source.indexOf('take');
  assert.ok(take >= 0);
  assert.ok(
    !a.spans.some(
      (span) => span.start <= take && span.end >= take + 4 && span.style.color === 'keyword',
    ),
    'the kql grammar produces ERROR nodes for take, so it must stay plain',
  );
});

test('promql cannot capture word operators such as and', async () => {
  const a = await analyze('promql', ['rate(x) and rate(y)'], 12);
  const and = a.source.indexOf(' and ');
  assert.ok(and >= 0);
  const wordStart = and + 1;
  assert.ok(
    !a.spans.some(
      (span) =>
        span.start <= wordStart &&
        span.end >= wordStart + 3 &&
        span.style.color === 'keyword',
    ),
    'and is a regex token in the promql grammar, so it must stay plain',
  );
});

test('xpath cannot capture axis names such as child', async () => {
  const a = await analyze('xpath', ['/root/child'], 12);
  const child = a.source.indexOf('child');
  assert.ok(child >= 0);
  assert.ok(
    !a.spans.some((span) => span.start <= child && span.end >= child + 5),
    'child is an axis name that collides with the grammar keyword, so it must stay plain',
  );
});

test('kotlin fence P1-P4: char literal, label and keyword groups', async () => {
  const content = [
    'import kotlin.math.abs',
    'fun loop() {',
    "    val c = 'a'",
    '    outer@ for (i in 1..3) {',
    '        if (i == 2) break@outer',
    '    }',
    '    try { abs(-1) } catch (e: Exception) { }',
    '}',
  ];
  const rows: readonly ExpectedToken[] = [
    { token: 'import', color: 'keyword' },
    { token: "'a'", color: 'string' },
    { token: 'outer', color: 'variable' },
    { token: 'for', color: 'keyword' },
    { token: 'if', color: 'keyword' },
    { token: 'try', color: 'keyword' },
  ];

  // P1 parity.
  const atZero = await analyze('kotlin', content, 0);
  const atIndent = await analyze('kotlin', content, 12);
  assert.deepEqual(
    signature(atIndent.spans, atIndent.source),
    signature(atZero.spans, atZero.source),
    'kotlin: spans differ between indent 0 and indent 12',
  );

  // P2 boundaries.
  assert.ok(atIndent.bounds, 'kotlin: the sample must parse');
  for (const span of atIndent.spans) {
    const start = docToValue(atIndent.offsets, span.start);
    const end = docToValue(atIndent.offsets, span.end);
    assert.ok(
      start >= 0 && atIndent.bounds.has(start),
      `kotlin: span start ${span.start} is not a tree boundary`,
    );
    assert.ok(
      end >= 0 && atIndent.bounds.has(end),
      `kotlin: span end ${span.end} is not a tree boundary`,
    );
  }

  // P3 expected tokens.
  for (const row of rows) {
    const match = atIndent.spans.find(
      (span) =>
        atIndent.source.slice(span.start, span.end) === row.token &&
        span.style.color === row.color,
    );
    assert.ok(
      match,
      `kotlin: no span covers ${JSON.stringify(row.token)} exactly with color ${row.color}`,
    );
  }

  // P4 content bounds.
  const first = atIndent.lines[atIndent.fence.startLine + 1];
  const last = atIndent.lines[atIndent.fence.endLine - 1];
  const contentStart = first.sourceStart;
  const contentEnd = last.sourceStart + last.text.length;
  for (const span of atIndent.spans) {
    assert.ok(
      span.start >= contentStart && span.end <= contentEnd,
      `kotlin: span [${span.start},${span.end}) leaves the fence content`,
    );
  }
});

test('kotlin string interpolation: the hole is code, not string', async () => {
  const content = ['val catalog = 1', 'println("catalog with ${catalog.replicas} replicas")'];
  const a = await analyze('kotlin', content, 12);
  const hole = a.source.indexOf('catalog.replicas');
  assert.ok(hole >= 0, 'the interpolation hole must be in the sample');
  const span = a.spans.find(
    (s) => a.source.slice(s.start, s.end) === 'catalog.replicas',
  );
  assert.ok(span, 'the interpolation hole must be covered by a span');
  assert.equal(
    span.style.color,
    'code',
    'the hole is code (a C# interpolated literal keeps its holes as C#), not string',
  );
});
