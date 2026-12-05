import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * Call-site rules for Kotlin. JVM code calls the same JDBC and jOOQ methods as
 * Java, and Exposed's `exec` takes its statement as the first argument.
 *
 * `createQuery` is deliberately absent: it takes JPQL/HQL, not SQL. Every rule
 * is gated by the SQL content gate, so a value that is not a statement, or one
 * with an interpolation, is left alone.
 */
const callSites: readonly CallSiteRule[] = [
  { callee: 'prepareStatement', argument: 0, target: 'sql' },
  { callee: 'executeQuery', argument: 0, target: 'sql' },
  { callee: 'executeUpdate', argument: 0, target: 'sql' },
  { callee: 'execute', argument: 0, target: 'sql' },
  { callee: 'createNativeQuery', argument: 0, target: 'sql' },
  { callee: 'query', argument: 0, target: 'sql' },
  { callee: 'fetch', argument: 0, target: 'sql' },
  { callee: 'exec', argument: 0, target: 'sql' },
];

/**
 * One open bracket while scanning. A call frame is a `(` that follows a
 * function name; `argument` counts the commas seen at its own level.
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
 * Finds every Kotlin string literal, including raw `"""` strings.
 *
 * Templates are reported as holes (`$name` and `${expression}`), and an escaped
 * `\$` in a plain string is not a hole. The content keeps its escapes: the
 * value model decodes them for the literal's dialect.
 */
export function findKotlinLiterals(text: string): HostLiteral[] {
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
      i = skipBlockComment(text, i);
      continue;
    }

    if (ch === '"') {
      const literal = text.startsWith('"""', i) ? readRawString(text, i) : readString(text, i);
      if (literal) {
        literals.push({ ...literal, ...callContext(frames, previous) });
        i = literal.end;
      } else {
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

/** Reads a `"..."` literal, with `$` templates as holes. */
function readString(text: string, start: number): HostLiteral | undefined {
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$' && text[i + 1] === '{') {
      // A template expression may contain quotes of its own; they do not end
      // the string literal.
      const close = matchingBrace(text, i + 1, text.length);
      if (close >= 0) {
        i = close + 1;
        continue;
      }
    }
    if (ch === '"') {
      return {
        start,
        end: i + 1,
        contentStart: start + 1,
        contentEnd: i,
        content: text.slice(start + 1, i),
        dialect: 'kotlin',
        holes: findHoles(text, start + 1, i, false),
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
 * Reads a raw `"""` string. Raw strings have no escape sequences, but they do
 * keep their `$` templates, so the dialect is `none` and holes are still found.
 */
function readRawString(text: string, start: number): HostLiteral {
  let close = -1;
  let i = start + 3;
  while (i < text.length) {
    if (text[i] === '$' && text[i + 1] === '{') {
      const expressionEnd = matchingBrace(text, i + 1, text.length);
      if (expressionEnd >= 0) {
        i = expressionEnd + 1;
        continue;
      }
    }
    if (text.startsWith('"""', i)) {
      close = i;
      break;
    }
    i++;
  }

  const contentEnd = close < 0 ? text.length : close;
  return {
    start,
    end: close < 0 ? text.length : close + 3,
    contentStart: start + 3,
    contentEnd,
    content: text.slice(start + 3, contentEnd),
    dialect: 'none',
    holes: findHoles(text, start + 3, contentEnd, true),
    multiLine: true,
  };
}

/**
 * The `$name` and `${expression}` templates between `start` and `end`, as
 * absolute source ranges. In a plain string a backslash escapes the next
 * character, so `\$` is not a template; in a raw string a backslash is literal
 * and the `$` still starts a template.
 */
function findHoles(
  text: string,
  start: number,
  end: number,
  raw: boolean,
): { start: number; end: number }[] {
  const holes: { start: number; end: number }[] = [];
  let i = start;
  while (i < end) {
    const ch = text[i];
    if (!raw && ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$' && i + 1 < end) {
      const next = text[i + 1];
      if (next === '{') {
        const close = matchingBrace(text, i + 1, end);
        if (close >= 0) {
          holes.push({ start: i, end: close + 1 });
          i = close + 1;
          continue;
        }
      } else if (isIdentifierStart(next)) {
        let close = i + 1;
        while (close < end && isIdentifierPart(text[close])) {
          close++;
        }
        holes.push({ start: i, end: close });
        i = close;
        continue;
      }
    }
    i++;
  }
  return holes;
}

/** The index of the `}` matching the `{` at `open`, skipping quoted text. */
function matchingBrace(text: string, open: number, limit: number): number {
  let depth = 0;
  let i = open;
  while (i < limit) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      i = skipQuoted(text, i, limit) + 1;
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
    i++;
  }
  return -1;
}

/** Skips a quoted segment inside a template expression. */
function skipQuoted(text: string, start: number, limit: number): number {
  if (text.startsWith('"""', start)) {
    const close = text.indexOf('"""', start + 3);
    return close < 0 || close >= limit ? limit - 1 : close + 2;
  }
  let i = start + 1;
  while (i < limit) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === text[start]) {
      return i;
    }
    i++;
  }
  return limit - 1;
}

/** Skips a nested block comment and returns the offset after it. */
function skipBlockComment(text: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      depth++;
      i += 2;
      continue;
    }
    if (text.startsWith('*/', i)) {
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

/** The function name before an opening parenthesis, or undefined for `(` and generics. */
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
  return ch !== undefined && /[A-Za-z_]/.test(ch);
}

function isIdentifierPart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

export const kotlinHost: HostAdapter = {
  id: 'kotlin',
  languageIds: ['kotlin'],
  grammarId: 'kotlin',
  commentStyles: ['slash-slash', 'slash-star'],
  annotations: ['Language'],
  templateTags: [],
  callSites,
  findLiterals: findKotlinLiterals,
  shipped: true,
};
