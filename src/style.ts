/** Style vocabulary shared by every embedded syntax colorizer. */

export type ColorId =
  | 'fg'
  | 'muted'
  | 'keyword'
  | 'code'
  | 'link'
  | 'string'
  | 'number'
  | 'comment'
  | 'key'
  | 'tag'
  | 'attribute'
  | 'command'
  | 'boolean'
  | 'null'
  | 'type'
  | 'variable';

export type BackgroundId = 'code' | 'highlight';

/** The properties a syntax fragment contributes. Properties compose. */
export interface StyleSpec {
  color?: ColorId;
  background?: BackgroundId;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

export interface SyntaxSpan {
  start: number;
  end: number;
  style: StyleSpec;
  priority: number;
}

/** Non-overlapping, fully resolved style for a document range. */
export interface StyledRange {
  start: number;
  end: number;
  style: StyleSpec;
}

const styleKeys: Array<keyof StyleSpec> = ['color', 'background', 'bold', 'italic', 'underline', 'strike'];

/**
 * Applies spans by priority, letting each property be overridden independently,
 * then returns non-overlapping ranges. This is what makes a bold link keep its
 * link colour: bold only contributes `fontWeight`, the link contributes colour.
 */
export function mergeSpans(
  spans: readonly SyntaxSpan[],
  clipStart: number,
  clipEnd: number,
  holes: readonly { start: number; end: number }[],
): StyledRange[] {
  const clipped = spans
    .map((span) => ({
      start: Math.max(clipStart, span.start),
      end: Math.min(clipEnd, span.end),
      style: span.style,
      priority: span.priority,
    }))
    .filter((span) => span.end > span.start);

  if (clipped.length === 0) {
    return [];
  }

  const points = new Set<number>([clipStart, clipEnd]);
  for (const span of clipped) {
    points.add(span.start);
    points.add(span.end);
  }
  for (const hole of holes) {
    if (hole.end > clipStart && hole.start < clipEnd) {
      points.add(Math.max(clipStart, hole.start));
      points.add(Math.min(clipEnd, hole.end));
    }
  }

  const sorted = [...points].sort((a, b) => a - b);
  const result: StyledRange[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end <= start) {
      continue;
    }
    const middle = (start + end) / 2;
    if (holes.some((hole) => middle >= hole.start && middle < hole.end)) {
      continue;
    }

    const style: StyleSpec = {};
    const covering = clipped
      .filter((span) => span.start <= start && span.end >= end)
      .sort((a, b) => a.priority - b.priority);
    for (const span of covering) {
      for (const key of styleKeys) {
        const value = span.style[key];
        if (value !== undefined) {
          (style as Record<string, unknown>)[key] = value;
        }
      }
    }

    if (styleKeys.every((key) => style[key] === undefined)) {
      continue;
    }

    const previous = result[result.length - 1];
    if (previous && previous.end === start && sameStyle(previous.style, style)) {
      previous.end = end;
    } else {
      result.push({ start, end, style });
    }
  }

  return result;
}

function sameStyle(a: StyleSpec, b: StyleSpec): boolean {
  return styleKeys.every((key) => a[key] === b[key]);
}

/** Style of the range covering `offset`, for tests and the inspect command. */
export function styleAt(ranges: readonly StyledRange[], offset: number): StyleSpec | undefined {
  return ranges.find((range) => range.start <= offset && offset < range.end)?.style;
}
