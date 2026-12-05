import { ValueDialect } from '../value';
import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * Assumed denotations for Python database APIs. Every rule is still gated by
 * the target's content gate, so a literal that is not a query stays plain.
 *
 * `text` is SQLAlchemy's text() constructor and `raw` is Django's
 * `Model.objects.raw()`. They are receiver-agnostic because a call-site rule
 * only names the callee; the content gate is what keeps false positives out.
 */
const CALL_SITES: readonly CallSiteRule[] = [
  { callee: 'execute', argument: 0, target: 'sql' },
  { callee: 'executemany', argument: 0, target: 'sql' },
  { callee: 'text', argument: 0, target: 'sql' },
  { callee: 'raw', argument: 0, target: 'sql' },
];

/** Prefix letters this host reads, in any order and any case. */
const PREFIX_LETTERS = new Set(['r', 'b', 'f', 't', 'u']);

/** Python allows at most three prefix letters (`rb`, `fr`, ...). */
const MAX_PREFIX_LENGTH = 3;

interface PythonString {
  /** Offset of the prefix's first letter, or of the quote when unprefixed. */
  readonly start: number;
  /** Offset just past the closing quote. */
  readonly end: number;
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly raw: boolean;
  /** f-strings and t-strings have `{...}` replacement fields. */
  readonly interpolated: boolean;
  readonly triple: boolean;
}

/**
 * Finds every Python string literal in a document.
 *
 * The scan is lexical: comments are skipped, and a literal is consumed as a
 * whole so a quote or `#` inside it cannot be mistaken for syntax. That is
 * enough for denotation, which only cares about literals and the line above
 * them, without parsing the host grammar.
 */
export function findPythonLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === '#') {
      i = skipLine(text, i);
      continue;
    }
    const parsed = tryReadString(text, i);
    if (parsed) {
      literals.push(toLiteral(text, parsed));
      i = parsed.end;
      continue;
    }
    i++;
  }
  return literals;
}

function tryReadString(text: string, at: number): PythonString | undefined {
  const ch = text[at];
  let prefix = '';
  let quoteStart = at;

  if (ch === '"' || ch === "'") {
    quoteStart = at;
  } else if (isAsciiLetter(ch) && PREFIX_LETTERS.has(ch.toLowerCase())) {
    let j = at;
    while (
      j < text.length &&
      j - at < MAX_PREFIX_LENGTH &&
      isAsciiLetter(text[j]) &&
      PREFIX_LETTERS.has(text[j].toLowerCase())
    ) {
      j++;
    }
    // A fourth prefix letter means this is an identifier, not a prefix.
    if (
      j - at >= MAX_PREFIX_LENGTH &&
      j < text.length &&
      isAsciiLetter(text[j]) &&
      PREFIX_LETTERS.has(text[j].toLowerCase())
    ) {
      return undefined;
    }
    if (text[j] !== '"' && text[j] !== "'") {
      return undefined;
    }
    // `myr"x"` is not a prefixed literal; the quote is still found later.
    if (at > 0 && isIdentifierChar(text[at - 1])) {
      return undefined;
    }
    prefix = text.slice(at, j).toLowerCase();
    quoteStart = j;
  } else {
    return undefined;
  }

  const quote = text[quoteStart];
  const triple = text[quoteStart + 1] === quote && text[quoteStart + 2] === quote;
  const quoteLength = triple ? 3 : 1;
  const contentStart = quoteStart + quoteLength;
  let p = contentStart;
  let contentEnd = -1;

  while (p < text.length) {
    const current = text[p];
    // A backslash protects the next character from ending the literal, even in
    // a raw string: `r"\""` is still one literal.
    if (current === '\\') {
      p += 2;
      continue;
    }
    if (triple) {
      if (current === quote && text[p + 1] === quote && text[p + 2] === quote) {
        contentEnd = p;
        break;
      }
      p++;
      continue;
    }
    if (current === quote) {
      contentEnd = p;
      break;
    }
    // A single-quoted literal cannot contain an unescaped line break.
    if (current === '\n' || current === '\r') {
      return undefined;
    }
    p++;
  }

  if (contentEnd < 0) {
    return undefined;
  }

  return {
    start: at,
    end: contentEnd + quoteLength,
    contentStart,
    contentEnd,
    raw: prefix.includes('r'),
    interpolated: prefix.includes('f') || prefix.includes('t'),
    triple,
  };
}

