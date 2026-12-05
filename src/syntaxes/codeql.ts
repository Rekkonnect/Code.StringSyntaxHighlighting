import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addPunctuation, addSpan, baseSpans } from './util';

/**
 * Small CodeQL/QL colorizer: comments, strings, keywords, annotations,
 * capitalized type names, numbers and punctuation.
 */
export const codeqlColorizer: SyntaxColorizer = {
  id: 'codeql',
  aliases: ['ql'],
  colorize: colorizeCodeql,
};

const codeqlKeywords =
  /\b(from|where|select|import|class|module|predicate|result|exists|forall|in|not|and|or|if|then|else|newtype|datatype|abstract|cached|override|final|private|library|external|bindingset|language|extends|instanceof|this|super|true|false|none)\b/g;

function colorizeCodeql(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let inBlockComment = false;

  for (const line of lines) {
    const text = line.text;
    if (text.trim().length === 0) {
      continue;
    }

    const shielded = new Uint8Array(text.length);
    let start = 0;

    if (inBlockComment) {
      const close = text.indexOf('*/');
      if (close < 0) {
        addSpan(spans, line, 0, text.length, { color: 'comment', italic: true }, 30);
        continue;
      }
      addSpan(spans, line, 0, close + 2, { color: 'comment', italic: true }, 30);
      shielded.fill(1, 0, close + 2);
      inBlockComment = false;
      start = close + 2;
    }

    // Strings.
    for (const match of text.slice(start).matchAll(/"(?:[^"\\]|\\.)*"/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      addSpan(spans, line, at, end, { color: 'string' }, 20);
      shielded.fill(1, at, end);
    }

    // Line comments outside strings.
    let lineComment = -1;
    for (let i = start; i < text.length - 1; i++) {
      if (shielded[i]) {
        continue;
      }
      if (text[i] === '/' && text[i + 1] === '/') {
        lineComment = i;
        break;
      }
      if (text[i] === '/' && text[i + 1] === '*') {
        const close = text.indexOf('*/', i + 2);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'comment', italic: true }, 30);
          inBlockComment = true;
          lineComment = text.length;
          break;
        }
        addSpan(spans, line, i, close + 2, { color: 'comment', italic: true }, 30);
        shielded.fill(1, i, close + 2);
        i = close + 1;
      }
    }
    const codeEnd = lineComment >= 0 ? lineComment : text.length;
    if (lineComment >= 0 && lineComment < text.length) {
      addSpan(spans, line, lineComment, text.length, { color: 'comment', italic: true }, 30);
    }

    // Identifiers and calls.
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
        isCall ? { color: 'command', bold: true } : { color: 'variable' },
        isCall ? 12 : 8,
      );
    }

    // Annotations.
    for (const match of text.slice(start, codeEnd).matchAll(/@[A-Za-z_][\w]*/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'type', bold: true }, 14);
      }
    }

    // Keywords.
    for (const match of text.slice(start, codeEnd).matchAll(codeqlKeywords)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'keyword', bold: true }, 15);
      }
    }

    // Capitalized type names.
    for (const match of text.slice(start, codeEnd).matchAll(/\b[A-Z][A-Za-z0-9_]*\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'type', bold: true }, 14);
      }
    }

    for (const match of text.slice(start, codeEnd).matchAll(/\b\d+(?:\.\d+)?\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'number' }, 15);
      }
    }

    addPunctuation(spans, line, '{}()[].,;:+-*/<>=!', start, codeEnd, 5);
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

