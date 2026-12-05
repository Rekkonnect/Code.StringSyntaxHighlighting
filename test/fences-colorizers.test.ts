import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { highlightFence, prepareFences } from '../src/fences';
import { fenceColorizers, markdownColorizer } from '../src/syntaxes/markdown';
import { codeqlColorizer } from '../src/syntaxes/codeql';
import { graphqlColorizer } from '../src/syntaxes/graphql';
import { latexColorizer } from '../src/syntaxes/latex';
import { sqlColorizer } from '../src/syntaxes/sql';
import { tomlColorizer } from '../src/syntaxes/toml';
import { toonColorizer } from '../src/syntaxes/toon';
import { SyntaxColorizer } from '../src/syntaxes/types';
import { xmlColorizer } from '../src/syntaxes/xml';
import { yamlColorizer } from '../src/syntaxes/yaml';
import { mergeSpans } from '../src/style';
import { getRuntime } from '../src/treesitter';

/**
 * The parity tests for fenced blocks colored by a hand-written colorizer.
 *
 * The hand-colorizer branch of `highlightFence` passes each block line with its
 * document `sourceStart`, so a span's `start`/`end` are already in document
 * coordinates. These tests pin that: the same block indented by 12 spaces
 * renders exactly the same covered text and styles, and no span escapes the
 * fence content.
 */

/** Builds document lines the way src/content.ts buildContentLines does. */
function cLines(text: string, indent: number): { lines: ContentLine[]; raw: string } {
  const pad = ' '.repeat(indent);
  const rawLines = text.split('\n');
  const lines: ContentLine[] = [];
  let rawOffset = 0;
  for (const rawLine of rawLines) {
    lines.push({ text: rawLine, sourceStart: rawOffset + indent });
    rawOffset += indent + rawLine.length + 1;
  }
  return { lines, raw: rawLines.map((line) => pad + line).join('\n') };
}

/** A fenced block: opening fence, the body, closing fence. */
function fenceDocument(info: string, body: string, indent: number): { lines: ContentLine[]; raw: string } {
  return cLines('```' + info + '\n' + body + '\n```', indent);
}

interface HighlightResult {
  lines: ContentLine[];
  raw: string;
  spans: ReturnType<typeof highlightFence>;
}

/** Prepares and highlights one fence body through the real pipeline. */
async function highlightFenceBody(info: string, body: string, indent: number): Promise<HighlightResult> {
  const { lines, raw } = fenceDocument(info, body, indent);
  const runtime = await getRuntime();
  const context = await prepareFences(lines, runtime, fenceColorizers());
  const prepared = context.get(0);
  assert.ok(prepared, `the fence "${info}" was not prepared`);
  assert.equal(
    prepared.grammar?.colorizer,
    info.toLowerCase(),
    `the fence "${info}" did not resolve to its own colorizer`,
  );
  const spans = highlightFence(lines, prepared, runtime, fenceColorizers());
  return { lines, raw, spans };
}

/** The rendered (covered text, color, bold, italic) rows of a highlight result. */
function signature(result: HighlightResult): unknown[] {
  return result.spans.map((span) => [
    result.raw.slice(span.start, span.end),
    span.style.color ?? null,
    span.style.bold ?? false,
    span.style.italic ?? false,
  ]);
}

interface TokenRow {
  text: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
}

interface ColorizerSample {
  colorizer: SyntaxColorizer;
  body: string;
  tokens: TokenRow[];
}

