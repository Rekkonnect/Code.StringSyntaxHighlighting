import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addSpan, baseSpans, isEscaped, leadingWhitespace } from './util';

/**
 * A small TOON (Token-Oriented Object Notation) colorizer: comments, keys,
 * array headers, field lists, list markers and primitive values.
 * It does not validate TOON.
 */
export const toonColorizer: SyntaxColorizer = {
  id: 'toon',
  aliases: [],
  colorize: colorizeToon,
};

function colorizeToon(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);

  for (const line of lines) {
    const text = line.text;
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      continue;
    }

    const indent = leadingWhitespace(text);
    if (trimmed.startsWith('#')) {
      addSpan(spans, line, indent, text.length, { color: 'comment', italic: true }, 30);
      continue;
    }

    let position = indent;
    if (text[position] === '-' && (position + 1 >= text.length || /\s/.test(text[position + 1]))) {
      addSpan(spans, line, position, position + 1, { color: 'muted' }, 5);
      position++;
      while (position < text.length && /[ \t]/.test(text[position])) {
        position++;
      }
    }

    const valueStart = position;
    const key = /^([^\s:#[\]{}\/,|]+)/.exec(text.slice(position));
    if (!key) {
      styleValues(spans, line, valueStart, text.length);
      continue;
    }

    const keyEnd = position + key[1].length;
    let cursor = keyEnd;
    let isHeader = false;

    if (text[cursor] === '[') {
      const close = text.indexOf(']', cursor + 1);
      if (close >= 0) {
        cursor = close + 1;
        isHeader = true;
      }
    }

    if (text[cursor] === '{') {
      const close = findMatching(text, cursor, '{', '}');
      if (close >= 0) {
        cursor = close + 1;
        isHeader = true;
      }
    }

    if (text[cursor] === ':') {
      isHeader = true;
    }

    if (!isHeader) {
      styleValues(spans, line, valueStart, text.length);
      continue;
    }

    addSpan(spans, line, position, keyEnd, { color: 'key', bold: true }, 10);
    cursor = keyEnd;

    if (text[cursor] === '[') {
      const close = text.indexOf(']', cursor + 1);
      if (close >= 0) {
        addSpan(spans, line, cursor, cursor + 1, { color: 'muted' }, 5);
        addSpan(spans, line, cursor + 1, close, { color: 'number' }, 15);
        addSpan(spans, line, close, close + 1, { color: 'muted' }, 5);
        cursor = close + 1;
      }
    }

    if (text[cursor] === '{') {
      const close = findMatching(text, cursor, '{', '}');
      if (close >= 0) {
        addSpan(spans, line, cursor, cursor + 1, { color: 'muted' }, 5);
        for (const field of text.slice(cursor + 1, close).matchAll(/[A-Za-z_][\w.-]*/g)) {
          const start = cursor + 1 + (field.index ?? 0);
          addSpan(spans, line, start, start + field[0].length, { color: 'attribute', bold: true }, 15);
        }
        addSpan(spans, line, close, close + 1, { color: 'muted' }, 5);
        cursor = close + 1;
      }
    }

    if (text[cursor] === ':') {
      addSpan(spans, line, cursor, cursor + 1, { color: 'muted' }, 5);
      cursor++;
    }

    styleValues(spans, line, cursor, text.length);
  }

  return spans;
}

function styleValues(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const text = line.text;
  let start = from;
  let quote: string | null = null;
  let i = from;

  // Split on the active TOON delimiters, not inside quoted strings. Each cell
  // is classified as a whole, so tabular values such as "A1" and "B2" stay one
  // string token instead of becoming "A" + "1".
  while (i <= to) {
    const ch = i < to ? text[i] : ',';

    if (quote) {
      if (quote === '"' && ch === '\\' && !isEscaped(text, i)) {
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }

    if (i === to || ch === ',' || ch === '|' || ch === '\t') {
      styleCell(spans, line, start, i);
      if (i < to) {
        addSpan(spans, line, i, i + 1, { color: 'muted' }, 5);
      }
      start = i + 1;
    }

    i++;
  }
}

function styleCell(
  spans: SyntaxSpan[],
  line: ContentLine,
  startColumn: number,
  endColumn: number,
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
  if (value.startsWith('"') || value.startsWith("'")) {
    addSpan(spans, line, start, end, { color: 'string' }, 20);
    addSpan(spans, line, start, start + 1, { color: 'muted' }, 21);
    addSpan(spans, line, end - 1, end, { color: 'muted' }, 21);
    return;
  }
  if (/^(true|false)$/i.test(value)) {
    addSpan(spans, line, start, end, { color: 'boolean' }, 20);
    return;
  }
  if (/^null$/i.test(value)) {
    addSpan(spans, line, start, end, { color: 'null' }, 20);
    return;
  }
  if (/^[+-]?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(value)) {
    addSpan(spans, line, start, end, { color: 'number' }, 20);
    return;
  }
  addSpan(spans, line, start, end, { color: 'string' }, 20);
}

function findMatching(text: string, open: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === openChar) {
      depth++;
    } else if (text[i] === closeChar) {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

