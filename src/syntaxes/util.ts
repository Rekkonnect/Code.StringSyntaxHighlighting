import { ContentLine } from '../content';
import { StyleSpec, SyntaxSpan } from '../style';

/** Every colorizer starts from normal editor text, not the C# string colour. */
export function baseSpans(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans: SyntaxSpan[] = [];
  for (const line of lines) {
    if (line.text.length > 0) {
      spans.push({
        start: line.sourceStart,
        end: line.sourceStart + line.text.length,
        style: { color: 'fg' },
        priority: 0,
      });
    }
  }
  return spans;
}

export function addSpan(
  spans: SyntaxSpan[],
  line: ContentLine,
  startColumn: number,
  endColumn: number,
  style: StyleSpec,
  priority = 10,
): void {
  const from = Math.max(0, Math.min(startColumn, line.text.length));
  const to = Math.max(from, Math.min(endColumn, line.text.length));
  if (to <= from) {
    return;
  }
  spans.push({
    start: line.sourceStart + from,
    end: line.sourceStart + to,
    style,
    priority,
  });
}

export function leadingWhitespace(text: string): number {
  const match = /^[ \t]*/.exec(text);
  return match ? match[0].length : 0;
}

export function countRun(text: string, start: number, ch: string): number {
  let i = start;
  while (i < text.length && text[i] === ch) {
    i++;
  }
  return i - start;
}

export function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

/** Finds a character outside single/double quoted strings. */
export function findUnquotedChar(text: string, target: string, from = 0, to = text.length): number {
  let quote: string | null = null;
  for (let i = from; i < to; i++) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && ch === '\\' && !isEscaped(text, i)) {
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === target) {
      return i;
    }
  }
  return -1;
}

/**
 * Finds a comment marker outside quotes. YAML/TOML/TOON only treat `#` as a
 * comment when it starts a line or follows whitespace.
 */
export function findCommentStart(text: string, marker = '#', to = text.length): number {
  let quote: string | null = null;
  for (let i = 0; i < to; i++) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && ch === '\\' && !isEscaped(text, i)) {
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === marker && (i === 0 || /\s/.test(text[i - 1]))) {
      return i;
    }
  }
  return -1;
}

const numberPattern =
  /^[+-]?(?:(?:\d[\d_]*)(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?|0x[\da-fA-F_]+|0o[0-7_]+|0b[01_]+)$/;
const datePattern =
  /^\d{4}-\d{2}-\d{2}(?:[Tt ][0-9:.+-]+(?:[Zz]|[+-]\d{2}:\d{2})?)?$|^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/**
 * Styles a scalar token: quoted strings, booleans, null and numbers/dates.
 * Plain text is left to the base text span.
 */
export function addScalar(
  spans: SyntaxSpan[],
  line: ContentLine,
  startColumn: number,
  endColumn: number,
  priority = 20,
): void {
  let start = startColumn;
  let end = endColumn;
  while (start < end && /[ \t]/.test(line.text[start])) {
    start++;
  }
  while (end > start && /[ \t]/.test(line.text[end - 1])) {
    end--;
  }
  if (end <= start) {
    return;
  }

  const value = line.text.slice(start, end);
  const first = value[0];
  if (first === '"' || first === "'") {
    const close = findClosingQuote(line.text, start, end, first);
    const stringEnd = close >= 0 ? close + 1 : end;
    addSpan(spans, line, start, stringEnd, { color: 'string' }, priority);
    addSpan(spans, line, start, start + 1, { color: 'muted' }, priority + 1);
    if (close >= 0) {
      addSpan(spans, line, close, close + 1, { color: 'muted' }, priority + 1);
    }
    if (stringEnd < end) {
      addScalar(spans, line, stringEnd, end, priority);
    }
    return;
  }

  if (/^(true|false)$/i.test(value)) {
    addSpan(spans, line, start, end, { color: 'boolean' }, priority);
    return;
  }
  if (/^(null|~)$/i.test(value)) {
    addSpan(spans, line, start, end, { color: 'null' }, priority);
    return;
  }
  if (numberPattern.test(value) || datePattern.test(value)) {
    addSpan(spans, line, start, end, { color: 'number' }, priority);
    return;
  }

  // Plain unquoted scalar: color it as a string rather than leaving the whole
  // literal at the editor foreground.
  addSpan(spans, line, start, end, { color: 'string' }, priority);
}

export function findClosingQuote(
  text: string,
  start: number,
  limit: number,
  quote: string,
): number {
  for (let i = start + 1; i < limit; i++) {
    if (quote === '"' && text[i] === '\\' && !isEscaped(text, i)) {
      i++;
      continue;
    }
    if (text[i] === quote) {
      return i;
    }
  }
  return -1;
}

/** Styles punctuation characters (flow brackets, separators, etc.). */
export function addPunctuation(
  spans: SyntaxSpan[],
  line: ContentLine,
  characters: string,
  from = 0,
  to = line.text.length,
  priority = 5,
): void {
  for (let i = from; i < to; i++) {
    if (characters.includes(line.text[i])) {
      addSpan(spans, line, i, i + 1, { color: 'muted' }, priority);
    }
  }
}
