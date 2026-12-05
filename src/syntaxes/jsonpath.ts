import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addSpan, baseSpans } from './util';

/**
 * Small JSONPath (RFC 9535) colorizer: the root `$` and current node `@`,
 * descendant/dot/wildcard/colon and comparison operators, dot and bracket
 * names, integer indices and slices, filters, function calls, string literals
 * and the boolean literals.
 *
 * The vocabulary has no `operator` colour, so an operator takes the keyword
 * colour without bold, exactly as `genericCaptureStyle` treats an `operator`
 * capture; the `?` filter marker is the bold keyword. Function names take the
 * command colour, the same colour the generic rule gives a `function` capture.
 * Brackets, parentheses and commas are plain: the base span already paints the
 * document foreground.
 */
export const jsonPathColorizer: SyntaxColorizer = {
  id: 'jsonpath',
  aliases: ['json-path'],
  colorize: colorizeJsonPath,
};

const functionNames = new Set(['length', 'count', 'match', 'search', 'value']);
const booleanLiterals = new Set(['true', 'false', 'null']);
const twoCharOperators = new Set(['==', '!=', '<=', '>=', '&&', '||']);
const oneCharOperators = new Set(['<', '>', '!']);

function colorizeJsonPath(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);

  for (const line of lines) {
    if (line.text.trim().length === 0) {
      continue;
    }
    scanJsonPathLine(spans, line, line.text);
  }

  return spans;
}

function scanJsonPathLine(spans: SyntaxSpan[], line: ContentLine, text: string): void {
  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }

    // String literals, and the quoted name of a bracket selector. A quote that
    // follows a `[` names a member; any other quote is a filter string.
    if (ch === '"' || ch === "'") {
      const end = skipString(text, i);
      const isName = previousNonSpace(text, i) === '[';
      addSpan(spans, line, i, end, { color: isName ? 'key' : 'string' }, 20);
      i = end;
      continue;
    }

    if (ch === '$' || ch === '@') {
      addSpan(spans, line, i, i + 1, { color: 'variable', bold: true }, 14);
      i++;
      continue;
    }

    // The descendant operator `..`, the dot operator `.` and a dot-name.
    if (ch === '.') {
      if (text[i + 1] === '.') {
        addSpan(spans, line, i, i + 2, { color: 'keyword' }, 15);
        i += 2;
      } else {
        addSpan(spans, line, i, i + 1, { color: 'keyword' }, 15);
        i++;
      }
      const name = readName(text, i);
      if (name.length > 0) {
        addSpan(spans, line, i, i + name.length, { color: 'key' }, 12);
        i += name.length;
      }
      continue;
    }

    if (ch === '*' || ch === '?') {
      addSpan(spans, line, i, i + 1, { color: 'keyword', bold: ch === '?' }, 15);
      i++;
      continue;
    }

    // The slice separator.
    if (ch === ':') {
      addSpan(spans, line, i, i + 1, { color: 'keyword' }, 15);
      i++;
      continue;
    }

    const operator = readOperator(text, i);
    if (operator.length > 0) {
      addSpan(spans, line, i, i + operator.length, { color: 'keyword' }, 15);
      i += operator.length;
      continue;
    }

    // Integer index or the integer end of a slice.
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(text[i + 1] ?? ''))) {
      const end = readInteger(text, i);
      addSpan(spans, line, i, end, { color: 'number' }, 15);
      i = end;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const word = readName(text, i);
      const next = nextNonSpace(text, i + word.length);
      if (booleanLiterals.has(word)) {
        addSpan(spans, line, i, i + word.length, { color: 'boolean' }, 15);
      } else if (functionNames.has(word) && next === '(') {
        addSpan(spans, line, i, i + word.length, { color: 'command', bold: true }, 16);
      } else {
        addSpan(spans, line, i, i + word.length, { color: 'key' }, 10);
      }
      i += word.length;
      continue;
    }

    // Brackets, parentheses and commas stay plain.
    i++;
  }
}

function skipString(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === quote) {
      return i + 1;
    }
    i++;
  }
  return text.length;
}

function readName(text: string, start: number): string {
  let i = start;
  while (i < text.length && /[A-Za-z0-9_]/.test(text[i])) {
    i++;
  }
  return text.slice(start, i);
}

function readInteger(text: string, start: number): number {
  let i = start;
  if (text[i] === '-') {
    i++;
  }
  while (i < text.length && /[0-9]/.test(text[i])) {
    i++;
  }
  return i;
}

function readOperator(text: string, start: number): string {
  const two = text.slice(start, start + 2);
  if (twoCharOperators.has(two)) {
    return two;
  }
  return oneCharOperators.has(text[start]) ? text[start] : '';
}

function previousNonSpace(text: string, start: number): string {
  for (let i = start - 1; i >= 0; i--) {
    if (text[i] !== ' ' && text[i] !== '\t') {
      return text[i];
    }
  }
  return '';
}

function nextNonSpace(text: string, start: number): string {
  for (let i = start; i < text.length; i++) {
    if (text[i] !== ' ' && text[i] !== '\t') {
      return text[i];
    }
  }
  return '';
}
