import { ValueDialect } from '../value';
import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * Assumed denotations for Elixir database APIs. Every rule is still gated by
 * the SQL content gate, so a literal that is not a query stays plain.
 *
 * The `Ecto.Adapters.SQL` entry points take the repo first, so the SQL is
 * argument 1. `Repo.query` takes the SQL first (argument 0) and is gated by a
 * receiver name whose last segment ends in `Repo`.
 */
const CALL_SITES: readonly CallSiteRule[] = [
  { callee: 'Ecto.Adapters.SQL.query', argument: 1, target: 'sql' },
  { callee: 'Ecto.Adapters.SQL.query!', argument: 1, target: 'sql' },
  { callee: 'Ecto.Adapters.SQL.stream', argument: 1, target: 'sql' },
  { callee: 'Ecto.Adapters.SQL.query_many', argument: 1, target: 'sql' },
  { callee: 'Repo.query', argument: 0, target: 'sql' },
];

/** Sigil delimiters and the character that closes them. */
const SIGIL_CLOSERS: Readonly<Record<string, string>> = {
  '/': '/',
  '"': '"',
  "'": "'",
  '|': '|',
  '(': ')',
  '[': ']',
  '{': '}',
  '<': '>',
};

/** One open argument list, with the callee name that opened it. */
interface Frame {
  readonly callee?: string;
  argument: number;
}

/** A literal the scanner read, before its call site is attached. */
interface ScannedLiteral {
  readonly start: number;
  readonly end: number;
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly content: string;
  readonly dialect: ValueDialect;
  readonly multiLine: boolean;
  readonly holes: readonly { start: number; end: number }[];
  readonly heredoc?: string;
  /** The sigil name, for a sigil; a sigil is a tag, like a JavaScript tagged template. */
  readonly tag?: string;
}

/**
 * Finds every Elixir string literal, heredoc and sigil in a document, with the
 * call site it fills when one is visible.
 *
 * The literal forms this host reads:
 *   - `"..."`, whose escapes the `elixir` dialect decodes and whose `#{...}`
 *     holes are interpolation;
 *   - `"""..."""` heredocs. Elixir strips the newline right after the opening
 *     delimiter and the closing delimiter's indentation; the value model has no
 *     per-line dedent, so this host keeps the raw body between the delimiters,
 *     exactly as the Java text-block note describes, and every span stays on the
 *     source characters it came from;
 *   - sigils `~s` / `~S` / `~SQL` / `~sql`, with the usual sigil delimiters. A
 *     lowercase name interpolates and decodes escapes; an uppercase name does
 *     neither. A sigil denotes SQL only when its name is `SQL`
 *     (case-insensitive).
 *
 * The scan is lexical, like `src/hosts/go.ts`: `HostAdapter.findLiterals` is
 * synchronous, so the host cannot await a grammar load. A literal that is not a
 * direct call argument carries no `callee`, so no call-site rule can apply.
 */
export function findElixirLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  const frames: Frame[] = [];
  let expectArgument = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (isWhitespace(ch)) {
      i++;
      continue;
    }

    if (ch === '#') {
      i = endOfLine(text, i);
      continue;
    }

    if (ch === '"') {
      const scanned = readQuoted(text, i);
      if (scanned) {
        pushLiteral(literals, frames, expectArgument, scanned);
        i = scanned.end;
      } else {
        i++;
      }
      expectArgument = false;
      continue;
    }

    if (ch === '~') {
      const scanned = tryReadSigil(text, i);
      if (scanned) {
        pushLiteral(literals, frames, expectArgument, scanned);
        i = scanned.end;
      } else {
        i++;
      }
      expectArgument = false;
      continue;
    }

    if (isIdentifierStart(ch)) {
      i += readIdentifier(text, i).length;
      expectArgument = false;
      continue;
    }

    if (ch === '(') {
      frames.push({ callee: calleeBefore(text, i), argument: 0 });
      expectArgument = true;
      i++;
      continue;
    }

    if (ch === '[' || ch === '{') {
      frames.push({ callee: undefined, argument: 0 });
      expectArgument = false;
      i++;
      continue;
    }

    if (ch === ')' || ch === ']' || ch === '}') {
      frames.pop();
      expectArgument = false;
      i++;
      continue;
    }

    if (ch === ',') {
      const frame = frames[frames.length - 1];
      if (frame) {
        frame.argument++;
      }
      expectArgument = true;
      i++;
      continue;
    }

    expectArgument = false;
    i++;
  }

  return literals;
}

