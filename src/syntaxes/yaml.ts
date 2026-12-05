import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import {
  addPunctuation,
  addScalar,
  addSpan,
  baseSpans,
  findCommentStart,
  leadingWhitespace,
} from './util';

/**
 * A deliberately small YAML colorizer: mappings, list items, comments, quoted
 * and primitive scalars, anchors/tags, flow punctuation and block scalars.
 * It does not validate YAML.
 */
export const yamlColorizer: SyntaxColorizer = {
  id: 'yaml',
  aliases: ['yml'],
  colorize: colorizeYaml,
};

function colorizeYaml(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let blockIndent: number | null = null;

  for (const line of lines) {
    const text = line.text;
    if (text.trim().length === 0) {
      continue;
    }

    const indent = leadingWhitespace(text);
    if (blockIndent !== null) {
      if (indent > blockIndent) {
        addSpan(spans, line, 0, text.length, { color: 'string' }, 15);
        continue;
      }
      blockIndent = null;
    }

    const comment = findCommentStart(text);
    const codeEnd = comment >= 0 ? comment : text.length;
    if (comment >= 0) {
      addSpan(spans, line, comment, text.length, { color: 'comment', italic: true }, 30);
    }

    let position = indent;
    const documentMarker = /^(---|\.\.\.)\s*$/.exec(text.slice(position, codeEnd));
    if (documentMarker) {
      addSpan(spans, line, position, codeEnd, { color: 'muted' }, 10);
      continue;
    }

    if (text[position] === '-' && (position + 1 >= codeEnd || /\s/.test(text[position + 1]))) {
      addSpan(spans, line, position, position + 1, { color: 'muted' }, 5);
      position++;
      while (position < codeEnd && /[ \t]/.test(text[position])) {
        position++;
      }
    }

    const keyMatch = /^([^\s:#][^:]*?)(\s*):(?=\s|$)/.exec(text.slice(position, codeEnd));
    let valueStart = position;
    if (keyMatch) {
      const keyEnd = position + keyMatch[1].length;
      addSpan(spans, line, position, keyEnd, { color: 'key', bold: true }, 10);
      const colon = keyEnd + (keyMatch[2]?.length ?? 0);
      addSpan(spans, line, colon, colon + 1, { color: 'muted' }, 5);
      valueStart = colon + 1;
    }

    const value = text.slice(valueStart, codeEnd).trimStart();
    if (value.startsWith('[') || value.startsWith('{')) {
      addPunctuation(spans, line, '[]{},:', valueStart, codeEnd, 5);
      addInlineScalars(spans, line, valueStart, codeEnd);
    } else {
      addScalar(spans, line, valueStart, codeEnd, 20);
    }

    styleAnchorsAndTags(spans, line, valueStart, codeEnd);

    if (/[|>][+-]?\d*\s*$/.test(text.slice(valueStart, codeEnd))) {
      blockIndent = indent;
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
  const pattern = /("[^"]*"|'[^']*'|\btrue\b|\bfalse\b|\bnull\b|~|[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/g;
  for (const match of text.matchAll(pattern)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (match[0].startsWith('"') || match[0].startsWith("'")) {
      addSpan(spans, line, start, end, { color: 'string' }, 20);
    } else if (/^(true|false)$/i.test(match[0])) {
      addSpan(spans, line, start, end, { color: 'boolean' }, 20);
    } else if (/^(null|~)$/i.test(match[0])) {
      addSpan(spans, line, start, end, { color: 'null' }, 20);
    } else {
      addSpan(spans, line, start, end, { color: 'number' }, 20);
    }
  }

  for (const match of text.matchAll(/[A-Za-z_][\w./:-]*/g)) {
    const start = from + (match.index ?? 0);
    addSpan(spans, line, start, start + match[0].length, { color: 'string' }, 10);
  }
}

function styleAnchorsAndTags(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const text = line.text.slice(from, to);
  for (const match of text.matchAll(/(?:^|\s)([&*][\w-]+)/g)) {
    const start = from + (match.index ?? 0) + match[0].length - match[1].length;
    addSpan(spans, line, start, start + match[1].length, { color: 'variable', italic: true }, 15);
  }
  for (const match of text.matchAll(/(?:^|\s)(!{1,2}[^\s]+)/g)) {
    const start = from + (match.index ?? 0) + match[0].length - match[1].length;
    addSpan(spans, line, start, start + match[1].length, { color: 'type', bold: true }, 15);
  }
}

