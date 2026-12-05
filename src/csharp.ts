/**
 * A deliberately small C# lexical scanner.
 *
 * It does not build a syntax tree: it only needs to find every string literal
 * (with interpolation holes) and the significant tokens around it, so the
 * extension can decide what the literal is assigned to. Comments, preprocessor
 * directives, char literals and numbers are consumed so quotes inside them are
 * never mistaken for strings.
 */

export type StringKind = 'regular' | 'verbatim' | 'raw';

export interface SourceRange {
  start: number;
  end: number;
}

export interface StringLiteralInfo {
  /** Offset of the first character of the literal, including $ / @ prefixes. */
  start: number;
  /** Offset just past the closing delimiter. */
  end: number;
  /** Offset of the first content character. */
  contentStart: number;
  /** Offset of the last content character (the closing delimiter starts here). */
  contentEnd: number;
  /** Offset of the first opening quote. */
  quoteStart: number;
  kind: StringKind;
  interpolated: boolean;
  dollarCount: number;
  /** Interpolation holes, including their braces. */
  holes: SourceRange[];
}

export interface Token {
  kind: 'ident' | 'punct' | 'number' | 'other';
  text: string;
  start: number;
  end: number;
}

export interface LexResult {
  tokens: Token[];
  strings: StringLiteralInfo[];
}

const punctuation = [
  '??=',
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '??',
  '?.',
  '::',
  '->',
  '++',
  '--',
  '&&',
  '||',
  '<<',
  '>>',
  '..',
];

function isIdentStart(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    ch === '_' ||
    (ch.length === 1 && ch.charCodeAt(0) > 127)
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function countRun(text: string, start: number, ch: string): number {
  let i = start;
  while (i < text.length && text[i] === ch) {
    i++;
  }
  return i - start;
}

function skipLine(text: string, from: number): number {
  const index = text.indexOf('\n', from);
  return index === -1 ? text.length : index;
}

function onlyWhitespaceBeforeOnLine(text: string, offset: number): boolean {
  let i = offset - 1;
  while (i >= 0 && text[i] !== '\n') {
    if (text[i] !== ' ' && text[i] !== '\t' && text[i] !== '\r') {
      return false;
    }
    i--;
  }
  return true;
}

function readCharLiteral(text: string, start: number): number {
  // start points at the opening apostrophe.
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === "'") {
      return i + 1;
    }
    if (text[i] === '\n') {
      return i;
    }
    i++;
  }
  return text.length;
}

function readIdentifier(text: string, start: number): number {
  let i = start;
  if (text[i] === '@') {
    i++;
  }
  while (i < text.length && isIdentPart(text[i])) {
    i++;
  }
  return i;
}

function readNumber(text: string, start: number): number {
  let i = start;
  while (i < text.length && /[0-9a-fA-FxXbBoO._]/.test(text[i])) {
    i++;
  }
  while (i < text.length && /[uUlLfFdDmM]/.test(text[i])) {
    i++;
  }
  return i;
}

interface PrefixInfo {
  quoteStart: number;
  dollars: number;
  verbatim: boolean;
}

function readPrefix(text: string, start: number): PrefixInfo | null {
  let i = start;
  let dollars = 0;
  let verbatim = false;
  while (i < text.length && (text[i] === '$' || text[i] === '@')) {
    if (text[i] === '$') {
      dollars++;
    } else {
      if (verbatim) {
        return null;
      }
      verbatim = true;
    }
    i++;
  }
  if (text[i] !== '"') {
    return null;
  }
  return { quoteStart: i, dollars, verbatim };
}

function tryReadString(text: string, start: number): StringLiteralInfo | null {
  const prefix = readPrefix(text, start);
  if (!prefix) {
    return null;
  }
  const quoteRun = countRun(text, prefix.quoteStart, '"');
  const isRaw = quoteRun >= 3;
  if (isRaw) {
    if (prefix.verbatim) {
      return null;
    }
    return readRawString(text, start, prefix.quoteStart, quoteRun, prefix.dollars);
  }
  if (prefix.dollars > 1) {
    return null;
  }
  return readQuotedString(text, start, prefix.quoteStart, prefix.dollars, prefix.verbatim);
}

function readQuotedString(
  text: string,
  start: number,
  quoteStart: number,
  dollars: number,
  verbatim: boolean,
): StringLiteralInfo {
  const contentStart = quoteStart + 1;
  const holes: SourceRange[] = [];
  let p = contentStart;
  let closed = false;

  while (p < text.length) {
    const ch = text[p];

    if (!verbatim && ch === '\n') {
      break;
    }

    if (!verbatim && ch === '\r') {
      break;
    }

    if (verbatim) {
      if (ch === '"') {
        if (text[p + 1] === '"') {
          p += 2;
          continue;
        }
        closed = true;
        break;
      }
    } else if (ch === '\\') {
      p += 2;
      continue;
    } else if (ch === '"') {
      closed = true;
      break;
    }

    if (dollars > 0 && ch === '{') {
      if (text[p + 1] === '{') {
        p += 2;
        continue;
      }
      const holeEnd = findInterpolationEnd(text, p, 1);
      if (holeEnd !== null) {
        holes.push({ start: p, end: holeEnd });
        p = holeEnd;
        continue;
      }
    }

    p++;
  }

  const contentEnd = closed ? p : Math.min(p, text.length);
  const end = closed ? p + 1 : contentEnd;
  return {
    start,
    end,
    contentStart,
    contentEnd,
    quoteStart,
    kind: verbatim ? 'verbatim' : 'regular',
    interpolated: dollars > 0,
    dollarCount: dollars,
    holes,
  };
}

