import { ValueDialect } from '../value';
import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * The Rust query call sites whose first argument is a SQL string literal.
 *
 * `query` covers both `sqlx::query(...)` and the `query!(...)` macro, and
 * `query_as`/`query_scalar` likewise; the macro's argument must be a literal,
 * which is exactly what a `HostLiteral` is. `execute` and `prepare` are the
 * rusqlite methods, gated by the SQL content gate.
 */
const RUST_QUERY_SITES: readonly CallSiteRule[] = [
  { callee: 'query', argument: 0, target: 'sql' },
  { callee: 'query_as', argument: 0, target: 'sql' },
  { callee: 'query_scalar', argument: 0, target: 'sql' },
  { callee: 'execute', argument: 0, target: 'sql' },
  { callee: 'prepare', argument: 0, target: 'sql' },
];

/** One open argument list, with the callee name that opened it. */
interface CallFrame {
  readonly callee: string | undefined;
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
}

/**
 * Finds every Rust string literal in `text`, with the query call site it fills
 * when one is visible.
 *
 * Rust has three forms: an interpreted `"…"` literal, a raw `r"…"` literal, and
 * a raw `r#"…"#` literal, whose closing hashes may repeat any number of times.
 * Char literals (`'a'`) and lifetimes (`'a`) are not strings and are skipped,
 * as are strings inside comments.
 *
 * The scan is lexical, like `src/csharp.ts`: `HostAdapter.findLiterals` is
 * synchronous, so the host cannot await a grammar load. A literal that is not a
 * direct call argument carries no `callee`, so no call-site rule can apply.
 */
export function findRustLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  const frames: CallFrame[] = [];
  let lastIdent: string | undefined;
  let expectArgument = false;
  let angleDepth = 0;
  let calleeBeforeAngle: string | undefined;
  let previous = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (isRustSpace(ch)) {
      i++;
      continue;
    }

    if (ch === '/' && text[i + 1] === '/') {
      i = endOfLine(text, i);
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      i = endOfBlockComment(text, i);
      continue;
    }

    if (ch === '"') {
      const scanned = readInterpreted(text, i);
      pushLiteral(literals, frames, expectArgument, scanned);
      i = scanned.end;
      lastIdent = undefined;
      expectArgument = false;
      previous = 'a';
      continue;
    }

    if (ch === 'r' && !isIdentPart(text[i - 1])) {
      const scanned = readRaw(text, i);
      if (scanned) {
        pushLiteral(literals, frames, expectArgument, scanned);
        i = scanned.end;
        lastIdent = undefined;
        expectArgument = false;
        previous = 'a';
        continue;
      }
    }

    if (ch === "'") {
      i = skipCharOrLifetime(text, i);
      lastIdent = undefined;
      expectArgument = false;
      previous = 'a';
      continue;
    }

    if (isIdentStart(ch)) {
      lastIdent = readIdentifier(text, i);
      i += lastIdent.length;
      expectArgument = false;
      previous = 'a';
      continue;
    }

    if (ch === ':' && text[i + 1] === ':') {
      // A `::` qualifier keeps the callee candidate: `sqlx::query(`.
      expectArgument = false;
      previous = ':';
      i += 2;
      continue;
    }

    if (ch === '(') {
      frames.push({ callee: lastIdent, argument: 0 });
      lastIdent = undefined;
      expectArgument = true;
      previous = '(';
      i++;
      continue;
    }

    if (ch === ')') {
      frames.pop();
      expectArgument = false;
      previous = ')';
      i++;
      continue;
    }

    if (ch === ',') {
      const frame = frames[frames.length - 1];
      if (frame) {
        frame.argument++;
      }
      expectArgument = true;
      previous = ',';
      i++;
      continue;
    }

    if (ch === '<' && previous === ':') {
      // A generic that follows a `::`, as in `sqlx::query::<i64>(`.
      if (angleDepth === 0) {
        calleeBeforeAngle = lastIdent;
      }
      angleDepth++;
      lastIdent = undefined;
      expectArgument = false;
      previous = '<';
      i++;
      continue;
    }

    if (ch === '>') {
      if (angleDepth > 0) {
        angleDepth--;
        if (angleDepth === 0) {
          lastIdent = calleeBeforeAngle;
        }
      } else {
        lastIdent = undefined;
      }
      expectArgument = false;
      previous = '>';
      i++;
      continue;
    }

    if (ch === '!' || ch === '.') {
      // A macro `!` keeps the callee candidate: `query!(`.
      expectArgument = false;
      previous = ch;
      i++;
      continue;
    }

    lastIdent = undefined;
    expectArgument = false;
    previous = ch;
    i++;
  }

  return literals;
}

