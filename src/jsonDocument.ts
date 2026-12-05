import {
  isColorizerEnabled,
  LiteralAnalysis,
  normalizeEnabledSyntaxes,
  TextAnalysis,
} from './analyze';
import { ContentLine } from './content';
import { findColorizer, SyntaxColorizer } from './syntaxes';
import { arrayItemSegment, denotedSyntaxes } from './schema';
import { mergeSpans, StyledRange } from './style';
import { SyntaxNode, TreeSitterRuntime } from './treesitter';
import { buildValue, EmbeddedValue, mapValueRange } from './value';
import type { SchemaRoot } from './yamlAnalyze';

/** Options shared by `analyzeJsonText` and `analyzeTomlText`. */
export interface SchemaDocumentOptions {
  /** Canonical syntax ids to colorize; empty means every supported syntax. */
  readonly enabledSyntaxes: readonly string[];
  /** Skip string values longer than this many characters. */
  readonly maxLiteralLength: number;
  /** The schemas associated with the document, already loaded. */
  readonly schemas: readonly SchemaRoot[];
  /** The tree-sitter runtime, used to parse the document. */
  readonly runtime: TreeSitterRuntime;
}

/**
 * Highlights JSON string values whose associated schema explicitly denotes an
 * embedded language (`contentMediaType`, or a `format` naming a supported
 * syntax). The document structure and the property paths come from the
 * tree-sitter `json` grammar; a value denoted as more than one language is
 * ambiguous and is left alone.
 *
 * Pure apart from the injected runtime: the schemas come in already loaded, so
 * this can be unit tested without VS Code.
 */
export async function analyzeJsonText(text: string, options: SchemaDocumentOptions): Promise<TextAnalysis> {
  const restrict = options.enabledSyntaxes.some((value) => value.trim().length > 0);
  const enabled = normalizeEnabledSyntaxes(options.enabledSyntaxes);
  const roots = options.schemas.map((schema) => schema.root);
  const definition = options.schemas.map((schema) => schema.uri).join(', ') || undefined;

  const grammar = await options.runtime.loadGrammar('json');
  const root = grammar ? options.runtime.parse(grammar, text) : undefined;
  if (!root) {
    return { literals: [], unresolved: [], candidateCount: 0 };
  }

  const literals: LiteralAnalysis[] = [];
  let candidateCount = 0;
  const denotations = new Map<string, Set<string>>();

  walkJson(root, text, [], (node, path) => {
    const key = path.join('\u0000');
    let denoted = denotations.get(key);
    if (!denoted) {
      denoted = denotedSyntaxes(roots, path);
      denotations.set(key, denoted);
    }
    if (denoted.size !== 1) {
      return;
    }

    const [syntax] = denoted;
    const colorizer = findColorizer(syntax);
    if (!colorizer || !isColorizerEnabled(colorizer, enabled, restrict)) {
      return;
    }

    candidateCount++;
    const start = node.startIndex;
    const end = node.endIndex;
    const contentStart = start + 1;
    const contentEnd = end - 1;
    if (contentEnd - contentStart > options.maxLiteralLength) {
      return;
    }

    const value = buildValue({
      content: text.slice(contentStart, contentEnd),
      contentStart,
      dialect: 'c',
      holes: [],
    });

    literals.push({
      literal: { start, end, contentStart, contentEnd, holes: [] },
      target: { kind: 'schemaPath', name: path.join('.') || '(root)' },
      syntax: colorizer.id,
      colorizer: colorizer.id,
      definition,
      reason: 'schema',
      spans: colorizeSchemaValue(value, colorizer),
    });
  });

  return { literals, unresolved: [], candidateCount };
}

/**
 * Runs a hand-written colorizer over a logical value and maps the spans back to
 * source ranges.
 *
 * The colorizers compute spans as `line.sourceStart + column`, so the lines are
 * given `sourceStart` offsets in *logical* coordinates and the result is mapped
 * back with the value's per-character offsets. That keeps an escaped `\n` on
 * the source characters it was written with, which a line-oriented
 * `styleEmbedded` cannot do.
 *
 * Exported for `tomlDocument.ts`, which shares the same value model.
 */
export function colorizeSchemaValue(value: EmbeddedValue, colorizer: SyntaxColorizer): StyledRange[] {
  const lines = logicalLines(value);
  const spans = mergeSpans(colorizer.colorize(lines), 0, value.text.length, logicalHoles(value));
  return toSourceRanges(value, spans);
}

/** One `ContentLine` per logical line, positioned in logical coordinates. */
function logicalLines(value: EmbeddedValue): ContentLine[] {
  const lines: ContentLine[] = [];
  let start = 0;
  while (start <= value.text.length) {
    const newline = value.text.indexOf('\n', start);
    const lineEnd = newline === -1 ? value.text.length : newline;
    let textEnd = lineEnd;
    if (textEnd > start && value.text[textEnd - 1] === '\r') {
      textEnd--;
    }
    lines.push({ text: value.text.slice(start, textEnd), sourceStart: start });
    if (newline === -1) {
      break;
    }
    start = newline + 1;
  }
  return lines;
}

/** The runs of logical characters with no source offset, as logical ranges. */
function logicalHoles(value: EmbeddedValue): { start: number; end: number }[] {
  const holes: { start: number; end: number }[] = [];
  let index = 0;
  while (index < value.offsets.length) {
    if (value.offsets[index] < 0) {
      let end = index;
      while (end < value.offsets.length && value.offsets[end] < 0) {
        end++;
      }
      holes.push({ start: index, end });
      index = end;
    } else {
      index++;
    }
  }
  return holes;
}

/** Maps logical-coordinate ranges back to source ranges. */
function toSourceRanges(value: EmbeddedValue, ranges: readonly StyledRange[]): StyledRange[] {
  const result: StyledRange[] = [];
  for (const range of ranges) {
    const mapped = mapValueRange(value, range.start, range.end);
    if (mapped.end <= mapped.start) {
      continue;
    }
    result.push({ start: mapped.start, end: mapped.end, style: range.style });
  }
  return result;
}

/**
 * Walks a parsed JSON tree, calling `visit` for every string *value* with the
 * property path a schema would use for it. Keys are decoded so a schema's
 * `properties` names match.
 */
function walkJson(
  node: SyntaxNode,
  text: string,
  path: readonly string[],
  visit: (node: SyntaxNode, path: readonly string[]) => void,
): void {
  switch (node.type) {
    case 'document':
      for (const child of node.namedChildren) {
        walkJson(child, text, path, visit);
      }
      return;
    case 'object':
      for (const child of node.namedChildren) {
        if (child.type !== 'pair') {
          continue;
        }
        const [keyNode, valueNode] = child.namedChildren;
        if (!keyNode || !valueNode) {
          continue;
        }
        walkJson(valueNode, text, [...path, decodeJsonKey(keyNode, text)], visit);
      }
      return;
    case 'array':
      for (const child of node.namedChildren) {
        walkJson(child, text, [...path, arrayItemSegment], visit);
      }
      return;
    case 'string':
      visit(node, path);
      return;
    default:
      return;
  }
}

/** The decoded text of a JSON key node, quotes excluded. */
function decodeJsonKey(node: SyntaxNode, text: string): string {
  return buildValue({
    content: text.slice(node.startIndex + 1, node.endIndex - 1),
    contentStart: node.startIndex + 1,
    dialect: 'c',
    holes: [],
  }).text;
}
