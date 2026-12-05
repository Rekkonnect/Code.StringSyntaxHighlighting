import {
  isColorizerEnabled,
  LiteralAnalysis,
  normalizeEnabledSyntaxes,
  TextAnalysis,
} from './analyze';
import { findColorizer } from './syntaxes';
import { arrayItemSegment, denotedSyntaxes } from './schema';
import { SyntaxNode } from './treesitter';
import { buildValue, ValueDialect } from './value';
import { colorizeSchemaValue, SchemaDocumentOptions } from './jsonDocument';

/**
 * Highlights TOML string values whose associated schema explicitly denotes an
 * embedded language (`contentMediaType`, or a `format` naming a supported
 * syntax). The document structure and the property paths come from the
 * tree-sitter `toml` grammar; a value denoted as more than one language is
 * ambiguous and is left alone.
 *
 * Basic strings (`"..."`, `"""..."""`) are decoded with the Python dialect,
 * which covers TOML's `\b`, `\f`, `\uXXXX`, `\UXXXXXXXX` and the line-ending
 * backslash. Literal strings (`'...'`, `'''...'''`) take no escapes. A
 * multi-line form carries the inlay hint after its opening delimiter.
 *
 * Pure apart from the injected runtime: the schemas come in already loaded, so
 * this can be unit tested without VS Code.
 */
export async function analyzeTomlText(text: string, options: SchemaDocumentOptions): Promise<TextAnalysis> {
  const restrict = options.enabledSyntaxes.some((value) => value.trim().length > 0);
  const enabled = normalizeEnabledSyntaxes(options.enabledSyntaxes);
  const roots = options.schemas.map((schema) => schema.root);
  const definition = options.schemas.map((schema) => schema.uri).join(', ') || undefined;

  const grammar = await options.runtime.loadGrammar('toml');
  const root = grammar ? options.runtime.parse(grammar, text) : undefined;
  if (!root) {
    return { literals: [], unresolved: [], candidateCount: 0 };
  }

  const literals: LiteralAnalysis[] = [];
  let candidateCount = 0;
  const denotations = new Map<string, Set<string>>();

  walkToml(root, text, [], (node, path) => {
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
    const info = readTomlString(node, text);
    if (info.contentEnd - info.contentStart > options.maxLiteralLength) {
      return;
    }

    const value = buildValue({
      content: text.slice(info.contentStart, info.contentEnd),
      contentStart: info.contentStart,
      dialect: info.dialect,
      holes: [],
    });

    literals.push({
      literal: { start: info.start, end: info.end, contentStart: info.contentStart, contentEnd: info.contentEnd, holes: [] },
      target: { kind: 'schemaPath', name: path.join('.') || '(root)' },
      syntax: colorizer.id,
      colorizer: colorizer.id,
      definition,
      reason: 'schema',
      spans: colorizeSchemaValue(value, colorizer),
      hintOffset: info.multiLine ? info.contentStart : undefined,
    });
  });

  return { literals, unresolved: [], candidateCount };
}

/** The string node types that can carry a property path. */
const keyTypes = new Set(['bare_key', 'quoted_key', 'dotted_key']);

/** A TOML string node, with its content bounds and escape dialect. */
interface TomlString {
  readonly start: number;
  readonly end: number;
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly dialect: ValueDialect;
  readonly multiLine: boolean;
}

/**
 * Reads a `string` or `quoted_key` node. The opening delimiter is one
 * character for basic and literal strings, three for the multi-line forms.
 */
function readTomlString(node: SyntaxNode, text: string): TomlString {
  const start = node.startIndex;
  const end = node.endIndex;
  const source = text.slice(start, end);
  const multiLine = source.startsWith('"""') || source.startsWith("'''");
  const literal = source.startsWith("'''") || source.startsWith("'");
  const delimiter = multiLine ? 3 : 1;
  return {
    start,
    end,
    contentStart: start + delimiter,
    contentEnd: end - delimiter,
    dialect: literal ? 'none' : 'python',
    multiLine,
  };
}

/**
 * Walks a parsed TOML tree, calling `visit` for every string *value* with the
 * property path a schema would use for it. Tables, table arrays and inline
 * tables extend the path; array items append `[]`.
 */
function walkToml(
  node: SyntaxNode,
  text: string,
  path: readonly string[],
  visit: (node: SyntaxNode, path: readonly string[]) => void,
): void {
  switch (node.type) {
    case 'document':
      for (const child of node.namedChildren) {
        walkToml(child, text, path, visit);
      }
      return;
    case 'table':
    case 'table_array_element': {
      const key = node.namedChildren.find((child) => keyTypes.has(child.type));
      const segments = key ? tomlKeySegments(key, text) : [];
      const childPath =
        node.type === 'table_array_element' ? [...path, ...segments, arrayItemSegment] : [...path, ...segments];
      for (const child of node.namedChildren) {
        if (child !== key) {
          walkToml(child, text, childPath, visit);
        }
      }
      return;
    }
    case 'pair': {
      const key = node.namedChildren.find((child) => keyTypes.has(child.type));
      const value = node.namedChildren.find((child) => child !== key);
      if (key && value) {
        walkToml(value, text, [...path, ...tomlKeySegments(key, text)], visit);
      }
      return;
    }
    case 'inline_table':
      for (const child of node.namedChildren) {
        walkToml(child, text, path, visit);
      }
      return;
    case 'array':
      for (const child of node.namedChildren) {
        walkToml(child, text, [...path, arrayItemSegment], visit);
      }
      return;
    case 'string':
      visit(node, path);
      return;
    default:
      return;
  }
}

/** The decoded property names of a TOML key node. */
function tomlKeySegments(node: SyntaxNode, text: string): string[] {
  switch (node.type) {
    case 'bare_key':
      return [text.slice(node.startIndex, node.endIndex)];
    case 'quoted_key': {
      const info = readTomlString(node, text);
      return [
        buildValue({
          content: text.slice(info.contentStart, info.contentEnd),
          contentStart: info.contentStart,
          dialect: info.dialect,
          holes: [],
        }).text,
      ];
    }
    case 'dotted_key': {
      const segments: string[] = [];
      for (const child of node.namedChildren) {
        segments.push(...tomlKeySegments(child, text));
      }
      return segments;
    }
    default:
      return [];
  }
}