/** Records a scanned literal, with the call site it fills when there is one. */
function pushLiteral(
  out: HostLiteral[],
  frames: readonly Frame[],
  expectArgument: boolean,
  scanned: ScannedLiteral,
): void {
  const frame = frames[frames.length - 1];
  const site =
    frame && frame.callee !== undefined && expectArgument
      ? { callee: canonicalCallee(frame.callee), argument: frame.argument }
      : undefined;
  out.push({
    start: scanned.start,
    end: scanned.end,
    contentStart: scanned.contentStart,
    contentEnd: scanned.contentEnd,
    content: scanned.content,
    dialect: scanned.dialect,
    holes: scanned.holes,
    multiLine: scanned.multiLine,
    heredoc: scanned.heredoc,
    tag: scanned.tag,
    callee: site?.callee,
    argument: site?.argument,
  });
}

/**
 * The callee name a call-site rule matches. `Repo.query` is canonicalised, so
 * any receiver whose last segment ends in `Repo` (`Repo`, `MyApp.Repo`) matches
 * the rule named `Repo.query`; every other callee keeps the name as written.
 */
function canonicalCallee(callee: string): string {
  const dot = callee.lastIndexOf('.');
  if (dot < 0) {
    return callee;
  }
  const receiver = callee.slice(0, dot);
  const method = callee.slice(dot + 1);
  if (method === 'query' && receiver.endsWith('Repo')) {
    return 'Repo.query';
  }
  return callee;
}

/**
 * Reads a `"..."` literal or a `"""..."""` heredoc. Escapes are left as
 * written; the value model decodes them for the dialect.
 */
function readQuoted(text: string, start: number): ScannedLiteral | undefined {
  if (text.startsWith('"""', start)) {
    return readHeredoc(text, start);
  }

  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      const contentStart = start + 1;
      const contentEnd = i;
      const content = text.slice(contentStart, contentEnd);
      return {
        start,
        end: i + 1,
        contentStart,
        contentEnd,
        content,
        dialect: 'elixir',
        multiLine: content.includes('\n'),
        holes: findInterpolations(text, contentStart, contentEnd),
      };
    }
    i++;
  }
  return undefined;
}

/**
 * Reads a `"""..."""` heredoc.
 *
 * The value is the raw body between the delimiters. Elixir strips the newline
 * right after the opening delimiter and the closing delimiter's indentation;
 * the value model has no per-line dedent, so neither is removed here. Keeping
 * the raw body is what lets every span map back to its source characters.
 */
function readHeredoc(text: string, start: number): ScannedLiteral {
  const contentStart = start + 3;
  const close = text.indexOf('"""', contentStart);
  const contentEnd = close < 0 ? text.length : close;
  const content = text.slice(contentStart, contentEnd);
  return {
    start,
    end: close < 0 ? text.length : close + 3,
    contentStart,
    contentEnd,
    content,
    dialect: 'elixir',
    multiLine: true,
    holes: findInterpolations(text, contentStart, contentEnd),
  };
}

/**
 * Reads a sigil. The name is the run of letters after `~`, so `~s`, `~S`,
 * `~SQL` and `~sql` are all read; a lowercase name interpolates and decodes
 * escapes, an uppercase name does neither. A sigil whose name is `SQL`
 * (case-insensitive) is carried in `heredoc`, the framework's "identifier names
 * a language" field, so it denotes the `sql` target.
 */
