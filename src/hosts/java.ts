import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * Call-site rules for Java: the first argument of these methods is SQL.
 *
 * `createQuery` is deliberately absent: it takes JPQL/HQL, not SQL. jOOQ's
 * `query` and `fetch` are receiver-agnostic here, and the SQL content gate is
 * what keeps a non-statement (or an interpolated value) from being styled.
 */
const callSites: readonly CallSiteRule[] = [
  { callee: 'prepareStatement', argument: 0, target: 'sql' },
  { callee: 'executeQuery', argument: 0, target: 'sql' },
  { callee: 'executeUpdate', argument: 0, target: 'sql' },
  { callee: 'execute', argument: 0, target: 'sql' },
  { callee: 'createNativeQuery', argument: 0, target: 'sql' },
  { callee: 'query', argument: 0, target: 'sql' },
  { callee: 'fetch', argument: 0, target: 'sql' },
];

/**
 * One open bracket while scanning. A call frame is a `(` that follows a
 * method name; `argument` counts the commas seen at its own level, so a literal
 * directly after `(` or `,` knows its argument index.
 */
interface Frame {
  readonly call: boolean;
  readonly callee?: string;
  argument: number;
}

interface CallContext {
  readonly callee?: string;
  readonly argument?: number;
}

/**
 * Finds every Java string literal and text block.
 *
 * The scanner walks the source once, skipping comments and character literals,
 * and tracks brackets so a literal that is a direct call argument carries the
 * callee name and its argument index. Escapes are left as written: the value
 * model decodes them for the dialect.
 */
export function findJavaLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  const frames: Frame[] = [];
  /** The last significant character, for direct-argument detection. */
  let previous: string | undefined;

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (ch === '/' && text[i + 1] === '/') {
      i = lineEnd(text, i + 2);
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? text.length : close + 2;
      continue;
    }

    if (ch === '"') {
      const literal = isTextBlockStart(text, i) ? readTextBlock(text, i) : readString(text, i);
      if (literal) {
        literals.push({ ...literal, ...callContext(frames, previous) });
        i = literal.end;
      } else {
        // An unterminated literal: resume scanning after the opening quote.
        i++;
      }
      previous = 'literal';
      continue;
    }

    if (ch === "'") {
      i = skipCharacterLiteral(text, i);
      previous = 'literal';
      continue;
    }

    if (ch === '(') {
      const callee = calleeBefore(text, i);
      frames.push({ call: callee !== undefined, callee, argument: 0 });
      previous = ch;
      i++;
      continue;
    }

    if (ch === '{' || ch === '[') {
      frames.push({ call: false, argument: 0 });
      previous = ch;
      i++;
      continue;
    }

    if (ch === ')' || ch === '}' || ch === ']') {
      frames.pop();
      previous = ch;
      i++;
      continue;
    }

    if (ch === ',') {
      const frame = frames[frames.length - 1];
      if (frame?.call) {
        frame.argument++;
      }
      previous = ch;
      i++;
      continue;
    }

    if (isWhitespace(ch)) {
      i++;
      continue;
    }

    previous = ch;
    i++;
  }

  return literals;
}

/** The callee and argument index for a literal that is a direct call argument. */
function callContext(frames: readonly Frame[], previous: string | undefined): CallContext {
  if (previous !== '(' && previous !== ',') {
    return {};
  }
  const frame = frames[frames.length - 1];
  if (!frame?.call || !frame.callee) {
    return {};
  }
  return { callee: frame.callee, argument: previous === '(' ? 0 : frame.argument };
}

/** True for a `"""` that opens a text block: white space, then a line break. */
function isTextBlockStart(text: string, start: number): boolean {
  if (!text.startsWith('"""', start)) {
    return false;
  }
  let i = start + 3;
  while (text[i] === ' ' || text[i] === '\t' || text[i] === '\f') {
    i++;
  }
  return text[i] === '\n' || text[i] === '\r';
}

