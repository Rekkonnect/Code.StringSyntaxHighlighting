import { ValueDialect } from '../value';
import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * Assumed denotations for Ruby database APIs. Every rule is still gated by the
 * target's content gate, so a literal that is not a query stays plain.
 */
const CALL_SITES: readonly CallSiteRule[] = [
  { callee: 'find_by_sql', argument: 0, target: 'sql' },
  { callee: 'count_by_sql', argument: 0, target: 'sql' },
  { callee: 'execute', argument: 0, target: 'sql' },
];

/** Delimiters that pair with a different closing character. */
const PAIRS: Readonly<Record<string, string>> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '<': '>',
};

/** %-literals that are not strings this host reads; skipped to avoid false hits. */
const OTHER_PERCENT_KINDS = new Set(['w', 'W', 'i', 'I', 'r', 'x', 's']);

interface Delimited {
  readonly contentStart: number;
  readonly contentEnd: number;
  /** Offset just past the closing delimiter. */
  readonly end: number;
}

interface RubyString extends Delimited {
  /** Offset of the opening `%`, `'` or `"`. */
  readonly start: number;
  readonly dialect: ValueDialect;
  readonly interpolated: boolean;
}

interface HeredocOpener {
  /** Offset of `<<`. */
  readonly start: number;
  /** Offset just past the opener token: the identifier, or its closing quote. */
  readonly markerEnd: number;
  readonly identifier: string;
  /** True for `<<-ID` and `<<~ID`, whose terminator may be indented. */
  readonly indented: boolean;
  /** True for a single-quoted identifier, which does not interpolate. */
  readonly singleQuoted: boolean;
  readonly callee?: string;
  readonly argument?: number;
}

/**
 * Finds every Ruby string literal and heredoc in a document.
 *
 * The scan is lexical. Comments are skipped, string bodies are consumed as a
 * whole (so a quote or `#` inside them cannot start another literal), and a
 * heredoc's body is read from the lines that follow its opener. Heredocs are
 * queued per line, so two openers on one line take the following bodies in
 * order.
 */
export function findRubyLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  let pending: HeredocOpener[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\n') {
      i++;
      if (pending.length > 0) {
        i = readHeredocBodies(text, i, pending, literals);
        pending = [];
      }
      continue;
    }

    if (ch === '#') {
      i = skipLine(text, i);
      continue;
    }

    if (ch === '<' && text[i + 1] === '<') {
      const opener = tryReadHeredoc(text, i);
      if (opener) {
        pending.push(opener);
        i = opener.markerEnd;
        continue;
      }
    }

    if (ch === '%') {
      const skipped = skipOtherPercentLiteral(text, i);
      if (skipped !== undefined) {
        i = skipped;
        continue;
      }
    }

    const parsed = tryReadString(text, i);
    if (parsed) {
      literals.push(toLiteral(text, parsed));
      i = parsed.end;
      continue;
    }

    i++;
  }

  // Heredoc literals are queued after the opener line's other literals; sort
  // so callers always see source order.
  literals.sort((left, right) => left.start - right.start);
  return literals;
}

function tryReadString(text: string, at: number): RubyString | undefined {
  const ch = text[at];
  if (ch === "'") {
    return readQuoted(text, at, at, 'ruby-single', false);
  }
  if (ch === '"') {
    return readQuoted(text, at, at, 'ruby-double', true);
  }
  if (ch === '%') {
    return tryReadPercent(text, at);
  }
  return undefined;
}

function readQuoted(
  text: string,
  start: number,
  openIndex: number,
  dialect: ValueDialect,
  interpolated: boolean,
): RubyString | undefined {
  const scanned = scanDelimited(text, openIndex, text[openIndex], false, interpolated);
  if (!scanned) {
    return undefined;
  }
  return { start, ...scanned, dialect, interpolated };
}

function tryReadPercent(text: string, at: number): RubyString | undefined {
  let j = at + 1;
  let kind: string | undefined;
  if (text[j] === 'q' || text[j] === 'Q') {
    kind = text[j];
    j++;
  }
  const delimiter = text[j];
  if (!isDelimiter(delimiter)) {
    return undefined;
  }
  // Bare `%%` and `%=` are operators, not strings.
  if (kind === undefined && (delimiter === '%' || delimiter === '=')) {
    return undefined;
  }
  const close = PAIRS[delimiter] ?? delimiter;
  const interpolated = kind !== 'q';
  const scanned = scanDelimited(text, j, close, close !== delimiter, interpolated);
  if (!scanned) {
    return undefined;
  }
  return {
    start: at,
    ...scanned,
    dialect: kind === 'q' ? 'ruby-single' : 'ruby-double',
    interpolated,
  };
}

