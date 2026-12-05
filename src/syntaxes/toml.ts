import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import {
  addPunctuation,
  addScalar,
  addSpan,
  baseSpans,
  findCommentStart,
  findUnquotedChar,
  leadingWhitespace,
} from './util';

/**
 * A small TOML colorizer: comments, table headers, keys, quoted strings,
 * multiline strings, numbers/dates, booleans, arrays and inline tables.
 * It does not validate TOML.
 */
export const tomlColorizer: SyntaxColorizer = {
  id: 'toml',
  aliases: [],
  colorize: colorizeToml,
};

function colorizeToml(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let multiline: '"""' | "'''" | null = null;

  for (const line of lines) {
    const text = line.text;
    if (multiline) {
      const close = text.indexOf(multiline);
      if (close >= 0) {
        addSpan(spans, line, 0, close + 3, { color: 'string' }, 20);
        multiline = null;
      } else {
        addSpan(spans, line, 0, text.length, { color: 'string' }, 20);
        continue;
      }
    }

    if (text.trim().length === 0) {
      continue;
    }

    const comment = findCommentStart(text);
    const codeEnd = comment >= 0 ? comment : text.length;
    if (comment >= 0) {
      addSpan(spans, line, comment, text.length, { color: 'comment', italic: true }, 30);
    }

    const table = /^(\s*)(\[\[?)([^\]]+)(\]\]?)\s*$/.exec(text.slice(0, codeEnd));
    if (table) {
      const open = table[1].length;
      addSpan(spans, line, open, open + table[2].length, { color: 'muted' }, 5);
      addSpan(spans, line, open + table[2].length, open + table[2].length + table[3].length, { color: 'tag', bold: true }, 10);
      const closeStart = open + table[2].length + table[3].length;
      addSpan(spans, line, closeStart, closeStart + table[4].length, { color: 'muted' }, 5);
      continue;
    }

    const equals = findUnquotedChar(text, '=', 0, codeEnd);
    if (equals < 0) {
      continue;
    }

    const keyStart = leadingWhitespace(text);
    addSpan(spans, line, keyStart, equals, { color: 'key', bold: true }, 10);
    addPunctuation(spans, line, '.', keyStart, equals, 5);
    addSpan(spans, line, equals, equals + 1, { color: 'muted' }, 5);

    let valueStart = equals + 1;
    while (valueStart < codeEnd && /[ \t]/.test(text[valueStart])) {
      valueStart++;
    }

    const value = text.slice(valueStart, codeEnd).trim();
    if (value.startsWith('"""') || value.startsWith("'''")) {
      const delimiter = value.startsWith('"""') ? '"""' : "'''";
      const close = text.indexOf(delimiter, valueStart + 3);
      if (close >= 0) {
        addSpan(spans, line, valueStart, close + 3, { color: 'string' }, 20);
      } else {
        addSpan(spans, line, valueStart, codeEnd, { color: 'string' }, 20);
        multiline = delimiter;
      }
      continue;
    }

    if (value.startsWith('[') || value.startsWith('{')) {
      addPunctuation(spans, line, '[]{},:', valueStart, codeEnd, 5);
      addInlineScalars(spans, line, valueStart, codeEnd);
      styleInlineTableKeys(spans, line, valueStart, codeEnd);
    } else {
      addScalar(spans, line, valueStart, codeEnd, 20);
    }
  }

  return spans;
}

function addInlineScalars(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const text = line.text.slice(from, to);
  const pattern = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'[^']*'|\btrue\b|\bfalse\b|[-+]?\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][-+]?\d+)?|\d{4}-\d{2}-\d{2}(?:[Tt ][0-9:.+-]+)?)/g;
  for (const match of text.matchAll(pattern)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (match[0].startsWith('"') || match[0].startsWith("'")) {
      addSpan(spans, line, start, end, { color: 'string' }, 20);
    } else if (/^(true|false)$/i.test(match[0])) {
      addSpan(spans, line, start, end, { color: 'boolean' }, 20);
    } else {
      addSpan(spans, line, start, end, { color: 'number' }, 20);
    }
  }
}

function styleInlineTableKeys(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const text = line.text.slice(from, to);
  for (const match of text.matchAll(/(?:^|[{,]\s*)([A-Za-z0-9_-]+)\s*=/g)) {
    const start = from + (match.index ?? 0) + match[0].indexOf(match[1]);
    addSpan(spans, line, start, start + match[1].length, { color: 'key', bold: true }, 15);
  }
}

