import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addPunctuation, addSpan, baseSpans } from './util';

/**
 * Small GraphQL colorizer: comments, strings (including block strings),
 * keywords, variables, directives, type declarations and punctuation.
 */
export const graphqlColorizer: SyntaxColorizer = {
  id: 'graphql',
  aliases: ['gql'],
  colorize: colorizeGraphql,
};

const graphqlKeywords =
  /\b(query|mutation|subscription|fragment|on|type|interface|union|enum|input|scalar|schema|extend|directive|implements|repeatable|true|false|null)\b/g;

function colorizeGraphql(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let inBlockString = false;

  for (const line of lines) {
    const text = line.text;
    if (text.trim().length === 0) {
      continue;
    }

    const shielded = new Uint8Array(text.length);
    let start = 0;

    if (inBlockString) {
      const close = text.indexOf('"""');
      if (close < 0) {
        addSpan(spans, line, 0, text.length, { color: 'string' }, 20);
        continue;
      }
      addSpan(spans, line, 0, close + 3, { color: 'string' }, 20);
      inBlockString = false;
      start = close + 3;
      shielded.fill(1, 0, close + 3);
    }

    // Comments start at # outside strings.
    let comment = -1;
    let quote: string | null = null;
    for (let i = start; i < text.length; i++) {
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
      if (ch === '#') {
        comment = i;
        break;
      }
    }
    const codeEnd = comment >= 0 ? comment : text.length;
    if (comment >= 0) {
      addSpan(spans, line, comment, text.length, { color: 'comment', italic: true }, 30);
    }

    // Block strings first.
    let p = start;
    while (p < codeEnd) {
      if (text.startsWith('"""', p)) {
        const close = text.indexOf('"""', p + 3);
        if (close < 0) {
          addSpan(spans, line, p, codeEnd, { color: 'string' }, 20);
          shielded.fill(1, p, codeEnd);
          inBlockString = true;
          p = codeEnd;
          break;
        }
        addSpan(spans, line, p, close + 3, { color: 'string' }, 20);
        shielded.fill(1, p, close + 3);
        p = close + 3;
        continue;
      }
      p++;
    }

    // Regular strings.
    for (const match of text.slice(start, codeEnd).matchAll(/"(?:[^"\\]|\\.)*"/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (overlaps(shielded, at, end)) {
        continue;
      }
      addSpan(spans, line, at, end, { color: 'string' }, 20);
      shielded.fill(1, at, end);
    }

    // Variables and directives.
    for (const match of text.slice(start, codeEnd).matchAll(/\$[A-Za-z_][\w]*/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'variable', bold: true }, 14);
      }
    }
    for (const match of text.slice(start, codeEnd).matchAll(/@[A-Za-z_][\w]*/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'attribute', italic: true }, 14);
      }
    }

    // Field/operation names and type-like names.
    for (const match of text.slice(start, codeEnd).matchAll(/\b[A-Za-z_]\w*\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (overlaps(shielded, at, end)) {
        continue;
      }
      const isCall = /^\s*\(/.test(text.slice(end, codeEnd));
      addSpan(
        spans,
        line,
        at,
        end,
        isCall ? { color: 'command', bold: true } : { color: 'key' },
        isCall ? 10 : 8,
      );
    }
    for (const match of text.slice(start, codeEnd).matchAll(/\b[A-Z][A-Za-z0-9_]*\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'type', bold: true }, 11);
      }
    }

    // Keywords.
    for (const match of text.slice(start, codeEnd).matchAll(graphqlKeywords)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'keyword', bold: true }, 15);
      }
    }

    // Type names after type-introducing keywords.
    for (const match of text.slice(start, codeEnd).matchAll(/\b(type|interface|union|enum|input|scalar|schema|directive)\s+([A-Za-z_][\w]*)/g)) {
      const at = start + (match.index ?? 0) + match[0].indexOf(match[2]);
      const end = at + match[2].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'type', bold: true }, 16);
      }
    }

    for (const match of text.slice(start, codeEnd).matchAll(/-?\b\d+(?:\.\d+)?\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'number' }, 15);
      }
    }

    addPunctuation(spans, line, '{}()[]:!,=|&', start, codeEnd, 5);
  }

  return spans;
}

function overlaps(shielded: Uint8Array, start: number, end: number): boolean {
  for (let i = Math.max(0, start); i < Math.min(shielded.length, end); i++) {
    if (shielded[i]) {
      return true;
    }
  }
  return false;
}

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    count++;
  }
  return count % 2 === 1;
}