/**
 * Reads a `"..."` literal. An escape sequence consumes the character after the
 * backslash, so `\"` does not close the literal. A raw line break ends a
 * malformed literal instead of swallowing the rest of the file.
 */
function readString(text: string, start: number): HostLiteral | undefined {
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      return {
        start,
        end: i + 1,
        contentStart: start + 1,
        contentEnd: i,
        content: text.slice(start + 1, i),
        dialect: 'c',
        holes: [],
        multiLine: false,
      };
    }
    if (ch === '\n' || ch === '\r') {
      return undefined;
    }
    i++;
  }
  return undefined;
}

/**
 * Reads a `"""` text block.
 *
 * The value excludes the opening delimiter's line break and the closing
 * delimiter's own line, so neither the first blank line nor the closing
 * indentation is part of the text a processor sees. The remaining indentation
 * is kept: `HostLiteral` maps content by a single `contentStart`, so removing
 * it would shift every span on a later line away from its source characters.
 */
function readTextBlock(text: string, start: number): HostLiteral {
  let close = -1;
  for (let i = start + 3; i < text.length; i++) {
    if (text.startsWith('"""', i) && !isEscaped(text, i)) {
      close = i;
      break;
    }
  }

  let openingEnd = start + 3;
  while (text[openingEnd] === ' ' || text[openingEnd] === '\t' || text[openingEnd] === '\f') {
    openingEnd++;
  }
  const contentStart = afterLineBreak(text, openingEnd);
  const contentEnd = close < 0 ? text.length : beforeClosingLine(text, close);

  return {
    start,
    end: close < 0 ? text.length : close + 3,
    contentStart,
    contentEnd,
    content: text.slice(contentStart, contentEnd),
    dialect: 'java-text-block',
    holes: [],
    multiLine: true,
    openerEnd: start + 3,
  };
}

/** The offset just past the line break at `index`, or `index` when there is none. */
function afterLineBreak(text: string, index: number): number {
  if (text[index] === '\r' && text[index + 1] === '\n') {
    return index + 2;
  }
  if (text[index] === '\r' || text[index] === '\n') {
    return index + 1;
  }
  return index;
}

/** The offset of the closing delimiter's line start, when only white space precedes it. */
function beforeClosingLine(text: string, close: number): number {
  const lineStart = text.lastIndexOf('\n', close - 1) + 1;
  if (lineStart > 0 && /^[ \t]*$/.test(text.slice(lineStart, close))) {
    return lineStart;
  }
  return close;
}

/** True when the character at `index` is escaped by an odd number of backslashes. */
function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    count++;
  }
  return count % 2 === 1;
}

/** Skips a `'...'` character literal and returns the offset after it. */
function skipCharacterLiteral(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === "'") {
      return i + 1;
    }
    if (ch === '\n' || ch === '\r') {
      return i;
    }
    i++;
  }
  return text.length;
}

/** The method name before an opening parenthesis, or undefined for `(`, `if`, generics. */
function calleeBefore(text: string, paren: number): string | undefined {
  let end = paren - 1;
  while (end >= 0 && isWhitespace(text[end])) {
    end--;
  }
  let start = end;
  while (start >= 0 && isIdentifierPart(text[start])) {
    start--;
  }
  const name = text.slice(start + 1, end + 1);
  return name.length > 0 && isIdentifierStart(name[0]) ? name : undefined;
}

function lineEnd(text: string, from: number): number {
  const newline = text.indexOf('\n', from);
  return newline < 0 ? text.length : newline;
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

function isIdentifierStart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z_$]/.test(ch);
}

function isIdentifierPart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_$]/.test(ch);
}

export const javaHost: HostAdapter = {
  id: 'java',
  languageIds: ['java'],
  grammarId: 'java',
  commentStyles: ['slash-slash', 'slash-star'],
  annotations: ['Language'],
  templateTags: [],
  callSites,
  findLiterals: findJavaLiterals,
  shipped: true,
};
