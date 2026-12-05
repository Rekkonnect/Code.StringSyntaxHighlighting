import { mergeSpans, StyleSpec, StyledRange, SyntaxSpan } from './style';
import { Grammar, SyntaxNode, TreeSitterRuntime } from './treesitter';
import { TreeSitterTarget } from './targets/types';
import { EmbeddedValue, mapValueRange } from './value';

/**
 * An extra pass a target may run over the parsed tree after the highlight
 * query. The `xml` grammar parses an attribute value as one node, so a query
 * cannot colour a markup extension inside it: the XAML target uses this hook for
 * its sub-tokenizer. A target without a hook is unaffected.
 */
export type HighlightAugment = (root: SyntaxNode) => readonly AugmentSpan[];

/** A span an augment returns: its range and style, without a priority. */
export interface AugmentSpan {
  readonly capture: string;
  readonly start: number;
  readonly end: number;
  readonly style: StyleSpec;
}

/**
 * The priority of a capture. A more specific capture (a key) must beat the broader
 * one that covers the same text (the string around it), so the categories are
 * ranked. Shared by the C# and host paths and by markdown fences.
 */
export function capturePriority(name: string): number {
  const base = name.split('.')[0];
  if (name.split('.').includes('key')) {
    return 33;
  }
  if (base === 'comment') {
    return 34;
  }
  if (base === 'string') {
    return 30;
  }
  return 31;
}

/** Augment spans outrank every query capture: a markup extension sits inside a string. */
export const AUGMENT_PRIORITY = 36;

/** One styled range of the logical value. */
export interface HighlightSpan {
  /** Capture name from the query, or the augment's capture. */
  readonly capture: string;
  /** Range in the logical value's UTF-16 code units. */
  readonly start: number;
  readonly end: number;
  readonly style: StyleSpec;
  /** Which span wins where two overlap: the higher priority. */
  readonly priority: number;
}

export interface HighlightResult {
  /** Styled spans of the logical value, in document order. */
  readonly spans: readonly HighlightSpan[];
  /** Capture names the target's mapping does not cover. */
  readonly unmapped: readonly string[];
}

export interface HighlightOptions {
  readonly runtime: TreeSitterRuntime;
  readonly target: TreeSitterTarget;
  readonly value: EmbeddedValue;
  /** The target's `highlights.scm` source. */
  readonly query: string;
  /**
   * The target's extra pass over the parsed tree, when it has one. Runs after
   * the query and before the spans are mapped back to source ranges.
   */
  readonly augment?: HighlightAugment;
}

/**
 * Runs a target's highlight query over a logical value and maps each capture to
 * a style. Captures the target does not map stay plain: they are reported in
 * `unmapped` and produce no span, so an incomplete query degrades instead of
 * throwing or guessing.
 *
 * A target with an `augment` (see `HighlightAugment`) runs it after the query,
 * so a construct the grammar cannot expose as nodes can still be coloured. Both
 * passes are clipped to the value, so an augment cannot paint outside it.
 */
export function highlightValue(options: HighlightOptions): HighlightResult {
  const { runtime, target, value, query } = options;

  const grammar = runtime.grammar(target.grammarId);
  const root = grammar ? runtime.parse(grammar, value.text) : undefined;
  if (!root) {
    return { spans: [], unmapped: [] };
  }

  const spans: HighlightSpan[] = [];
  const unmapped = new Set<string>();

  const add = (capture: string, start: number, end: number, style: StyleSpec | undefined, priority: number): void => {
    if (!style) {
      unmapped.add(capture);
      return;
    }
    if (end <= start || start < 0 || end > value.text.length) {
      return;
    }
    spans.push({ capture, start, end, style, priority });
  };

  const compiled = runtime.compileQuery(grammar as Grammar, query);
  if (compiled) {
    for (const capture of runtime.runQuery(compiled, root)) {
      if (capture.node.endIndex <= capture.node.startIndex) {
        continue;
      }
      add(capture.name, capture.node.startIndex, capture.node.endIndex, target.captures[capture.name], capturePriority(capture.name));
    }
  }

  if (options.augment) {
    for (const span of options.augment(root)) {
      add(span.capture, span.start, span.end, span.style, AUGMENT_PRIORITY);
    }
  }

  return { spans, unmapped: [...unmapped] };
}

/**
 * Maps styled spans of the logical value back to source ranges. Overlaps are
 * resolved first, by priority, so the result is non-overlapping, as the C# and
 * host decorations expect. Spans that collapse to an empty source range are
 * dropped.
 */
export function toSourceSpans(value: EmbeddedValue, spans: readonly HighlightSpan[]): StyledRange[] {
  const syntax: SyntaxSpan[] = spans.map((span) => ({
    start: span.start,
    end: span.end,
    style: span.style,
    priority: span.priority,
  }));
  const logical = mergeSpans(syntax, 0, value.text.length, []);
  const result: StyledRange[] = [];
  for (const span of logical) {
    const range = mapValueRange(value, span.start, span.end);
    if (range.end <= range.start) {
      continue;
    }
    result.push({ start: range.start, end: range.end, style: span.style });
  }
  return result;
}

/** Convenience wrapper for tests and callers that only need the source ranges. */
export function highlightSourceSpans(
  options: HighlightOptions & { readonly value: EmbeddedValue },
): { spans: readonly StyledRange[]; unmapped: readonly string[] } {
  const result = highlightValue(options);
  return { spans: toSourceSpans(options.value, result.spans), unmapped: result.unmapped };
}

/** The root node of a parsed value, for callers that need the tree itself. */
export function parseValue(runtime: TreeSitterRuntime, grammar: Grammar, value: EmbeddedValue): SyntaxNode | undefined {
  return runtime.parse(grammar, value.text);
}