/** Consumes the body of a %-literal this host does not read, such as `%w[...]`. */
function skipOtherPercentLiteral(text: string, at: number): number | undefined {
  const kind = text[at + 1];
  if (kind === undefined || !OTHER_PERCENT_KINDS.has(kind)) {
    return undefined;
  }
  const delimiter = text[at + 2];
  if (!isDelimiter(delimiter)) {
    return undefined;
  }
  const close = PAIRS[delimiter] ?? delimiter;
  const scanned = scanDelimited(text, at + 2, close, close !== delimiter, true);
  return scanned?.end;
}

/**
 * Scans a delimited string body. Paired delimiters nest; interpolation holes
 * are skipped whole so a delimiter inside `#{...}` cannot close the string.
 */
function scanDelimited(
  text: string,
  openIndex: number,
  closeChar: string,
  paired: boolean,
  interpolated: boolean,
): Delimited | undefined {
  const openChar = text[openIndex];
  const contentStart = openIndex + 1;
  let depth = 1;
  let p = contentStart;

  while (p < text.length) {
    const ch = text[p];
    if (ch === '\\') {
      p += 2;
      continue;
    }
    if (interpolated && ch === '#' && text[p + 1] === '{') {
      const holeEnd = findHoleEnd(text, p + 1, text.length);
      p = holeEnd ?? p + 2;
      continue;
    }
    if (paired && ch === openChar) {
      depth++;
      p++;
      continue;
    }
    if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return { contentStart, contentEnd: p, end: p + 1 };
      }
      p++;
      continue;
    }
    p++;
  }

  return undefined;
}

function tryReadHeredoc(text: string, at: number): HeredocOpener | undefined {
  if (text[at] !== '<' || text[at + 1] !== '<') {
    return undefined;
  }
  const before = at === 0 ? undefined : text[at - 1];
  if (before !== undefined && !isHeredocContext(before)) {
    return undefined;
  }

  let j = at + 2;
  let indented = false;
  if (text[j] === '-' || text[j] === '~') {
    indented = true;
    j++;
  }

  // A quoted identifier: `<<"SQL"`, `<<-'SQL'`, ``<<~`SQL` ``. The opener ends
  // past the closing quote, and a single-quoted identifier does not interpolate.
  const quote = text[j];
  let identifier: string;
  let singleQuoted = false;
  if (quote === '"' || quote === "'" || quote === '`') {
    const close = text.indexOf(quote, j + 1);
    if (close < 0) {
      return undefined;
    }
    identifier = text.slice(j + 1, close);
    if (identifier.length === 0) {
      return undefined;
    }
    singleQuoted = quote === "'";
    j = close + 1;
  } else {
    if (!isIdentifierStart(text[j])) {
      return undefined;
    }
    const idStart = j;
    while (j < text.length && isIdentifierChar(text[j])) {
      j++;
    }
    identifier = text.slice(idStart, j);
  }

  const call = callSiteAt(text, at);
  return {
    start: at,
    markerEnd: j,
    identifier,
    indented,
    singleQuoted,
    callee: call?.callee,
    argument: call?.argument,
  };
}

/**
 * Reads one body per queued opener, in order, and returns the offset after the
 * last terminator line.
 */
function readHeredocBodies(
  text: string,
  from: number,
  openers: readonly HeredocOpener[],
  literals: HostLiteral[],
): number {
  let pos = from;

  for (const opener of openers) {
    const bodyStart = pos;
    let contentEnd = text.length;
    let end = text.length;
    let next = text.length;
    let terminated = false;
    let p = pos;

    while (p <= text.length) {
      const newline = text.indexOf('\n', p);
      const lineEnd = newline === -1 ? text.length : newline;
      const line = text.slice(p, lineEnd).replace(/\r$/, '');
      if (isHeredocTerminator(line, opener)) {
        contentEnd = p;
        const idIndex = line.indexOf(opener.identifier);
        end = p + idIndex + opener.identifier.length;
        next = newline === -1 ? text.length : newline + 1;
        terminated = true;
        break;
      }
      if (newline === -1) {
        break;
      }
      p = newline + 1;
    }

    const content = text.slice(bodyStart, contentEnd);
    literals.push({
      start: opener.start,
      end,
      contentStart: bodyStart,
      contentEnd,
      content,
      dialect: opener.singleQuoted ? 'ruby-single' : 'ruby-double',
      holes: opener.singleQuoted ? [] : findInterpolations(text, bodyStart, contentEnd),
      multiLine: true,
      openerEnd: opener.markerEnd,
      heredoc: opener.identifier,
      callee: opener.callee,
      argument: opener.argument,
    });

    if (!terminated) {
      return text.length;
    }
    pos = next;
  }

  return pos;
}

