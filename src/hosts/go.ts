import { ValueDialect } from '../value';
import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * The `database/sql` methods whose query argument is a string literal.
 *
 * The `*Context` variants take the context first, so the query is argument 1.
 * The rules are receiver-agnostic: `db.QueryRow` and a bare `QueryRow` both
 * match, and the SQL content gate decides whether the literal is a query.
 */
const GO_QUERY_SITES: readonly CallSiteRule[] = [
  { callee: 'Query', argument: 0, target: 'sql' },
  { callee: 'QueryRow', argument: 0, target: 'sql' },
  { callee: 'Exec', argument: 0, target: 'sql' },
  { callee: 'Prepare', argument: 0, target: 'sql' },
  { callee: 'QueryContext', argument: 1, target: 'sql' },
  { callee: 'QueryRowContext', argument: 1, target: 'sql' },
  { callee: 'ExecContext', argument: 1, target: 'sql' },
  { callee: 'PrepareContext', argument: 1, target: 'sql' },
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
 * Finds every Go string literal in `text`, with the `database/sql` call site it
 * fills when one is visible.
 *
 * Go has two string forms: an interpreted `"…"` literal, whose escapes the
 * `go-interpreted` dialect decodes, and a raw `` `…` `` literal, which has no
 * escapes and may span lines. Rune literals (`'…'`) are not strings and are
 * skipped, as are strings inside comments.
 *
 * The scan is lexical, like `src/csharp.ts`: `HostAdapter.findLiterals` is
 * synchronous, so the host cannot await a grammar load. A literal that is not a
 * direct call argument carries no `callee`, so no call-site rule can apply.
 */
export function findGoLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  const frames: CallFrame[] = [];
  let lastIdent: string | undefined;
  let expectArgument = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (isGoSpace(ch)) {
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
      continue;
    }

    if (ch === '`') {
      const scanned = readRaw(text, i);
      pushLiteral(literals, frames, expectArgument, scanned);
      i = scanned.end;
      lastIdent = undefined;
      expectArgument = false;
      continue;
    }

    if (ch === "'") {
      i = skipRune(text, i);
      lastIdent = undefined;
      expectArgument = false;
      continue;
    }

    if (isIdentStart(ch)) {
      lastIdent = readIdentifier(text, i);
      i += lastIdent.length;
      expectArgument = false;
      continue;
    }

    if (ch === '(') {
      frames.push({ callee: lastIdent, argument: 0 });
      lastIdent = undefined;
      expectArgument = true;
      i++;
      continue;
    }

    if (ch === ')') {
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

    if (ch === '.') {
      // A selector keeps the callee candidate: `db.QueryRow(`.
      expectArgument = false;
      i++;
      continue;
    }

    lastIdent = undefined;
    expectArgument = false;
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
    if (ch === '\n') {
      break;
    }
    j++;
  }
  const contentStart = start + 1;
  const contentEnd = j;
  const content = text.slice(contentStart, contentEnd);
  return {
    start,
    end: closed ? j + 1 : j,
    contentStart,
    contentEnd,
    content,
    dialect: 'go-interpreted',
    multiLine: content.includes('\n'),
  };
}

/** Reads a `` `…` `` raw literal: no escapes, no backtick inside. */
function readRaw(text: string, start: number): ScannedLiteral {
  let j = start + 1;
  while (j < text.length && text[j] !== '`') {
    j++;
  }
  const closed = j < text.length;
  const contentStart = start + 1;
  const content = text.slice(contentStart, j);
  return {
    start,
    end: closed ? j + 1 : j,
    contentStart,
    contentEnd: j,
    content,
    dialect: 'none',
    multiLine: content.includes('\n'),
  };
}

/** Skips a rune literal `'…'`, which is not a string. */
function skipRune(text: string, start: number): number {
  let j = start + 1;
  if (text[j] === '\\') {
    j += 2;
  }
  while (j < text.length && text[j] !== "'" && text[j] !== '\n') {
    j++;
  }
  return j < text.length && text[j] === "'" ? j + 1 : j;
}

function endOfLine(text: string, start: number): number {
  const index = text.indexOf('\n', start);
  return index === -1 ? text.length : index + 1;
}

function endOfBlockComment(text: string, start: number): number {
  const close = text.indexOf('*/', start + 2);
  return close === -1 ? text.length : close + 2;
}

function readIdentifier(text: string, start: number): string {
  let j = start;
  while (j < text.length && isIdentPart(text[j])) {
    j++;
  }
  return text.slice(start, j);
}

function isGoSpace(ch: string): boolean {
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

export const goHost: HostAdapter = {
  id: 'go',
  languageIds: ['go'],
  grammarId: 'go',
  commentStyles: ['slash-slash'],
  annotations: [],
  templateTags: [],
  callSites: GO_QUERY_SITES,
  findLiterals: findGoLiterals,
  shipped: true,
};