const samples: ColorizerSample[] = [
  {
    colorizer: yamlColorizer,
    body: [
      '# comment',
      'name: "Ada"',
      'age: 36',
      'active: true',
      'tags:',
      '  - one',
      '  - 2',
    ].join('\n'),
    tokens: [
      { text: '# comment', color: 'comment', italic: true },
      { text: 'name', color: 'key', bold: true },
      { text: '36', color: 'number' },
      { text: 'true', color: 'boolean' },
    ],
  },
  {
    colorizer: tomlColorizer,
    body: [
      '# comment',
      '[server]',
      'host = "localhost"',
      'port = 8080',
      'enabled = true',
      'tags = ["a", "b"]',
      'date = 1979-05-27',
    ].join('\n'),
    tokens: [
      { text: '# comment', color: 'comment', italic: true },
      { text: 'server', color: 'tag', bold: true },
      { text: '8080', color: 'number' },
      { text: 'true', color: 'boolean' },
    ],
  },
  {
    colorizer: xmlColorizer,
    body: [
      '<root id="1">',
      '  <!-- comment -->',
      "  <child attr='v'>text &amp; more</child>",
      '  <nested flag="true"/>',
      '  <![CDATA[<raw>]]>',
      '</root>',
    ].join('\n'),
    tokens: [
      { text: 'nested', color: 'tag', bold: true },
      { text: 'id', color: 'attribute' },
      { text: '<!--', color: 'comment', italic: true },
      { text: '&amp;', color: 'number' },
      { text: '<![CDATA[', color: 'string' },
    ],
  },
  {
    colorizer: latexColorizer,
    body: [
      '% comment',
      '\\section{Intro}',
      'Text with $x^2$ and \\textbf{bold}.',
      '\\begin{itemize}',
      '\\item one',
      '\\end{itemize}',
    ].join('\n'),
    tokens: [
      { text: '% comment', color: 'comment', italic: true },
      { text: '\\section', color: 'command', bold: true },
      { text: '\\item', color: 'command', bold: true },
      { text: 'x^2', color: 'string' },
      { text: '\\textbf', color: 'command', bold: true },
    ],
  },
  {
    colorizer: toonColorizer,
    body: [
      '# comment',
      'name: Ada',
      'tags[3]: admin,ops,dev',
      'items[2]{sku,qty,price}:',
      '  A1,2,9.99',
      '  B2,1,14.5',
    ].join('\n'),
    tokens: [
      { text: '# comment', color: 'comment', italic: true },
      { text: 'name', color: 'key', bold: true },
      { text: 'Ada', color: 'string' },
      { text: '3', color: 'number' },
      { text: 'sku', color: 'attribute', bold: true },
      { text: 'A1', color: 'string' },
      { text: '9.99', color: 'number' },
    ],
  },
  {
    colorizer: graphqlColorizer,
    body: [
      '# comment',
      'query GetUser($uid: ID!) @cached {',
      '  user(id: $id) {',
      '    name',
      '    posts(first: 3) { title }',
      '  }',
      '}',
    ].join('\n'),
    tokens: [
      { text: '# comment', color: 'comment', italic: true },
      { text: 'query', color: 'keyword', bold: true },
      { text: '$id', color: 'variable', bold: true },
      { text: '@cached', color: 'attribute', italic: true },
      { text: 'GetUser', color: 'command', bold: true },
      { text: '3', color: 'number' },
    ],
  },
  {
    colorizer: codeqlColorizer,
    body: [
      '// comment',
      'import java.util',
      '',
      'from Method m',
      'where m.getName() = "x" and m.isPublic()',
      'select m, 1',
      '// end',
    ].join('\n'),
    tokens: [
      { text: '// comment', color: 'comment', italic: true },
      { text: 'from', color: 'keyword', bold: true },
      { text: 'Method', color: 'type', bold: true },
      { text: '"x"', color: 'string' },
      { text: 'getName', color: 'command', bold: true },
      { text: '1', color: 'number' },
    ],
  },
  {
    colorizer: sqlColorizer,
    body: [
      '-- comment',
      'SELECT id, name FROM users',
      "WHERE id = 1 AND name = 'Ada'",
      'AND role = "admin";',
      'GROUP BY role',
      'ORDER BY name;',
    ].join('\n'),
    tokens: [
      { text: '-- comment', color: 'comment', italic: true },
      { text: 'SELECT', color: 'keyword', bold: true },
      { text: 'FROM', color: 'keyword', bold: true },
      { text: 'users', color: 'variable' },
      { text: "'Ada'", color: 'string' },
      { text: '1', color: 'number' },
      { text: '"admin"', color: 'key' },
    ],
  },
  {
    colorizer: markdownColorizer,
    body: [
      'Title',
      '=====',
      '',
      'A paragraph with **bold** and *italic* text.',
      '',
      '- list item',
      '',
      '`code span`',
      '',
      '> quote',
      '',
      'See [docs](https://example.com).',
    ].join('\n'),
    tokens: [
      { text: 'Title', color: 'keyword', bold: true },
      { text: '`code span`', color: 'code' },
      { text: 'docs', color: 'link' },
    ],
  },
];

for (const sample of samples) {
  const name = sample.colorizer.id;

  test(`${name}: indent 0 and indent 12 render identically`, async () => {
    const flat = await highlightFenceBody(name, sample.body, 0);
    const indented = await highlightFenceBody(name, sample.body, 12);
    assert.deepEqual(signature(indented), signature(flat));
  });

  test(`${name}: expected token rows appear as single spans`, async () => {
    const { raw, spans } = await highlightFenceBody(name, sample.body, 0);
    for (const token of sample.tokens) {
      const matches = spans.filter(
        (span) =>
          raw.slice(span.start, span.end) === token.text &&
          span.style.color === token.color &&
          (span.style.bold ?? false) === (token.bold ?? false) &&
          (span.style.italic ?? false) === (token.italic ?? false),
      );
      assert.equal(
        matches.length,
        1,
        `expected exactly one ${name} span "${token.text}" (${token.color ?? 'no color'})`,
      );
    }
  });

  test(`${name}: no span lies outside the fence content`, async () => {
    for (const indent of [0, 12]) {
      const { lines, spans } = await highlightFenceBody(name, sample.body, indent);
      const contentStart = lines[0].sourceStart + lines[0].text.length;
      const contentEnd = lines[lines.length - 1].sourceStart - indent;
      for (const span of spans) {
        assert.ok(span.start >= contentStart, `a ${name} span starts before the fence content`);
        assert.ok(span.end <= contentEnd, `a ${name} span ends after the fence content`);
      }
    }
  });
}

test('every hand colorizer name is accepted as a fence info string', async () => {
  for (const sample of samples) {
    for (const name of [sample.colorizer.id, ...sample.colorizer.aliases]) {
      const { raw, spans } = await highlightFenceBody(name, sample.body, 0);
      const ranges = mergeSpans(spans, 0, raw.length, []);
      assert.ok(
        ranges.some((range) => range.style.color !== undefined && range.style.color !== 'fg'),
        `the fence "${name}" was not colored by the ${sample.colorizer.id} colorizer`,
      );
    }
  }
});