function toLiteral(text: string, parsed: PythonString): HostLiteral {
  const content = text.slice(parsed.contentStart, parsed.contentEnd);
  const call = callSiteAt(text, parsed.start);
  const dialect: ValueDialect = parsed.raw ? 'none' : 'python';
  return {
    start: parsed.start,
    end: parsed.end,
    contentStart: parsed.contentStart,
    contentEnd: parsed.contentEnd,
    content,
    dialect,
    holes: parsed.interpolated ? findReplacementFields(text, parsed.contentStart, parsed.contentEnd) : [],
    multiLine: parsed.triple || content.includes('\n'),
    callee: call?.callee,
    argument: call?.argument,
  };
}

/**
 * The callee rule when the literal is the first positional argument of a call.
 * Only a `(` directly before the literal (ignoring whitespace) counts, so a
 * later argument or an unrelated expression never matches.
 */
function callSiteAt(text: string, literalStart: number): CallSiteRule | undefined {
  let i = literalStart - 1;
  while (i >= 0 && isWhitespace(text[i])) {
    i--;
  }
  if (i < 0 || text[i] !== '(') {
    return undefined;
  }
  i--;
  while (i >= 0 && isWhitespace(text[i])) {
    i--;
  }
  const end = i + 1;
  while (i >= 0 && isIdentifierChar(text[i])) {
    i--;
  }
  const callee = text.slice(i + 1, end);
  if (!callee) {
    return undefined;
  }
  return CALL_SITES.find((rule) => rule.callee === callee && rule.argument === 0);
}

/**
 * `{...}` replacement fields of an f-string or t-string. `{{` and `}}` are
 * literal braces, not holes. A hole includes its braces, matching the value
 * model's convention.
 */
function findReplacementFields(
  text: string,
  from: number,
  to: number,
): { start: number; end: number }[] {
  const holes: { start: number; end: number }[] = [];
  let p = from;
  while (p < to) {
    if (text[p] === '{') {
      if (text[p + 1] === '{') {
        p += 2;
        continue;
      }
      const end = findHoleEnd(text, p, to);
      if (end !== undefined) {
        holes.push({ start: p, end });
        p = end;
        continue;
      }
      p++;
      continue;
    }
    if (text[p] === '}' && text[p + 1] === '}') {
      p += 2;
      continue;
    }
    p++;
  }
  return holes;
}

/** Finds the `}` that closes a replacement field opened at `open`. */
function findHoleEnd(text: string, open: number, limit: number): number | undefined {
  let depth = 1;
  let p = open + 1;
  while (p < limit) {
    const ch = text[p];
    if (ch === '\\') {
      p += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      p = skipNestedString(text, p, limit);
      continue;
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
  return undefined;
}

function skipNestedString(text: string, at: number, limit: number): number {
  const quote = text[at];
  const triple = text[at + 1] === quote && text[at + 2] === quote;
  const step = triple ? 3 : 1;
  let p = at + step;
  while (p < limit) {
    const ch = text[p];
    if (ch === '\\') {
      p += 2;
      continue;
    }
    if (triple) {
      if (ch === quote && text[p + 1] === quote && text[p + 2] === quote) {
        return p + 3;
      }
      p++;
      continue;
    }
    if (ch === quote) {
      return p + 1;
    }
    p++;
  }
  return limit;
}

function skipLine(text: string, at: number): number {
  const newline = text.indexOf('\n', at);
  return newline === -1 ? text.length : newline;
}

function isAsciiLetter(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z]/.test(ch);
}

function isIdentifierChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

export const pythonHost: HostAdapter = {
  id: 'python',
  languageIds: ['python'],
  grammarId: 'python',
  commentStyles: ['hash'],
  annotations: [],
  templateTags: [],
  callSites: CALL_SITES,
  findLiterals: findPythonLiterals,
  shipped: true,
};