function tryReadSigil(text: string, at: number): ScannedLiteral | undefined {
  if (text[at] !== '~') {
    return undefined;
  }
  let j = at + 1;
  while (j < text.length && isAsciiLetter(text[j])) {
    j++;
  }
  if (j === at + 1) {
    return undefined;
  }
  const name = text.slice(at + 1, j);
  const open = text[j];
  if (open === undefined) {
    return undefined;
  }

  const interpolated = name === name.toLowerCase();

  // A heredoc sigil: `~s"""..."""` or `~s'''...'''`.
  if ((open === '"' || open === "'") && text[j + 1] === open && text[j + 2] === open) {
    const contentStart = j + 3;
    const close = text.indexOf(open.repeat(3), contentStart);
    const contentEnd = close < 0 ? text.length : close;
    const content = text.slice(contentStart, contentEnd);
    return {
      start: at,
      end: close < 0 ? text.length : close + 3,
      contentStart,
      contentEnd,
      content,
      dialect: interpolated ? 'elixir' : 'none',
      multiLine: true,
      holes: interpolated ? findInterpolations(text, contentStart, contentEnd) : [],
      tag: sqlSigilName(name),
    };
  }

  const close = SIGIL_CLOSERS[open];
  if (close === undefined) {
    return undefined;
  }
  const contentStart = j + 1;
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
    if (close !== open && ch === open) {
      depth++;
      p++;
      continue;
    }
    if (ch === close) {
      depth--;
      if (depth === 0) {
        const contentEnd = p;
        const content = text.slice(contentStart, contentEnd);
        return {
          start: at,
          end: p + 1,
          contentStart,
          contentEnd,
          content,
          dialect: interpolated ? 'elixir' : 'none',
          multiLine: content.includes('\n'),
          holes: interpolated ? findInterpolations(text, contentStart, contentEnd) : [],
          tag: sqlSigilName(name),
        };
      }
      p++;
      continue;
    }
    p++;
  }
  return undefined;
}

/** The sigil name when it denotes SQL, otherwise undefined. */
function sqlSigilName(name: string): string | undefined {
  return name.toLowerCase() === 'sql' ? name : undefined;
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
    const ch = text[p];
    if (ch === '\\') {
      p += 2;
      continue;
    }
    if (ch === '#' && text[p + 1] === '{') {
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

/** Skips a `"..."` or `'...'` inside an interpolation. */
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

/**
 * The callee before an opening parenthesis: the dotted path that names the
 * function, such as `Repo.query` or `Ecto.Adapters.SQL.query!`.
 */
function calleeBefore(text: string, paren: number): string | undefined {
  let end = paren - 1;
  while (end >= 0 && isWhitespace(text[end])) {
    end--;
  }
  let start = end;
  while (start >= 0 && isCalleeChar(text[start])) {
    start--;
  }
  const callee = text.slice(start + 1, end + 1);
  return callee.length > 0 ? callee : undefined;
}

function readIdentifier(text: string, start: number): string {
  let j = start;
  while (j < text.length && isIdentifierPart(text[j])) {
    j++;
  }
  return text.slice(start, j);
}

function endOfLine(text: string, at: number): number {
  const newline = text.indexOf('\n', at);
  return newline < 0 ? text.length : newline;
}

function isAsciiLetter(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z]/.test(ch);
}

function isIdentifierStart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z_]/.test(ch);
}

function isIdentifierPart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_?!]/.test(ch);
}

function isCalleeChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_.?!]/.test(ch);
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

export const elixirHost: HostAdapter = {
  id: 'elixir',
  languageIds: ['elixir'],
  grammarId: 'elixir',
  commentStyles: ['hash'],
  annotations: [],
  // Sigil names that denote SQL. The comparison is case-sensitive, so both
  // spellings are listed; the sigil name is then the target.
  templateTags: ['SQL', 'sql'],
  callSites: CALL_SITES,
  findLiterals: findElixirLiterals,
  shipped: true,
};