/** Records a scanned literal, with the call site it fills when there is one. */
function pushLiteral(
  out: HostLiteral[],
  frames: readonly CallFrame[],
  expectArgument: boolean,
  scanned: ScannedLiteral,
): void {
  const frame = frames[frames.length - 1];
  const site =
    frame && frame.callee !== undefined && expectArgument
      ? { callee: frame.callee, argument: frame.argument }
      : undefined;
  out.push({
    start: scanned.start,
    end: scanned.end,
    contentStart: scanned.contentStart,
    contentEnd: scanned.contentEnd,
    content: scanned.content,
    dialect: scanned.dialect,
    holes: [],
    multiLine: scanned.multiLine,
    callee: site?.callee,
    argument: site?.argument,
  });
}

/** Reads a `"…"` literal, decoding nothing here: the dialect does that later. */
function readInterpreted(text: string, start: number): ScannedLiteral {
  let j = start + 1;
  let closed = false;
  while (j < text.length) {
    const ch = text[j];
    if (ch === '\\') {
      j += 2;
      continue;
    }
    if (ch === '"') {
      closed = true;
      break;
    }
    j++;
  }
  const contentStart = start + 1;
  const content = text.slice(contentStart, j);
  return {
    start,
    end: closed ? j + 1 : j,
    contentStart,
    contentEnd: j,
    content,
    dialect: 'rust',
    multiLine: content.includes('\n'),
  };
}

/**
 * Reads a raw literal `r"…"`, `r#"…"#` or `r##"…"##`, with any number of
 * hashes. Returns undefined when the `r` begins an identifier (`r#foo`).
 */
function readRaw(text: string, start: number): ScannedLiteral | undefined {
  let j = start + 1;
  let hashes = 0;
  while (j < text.length && text[j] === '#') {
    hashes++;
    j++;
  }
  if (j >= text.length || text[j] !== '"') {
    return undefined;
  }

  const contentStart = j + 1;
  let k = contentStart;
  let contentEnd = text.length;
  let end = text.length;
  while (k < text.length) {
    if (text[k] === '"') {
      let m = k + 1;
      while (m < text.length && text[m] === '#') {
        m++;
      }
      if (m - (k + 1) >= hashes) {
        contentEnd = k;
        end = k + 1 + hashes;
        break;
      }
    }
    k++;
  }

  const content = text.slice(contentStart, contentEnd);
  return {
    start,
    end,
    contentStart,
    contentEnd,
    content,
    dialect: 'none',
    multiLine: content.includes('\n'),
  };
}

/** Skips a char literal `'a'` or a lifetime `'a`; neither is a string. */
function skipCharOrLifetime(text: string, start: number): number {
  const next = text[start + 1];
  if (next === undefined) {
    return start + 1;
  }
  if (next === '\\') {
    let j = start + 3;
    while (j < text.length) {
      if (text[j] === '\\') {
        j += 2;
        continue;
      }
      if (text[j] === "'") {
        return j + 1;
      }
      j++;
    }
    return text.length;
  }
  if (isIdentStart(next)) {
    let j = start + 1;
    while (j < text.length && isIdentPart(text[j])) {
      j++;
    }
    return text[j] === "'" ? j + 1 : j;
  }
  return start + 1;
}

function endOfLine(text: string, start: number): number {
  const index = text.indexOf('\n', start);
  return index === -1 ? text.length : index + 1;
}

/** Rust block comments nest, so `/*` inside one does not close it. */
function endOfBlockComment(text: string, start: number): number {
  let depth = 1;
  let i = start + 2;
  while (i < text.length) {
    if (text[i] === '/' && text[i + 1] === '*') {
      depth++;
      i += 2;
      continue;
    }
    if (text[i] === '*' && text[i + 1] === '/') {
      depth--;
      i += 2;
      if (depth === 0) {
        return i;
      }
      continue;
    }
    i++;
  }
  return text.length;
}

function readIdentifier(text: string, start: number): string {
  let j = start;
  while (j < text.length && isIdentPart(text[j])) {
    j++;
  }
  return text.slice(start, j);
}

function isRustSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

function isIdentStart(ch: string | undefined): boolean {
  return ch !== undefined && isIdentPart(ch) && !(ch >= '0' && ch <= '9');
}

function isIdentPart(ch: string | undefined): boolean {
  return (
    ch !== undefined &&
    ((ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch === '_' ||
      ch.charCodeAt(0) > 127)
  );
}

export const rustHost: HostAdapter = {
  id: 'rust',
  languageIds: ['rust'],
  grammarId: 'rust',
  commentStyles: ['slash-slash', 'slash-star'],
  annotations: [],
  templateTags: [],
  callSites: RUST_QUERY_SITES,
  findLiterals: findRustLiterals,
  shipped: true,
};