function isHeredocTerminator(line: string, opener: HeredocOpener): boolean {
  const candidate = opener.indented ? line.replace(/^[ \t]*/, '') : line;
  return candidate.replace(/[ \t]+$/, '') === opener.identifier;
}

function toLiteral(text: string, parsed: RubyString): HostLiteral {
  const content = text.slice(parsed.contentStart, parsed.contentEnd);
  const call = callSiteAt(text, parsed.start);
  return {
    start: parsed.start,
    end: parsed.end,
    contentStart: parsed.contentStart,
    contentEnd: parsed.contentEnd,
    content,
    dialect: parsed.dialect,
    holes: parsed.interpolated ? findInterpolations(text, parsed.contentStart, parsed.contentEnd) : [],
    multiLine: content.includes('\n'),
    callee: call?.callee,
    argument: call?.argument,
  };
}

/**
 * The callee rule when the literal is the first positional argument. Ruby
 * allows the parentheses to be omitted, so `find_by_sql "SELECT ..."` counts
 * as well as `find_by_sql("SELECT ...")`.
 */
function callSiteAt(text: string, literalStart: number): CallSiteRule | undefined {
  let i = literalStart - 1;
  while (i >= 0 && isWhitespace(text[i])) {
    i--;
  }
  if (i < 0) {
    return undefined;
  }

  let calleeEnd = i + 1;
  if (text[i] === '(') {
    i--;
    while (i >= 0 && isWhitespace(text[i])) {
      i--;
    }
    calleeEnd = i + 1;
  } else if (!isIdentifierChar(text[i])) {
    // A comma means this is not the first argument; any other punctuation
    // means there is no call directly before the literal.
    return undefined;
  }

  while (i >= 0 && isIdentifierChar(text[i])) {
    i--;
  }
  const callee = text.slice(i + 1, calleeEnd);
  if (!callee) {
    return undefined;
  }
  return CALL_SITES.find((rule) => rule.callee === callee && rule.argument === 0);
}

/** `#{...}` interpolation holes, including their `#{` and `}`. */
function findInterpolations(
  text: string,
  from: number,
  to: number,
): { start: number; end: number }[] {
  const holes: { start: number; end: number }[] = [];
  let p = from;
  while (p < to) {
    if (text[p] === '\\') {
      p += 2;
      continue;
    }
    if (text[p] === '#' && text[p + 1] === '{') {
      const end = findHoleEnd(text, p + 1, to);
      if (end !== undefined) {
        holes.push({ start: p, end });
        p = end;
        continue;
      }
    }
    p++;
  }
  return holes;
}

/** Finds the `}` that closes an interpolation opened at `open`. */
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
      p = skipNestedQuoted(text, p, limit);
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

function skipNestedQuoted(text: string, at: number, limit: number): number {
  const quote = text[at];
  let p = at + 1;
  while (p < limit) {
    const ch = text[p];
    if (ch === '\\') {
      p += 2;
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

function isDelimiter(ch: string | undefined): ch is string {
  return ch !== undefined && !/[A-Za-z0-9]/.test(ch) && !/\s/.test(ch);
}

function isIdentifierStart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z_]/.test(ch);
}

function isIdentifierChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

/** Characters that may directly precede a heredoc opener. */
function isHeredocContext(ch: string): boolean {
  return isWhitespace(ch) || ch === '(' || ch === '[' || ch === '{' || ch === ',' || ch === '=' || ch === ';';
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

export const rubyHost: HostAdapter = {
  id: 'ruby',
  languageIds: ['ruby'],
  grammarId: 'ruby',
  commentStyles: ['hash'],
  annotations: [],
  templateTags: [],
  callSites: CALL_SITES,
  findLiterals: findRubyLiterals,
  shipped: true,
};