function readRawString(
  text: string,
  start: number,
  quoteStart: number,
  quoteCount: number,
  dollars: number,
): StringLiteralInfo {
  const contentStart = quoteStart + quoteCount;
  const holes: SourceRange[] = [];
  let p = contentStart;
  let contentEnd = text.length;
  let closed = false;

  while (p < text.length) {
    if (dollars > 0 && text[p] === '{') {
      const run = countRun(text, p, '{');
      if (run >= dollars) {
        const holeStart = p + run - dollars;
        const holeEnd = findInterpolationEnd(text, holeStart, dollars);
        if (holeEnd !== null) {
          holes.push({ start: holeStart, end: holeEnd });
          p = holeEnd;
          continue;
        }
        p += run;
        continue;
      }
      p += run;
      continue;
    }

    if (text[p] === '"') {
      const run = countRun(text, p, '"');
      if (run >= quoteCount) {
        contentEnd = p;
        closed = true;
        break;
      }
      p += run;
      continue;
    }

    p++;
  }

  const end = closed ? contentEnd + quoteCount : contentEnd;
  return {
    start,
    end,
    contentStart,
    contentEnd,
    quoteStart,
    kind: 'raw',
    interpolated: dollars > 0,
    dollarCount: dollars,
    holes,
  };
}

/**
 * Finds the end (exclusive) of an interpolation hole that starts at `openBrace`.
 * `braceCount` is the number of `$` in the interpolated string: the hole is
 * closed by a run of that many `}`.
 */
function findInterpolationEnd(text: string, openBrace: number, braceCount: number): number | null {
  let p = openBrace + braceCount;
  if (braceCount === 1) {
    let depth = 1;
    while (p < text.length) {
      const ch = text[p];

      if (ch === '/' && text[p + 1] === '/') {
        p = skipLine(text, p);
        continue;
      }
      if (ch === '/' && text[p + 1] === '*') {
        const close = text.indexOf('*/', p + 2);
        p = close === -1 ? text.length : close + 2;
        continue;
      }
      if (ch === '\'') {
        p = readCharLiteral(text, p);
        continue;
      }
      if (ch === '"' || ch === '$' || ch === '@') {
        const nested = tryReadString(text, p);
        if (nested) {
          p = nested.end;
          continue;
        }
      }
      if (ch === '{') {
        depth++;
        p++;
        continue;
      }
      if (ch === '}') {
        depth--;
        if (depth === 0) {
          return p + 1;
        }
        p++;
        continue;
      }
      p++;
    }
    return null;
  }

  // Raw interpolated string: the hole ends at the next run of `braceCount`
  // closing braces, ignoring strings, comments and char literals.
  while (p < text.length) {
    const ch = text[p];
    if (ch === '/' && text[p + 1] === '/') {
      p = skipLine(text, p);
      continue;
    }
    if (ch === '/' && text[p + 1] === '*') {
      const close = text.indexOf('*/', p + 2);
      p = close === -1 ? text.length : close + 2;
      continue;
    }
    if (ch === '\'') {
      p = readCharLiteral(text, p);
      continue;
    }
    if (ch === '"' || ch === '$' || ch === '@') {
      const nested = tryReadString(text, p);
      if (nested) {
        p = nested.end;
        continue;
      }
    }
    if (ch === '}') {
      const run = countRun(text, p, '}');
      if (run >= braceCount) {
        return p + braceCount;
      }
      p += run;
      continue;
    }
    p++;
  }
  return null;
}

export function lexCSharp(text: string): LexResult {
  const tokens: Token[] = [];
  const strings: StringLiteralInfo[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }

    if (ch === '/' && text[i + 1] === '/') {
      i = skipLine(text, i);
      continue;
    }

    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }

    if (ch === '#' && onlyWhitespaceBeforeOnLine(text, i)) {
      i = skipLine(text, i);
      continue;
    }

    if (ch === '\'') {
      i = readCharLiteral(text, i);
      continue;
    }

    if (ch === '"' || ch === '$' || (ch === '@' && !isIdentPart(text[i + 1] ?? ''))) {
      const literal = tryReadString(text, i);
      if (literal) {
        strings.push(literal);
        i = literal.end;
        continue;
      }
    }

    if (isIdentStart(ch) || (ch === '@' && isIdentStart(text[i + 1] ?? ''))) {
      const end = readIdentifier(text, i);
      tokens.push({ kind: 'ident', text: text.slice(i, end), start: i, end });
      i = end;
      continue;
    }

    if (isDigit(ch)) {
      const end = readNumber(text, i);
      tokens.push({ kind: 'number', text: text.slice(i, end), start: i, end });
      i = end;
      continue;
    }

    let matched = false;
    for (const op of punctuation) {
      if (text.startsWith(op, i)) {
        tokens.push({ kind: 'punct', text: op, start: i, end: i + op.length });
        i += op.length;
        matched = true;
        break;
      }
    }
    if (matched) {
      continue;
    }

    tokens.push({ kind: 'punct', text: ch, start: i, end: i + 1 });
    i++;
  }

  return { tokens, strings };
}

/** Index of the last token that ends at or before `offset`, or -1. */
export function previousTokenIndex(tokens: readonly Token[], offset: number): number {
  let low = 0;
  let high = tokens.length - 1;
  let result = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (tokens[mid].end <= offset) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

/** Index of the first token that starts at or after `offset`, or -1. */
export function nextTokenIndex(tokens: readonly Token[], offset: number): number {
  let low = 0;
  let high = tokens.length - 1;
  let result = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (tokens[mid].start >= offset) {
      result = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return result;
}
