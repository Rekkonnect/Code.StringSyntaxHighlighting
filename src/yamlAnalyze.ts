import {
  isColorizerEnabled,
  LiteralAnalysis,
  normalizeEnabledSyntaxes,
  styleEmbedded,
  TextAnalysis,
} from './analyze';
import { ContentLine, EmbeddedExtent } from './content';
import { findColorizer, SyntaxColorizer } from './syntaxes';
import { denotedSyntaxes } from './schema';
import { mergeSpans, StyledRange } from './style';
import { scanYamlScalars } from './yamlScan';
import { EmbeddedValue, mapValueRange } from './value';

/** A schema the language server associated with the document. */
export interface SchemaRoot {
  /** Where the schema came from; shown as the definition in the inspect command. */
  uri: string;
  root: unknown;
}

export interface YamlAnalyzeOptions {
  /** Canonical syntax ids to colorize; empty means every supported syntax. */
  enabledSyntaxes: readonly string[];
  /** Skip embedded values longer than this many characters. */
  maxLiteralLength: number;
  schemas: readonly SchemaRoot[];
}

/**
 * Highlights YAML scalars whose JSON schema explicitly denotes an embedded
 * language (`contentMediaType` or `format`). A value denoted as more than one
 * language is ambiguous and is left alone. Pure: the schemas come in already
 * loaded, so this can be unit tested without VS Code.
 */
export function analyzeYamlText(text: string, options: YamlAnalyzeOptions): TextAnalysis {
  const restrict = options.enabledSyntaxes.some((value) => value.trim().length > 0);
  const enabled = normalizeEnabledSyntaxes(options.enabledSyntaxes);
  const roots = options.schemas.map((schema) => schema.root);
  const definition = options.schemas.map((schema) => schema.uri).join(', ') || undefined;

  const denotations = new Map<string, Set<string>>();
  const literals: LiteralAnalysis[] = [];
  let candidateCount = 0;

  for (const scalar of scanYamlScalars(text)) {
    const key = scalar.path.join('\u0000');
    let denoted = denotations.get(key);
    if (!denoted) {
      denoted = denotedSyntaxes(roots, scalar.path);
      denotations.set(key, denoted);
    }
    if (denoted.size !== 1) {
      continue;
    }

    const [syntax] = denoted;
    const colorizer = findColorizer(syntax);
    if (!colorizer || !isColorizerEnabled(colorizer, enabled, restrict)) {
      continue;
    }

    candidateCount++;
    if (scalar.contentEnd - scalar.contentStart > options.maxLiteralLength) {
      continue;
    }

    const extent = {
      start: scalar.start,
      end: scalar.end,
      contentStart: scalar.contentStart,
      contentEnd: scalar.contentEnd,
      holes: scalar.holes,
    };
    literals.push({
      literal: extent,
      target: { kind: 'schemaPath', name: scalar.path.join('.') || '(root)' },
      syntax: colorizer.id,
      colorizer: colorizer.id,
      definition,
      reason: 'schema',
      spans: scalar.value
        ? styleYamlValue(scalar.value, colorizer, extent)
        : styleEmbedded(colorizer, scalar.lines, extent),
      hintOffset: scalar.style === 'block' ? scalar.headerEnd : undefined,
    });
  }

  return { literals, unresolved: [], candidateCount };
}

/**
 * Styles a scalar whose logical value is rebuilt from the source (folded block,
 * multi-line scalar, decoded escapes). The colorizers compute spans as
 * `line.sourceStart + column`, so the value is colorized in logical coordinates
 * and the spans are mapped back to source ranges. The delimiters (`>`, the
 * quotes) stay muted, exactly as they are for a literal block.
 */
function styleYamlValue(
  value: EmbeddedValue,
  colorizer: SyntaxColorizer,
  extent: EmbeddedExtent,
): StyledRange[] {
  const spans = colorizeValue(value, colorizer);
  const opening = { start: extent.start, end: extent.contentStart, style: { color: 'muted' as const } };
  const closing = { start: extent.contentEnd, end: extent.end, style: { color: 'muted' as const } };
  if (opening.end > opening.start) {
    spans.unshift(opening);
  }
  if (closing.end > closing.start) {
    spans.push(closing);
  }
  return spans;
}

/** Runs a hand-written colorizer over the logical value and maps it back to source. */
function colorizeValue(value: EmbeddedValue, colorizer: SyntaxColorizer): StyledRange[] {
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

/**
 * The inserted characters (source offset `-1`) in logical coordinates: a run of
 * them is excluded from the styled ranges, so a folded joining space or a
 * decoded escape's inserted character never receives a highlight of its own.
 */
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
