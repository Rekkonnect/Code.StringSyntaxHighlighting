import { normalizeLanguageName } from '../languageAliases';
import { CallSiteRule, HostAdapter, HostLiteral } from './types';

/**
 * Tag names that denote an embedded target, and the target each one names.
 *
 * The six contract tags map to a target of the same name. Prisma's `$queryRaw`
 * is a parameterized tag rather than a call, so it denotes SQL: it is the one
 * tag whose name is not its target.
 */
export const TEMPLATE_TAG_TARGETS: Readonly<Record<string, string>> = {
  sql: 'sql',
  gql: 'gql',
  graphql: 'graphql',
  css: 'css',
  html: 'html',
  xml: 'xml',
  $queryRaw: 'sql',
};

/** The tag names the denotation resolver accepts, in contract order. */
export const TEMPLATE_TAG_NAMES: readonly string[] = ['sql', 'gql', 'graphql', 'css', 'html', 'xml'];

/** SQL call sites, argument 0. The SQL content gate decides whether one applies. */
export const javascriptCallSites: readonly CallSiteRule[] = [
  { callee: 'query', argument: 0, target: 'sql' },
  { callee: 'execute', argument: 0, target: 'sql' },
  { callee: '$queryRawUnsafe', argument: 0, target: 'sql' },
  { callee: '$executeRawUnsafe', argument: 0, target: 'sql' },
];

/** A host adapter that also knows which grammar a file's language id parses with. */
export interface JavaScriptHostAdapter extends HostAdapter {
  /** Grammar id for a VS Code language id. */
  readonly grammarForLanguageId: (languageId: string) => string;
}

/**
 * The parser choice for JavaScript: `.js` and `.jsx` both use the
 * `javascript` grammar. The literal finder is a lexer, so it does not depend on
 * the grammar; the mapping is kept here for callers that parse a file.
 */
export function javascriptGrammarForLanguageId(_languageId: string): string {
  return 'javascript';
}

/**
 * Finds every string and template literal in a JavaScript or TypeScript file.
 *
 * The `HostAdapter` contract is synchronous and does not name a language id, so
 * this is a lexer rather than a tree-sitter parse: it skips comments, regular
 * expressions and nested template holes, and records each literal's content,
 * escape dialect and interpolation holes. A literal that is the first argument
 * of a call carries the callee, and a template with a denotation tag carries the
 * tag's target.
 */
export function findJavaScriptLiterals(text: string): HostLiteral[] {
  const literals: HostLiteral[] = [];
  let index = 0;
  let regexAllowed = true;

  while (index < text.length) {
    const ch = text[index];

    if (ch === '/' && text[index + 1] === '/') {
      index = endOfLine(text, index);
      continue;
    }
    if (ch === '/' && text[index + 1] === '*') {
      index = endOfBlockComment(text, index);
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quoted = scanQuoted(text, index, ch);
      literals.push({
        start: index,
        end: quoted.end,
        contentStart: index + 1,
        contentEnd: quoted.contentEnd,
        content: text.slice(index + 1, quoted.contentEnd),
        dialect: 'js-template',
        holes: [],
        multiLine: text.slice(index, quoted.end).includes('\n'),
        ...callSiteAt(text, index),
      });
      index = quoted.end;
      regexAllowed = false;
      continue;
    }

    if (ch === '`') {
      const template = scanTemplate(text, index);
      const tag = templateTagAt(text, index);
      literals.push({
        start: index,
        end: template.end,
        contentStart: index + 1,
        contentEnd: template.contentEnd,
        content: text.slice(index + 1, template.contentEnd),
        dialect: tag?.raw ? 'none' : 'js-template',
        holes: template.holes,
        multiLine: text.slice(index, template.end).includes('\n'),
        ...(tag?.target === undefined ? {} : { tag: tag.target }),
        ...callSiteAt(text, index),
      });
      index = template.end;
      regexAllowed = false;
      continue;
    }

    if (ch === '/' && regexAllowed) {
      const end = scanRegex(text, index);
      if (end !== undefined) {
        index = end;
        regexAllowed = false;
        continue;
      }
    }

    if (isIdentifierStart(ch)) {
      const end = readWord(text, index);
      // A keyword such as `return` can be followed by a regular expression.
      regexAllowed = REGEX_AFTER_KEYWORD.has(text.slice(index, end));
      index = end;
      continue;
    }

    if (isDigit(ch)) {
      index = readNumber(text, index);
      regexAllowed = false;
      continue;
    }

    regexAllowed = ch !== ')' && ch !== ']' && ch !== '}';
    index++;
  }

  return literals;
}

export const javascriptHost: JavaScriptHostAdapter = {
  id: 'javascript',
  languageIds: ['javascript', 'javascriptreact'],
  grammarId: 'javascript',
  commentStyles: ['slash-slash', 'slash-star'],
  annotations: [],
  templateTags: TEMPLATE_TAG_NAMES,
  callSites: javascriptCallSites,
  findLiterals: findJavaScriptLiterals,
  shipped: true,
  grammarForLanguageId: javascriptGrammarForLanguageId,
};

/** Keywords after which a `/` starts a regular expression rather than a division. */
const REGEX_AFTER_KEYWORD = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await',
]);

interface QuotedScan {
  /** Source offset just past the closing quote, or the line end when unterminated. */
  readonly end: number;
  /** Source offset of the closing quote, or the line end when unterminated. */
  readonly contentEnd: number;
}

interface TemplateScan {
  readonly contentEnd: number;
  readonly end: number;
  readonly holes: readonly { start: number; end: number }[];
}

interface TemplateTag {
  /** The target id the tag denotes, when it is a denotation. */
  readonly target?: string;
  /** True for `String.raw`, whose escapes are not decoded. */
  readonly raw: boolean;
}

/** Scans a single- or double-quoted string. JS strings cannot cross a raw newline. */
function scanQuoted(text: string, start: number, quote: string): QuotedScan {
  let index = start + 1;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === quote) {
      return { end: index + 1, contentEnd: index };
    }
    if (ch === '\n' || ch === '\r') {
      return { end: index, contentEnd: index };
    }
    index++;
  }
  return { end: text.length, contentEnd: text.length };
}

/** Scans a template literal, recording each `${...}` hole as an absolute range. */
function scanTemplate(text: string, start: number): TemplateScan {
  const holes: { start: number; end: number }[] = [];
  let index = start + 1;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '`') {
      return { contentEnd: index, end: index + 1, holes };
    }
    if (ch === '$' && text[index + 1] === '{') {
      const close = scanHole(text, index + 2);
      holes.push({ start: index, end: close + 1 });
      index = close + 1;
      continue;
    }
    index++;
  }
  return { contentEnd: text.length, end: text.length, holes };
}

/** Returns the index of the `}` that closes a template hole, counting nested braces. */
function scanHole(text: string, from: number): number {
  let depth = 1;
  let index = from;
  let regexAllowed = true;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '/' && text[index + 1] === '/') {
      index = endOfLine(text, index);
      continue;
    }
    if (ch === '/' && text[index + 1] === '*') {
      index = endOfBlockComment(text, index);
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = scanQuoted(text, index, ch).end;
      regexAllowed = false;
      continue;
    }
    if (ch === '`') {
      index = scanTemplate(text, index).end;
      regexAllowed = false;
      continue;
    }
    if (ch === '/' && regexAllowed) {
      const end = scanRegex(text, index);
      if (end !== undefined) {
        index = end;
        regexAllowed = false;
        continue;
      }
    }
    if (ch === '{') {
      depth++;
      index++;
      regexAllowed = true;
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) {
        return index;
      }
      index++;
      regexAllowed = false;
      continue;
    }
    if (isIdentifierStart(ch)) {
      const end = readWord(text, index);
      regexAllowed = REGEX_AFTER_KEYWORD.has(text.slice(index, end));
      index = end;
      continue;
    }
    if (isDigit(ch)) {
      index = readNumber(text, index);
      regexAllowed = false;
      continue;
    }
    regexAllowed = ch !== ')' && ch !== ']';
    index++;
  }
  return text.length - 1;
}

/**
 * Reads the tag that applies to a template literal.
 *
 * An identifier immediately before the backtick is the explicit form; a bare
 * block comment whose body is a target id is the accepted variant (the tag list
 * is the explicit form, the comment is shorthand for it). `String.raw` marks the
 * value raw instead of denoting a target.
 */
function templateTagAt(text: string, backtick: number): TemplateTag | undefined {
  let index = skipSpaceBackward(text, backtick - 1);
  if (isIdentifierPart(text[index])) {
    const end = index + 1;
    while (index >= 0 && isIdentifierPart(text[index])) {
      index--;
    }
    const name = text.slice(index + 1, end);
    if (name === 'raw') {
      let dot = skipSpaceBackward(text, index);
      if (text[dot] === '.') {
        const stringEnd = skipSpaceBackward(text, dot - 1) + 1;
        let start = stringEnd - 1;
        while (start >= 0 && isIdentifierPart(text[start])) {
          start--;
        }
        if (text.slice(start + 1, stringEnd) === 'String') {
          return { raw: true };
        }
      }
    }
    // The raw name first, then its lowercased/aliased spelling, so `GQL` and
    // `HTML` denote the target their lowercase names do.
    const target =
      TEMPLATE_TAG_TARGETS[name] ?? TEMPLATE_TAG_TARGETS[normalizeLanguageName(name) ?? name];
    return target === undefined ? { raw: false } : { raw: false, target };
  }

  const commentTarget = bareTagComment(text, backtick);
  return commentTarget === undefined ? undefined : { raw: false, target: commentTarget };
}

/** Reads a bare block comment (body only) that ends just before a template literal. */
function bareTagComment(text: string, backtick: number): string | undefined {
  let index = skipSpaceBackward(text, backtick - 1);
  if (index < 1 || text[index] !== '/' || text[index - 1] !== '*') {
    return undefined;
  }
  const close = index;
  const open = text.lastIndexOf('/*', close - 2);
  if (open < 0) {
    return undefined;
  }
  return TEMPLATE_TAG_TARGETS[text.slice(open + 2, close - 1).trim().toLowerCase()];
}

/**
 * Reads the call that a literal is the first argument of, if any.
 *
 * Only argument 0 is needed by the call-site rules, so the literal must follow
 * the call's opening parenthesis directly (whitespace and block comments may sit
 * between them).
 */
function callSiteAt(
  text: string,
  literalStart: number,
): { callee?: string; argument?: number } {
  let index = skipSpaceAndCommentsBackward(text, literalStart - 1);
  if (text[index] !== '(') {
    return {};
  }
  index = skipTypeArgumentsBackward(text, index - 1);
  const end = index + 1;
  if (!isIdentifierPart(text[index])) {
    return {};
  }
  while (index >= 0 && isIdentifierPart(text[index])) {
    index--;
  }
  return { callee: text.slice(index + 1, end), argument: 0 };
}

/**
 * Skips a TypeScript type-argument list between a callee and its call, so
 * `query<Row>('...')` still reports `query`. A `>` that does not close a
 * balanced list is left in place, which makes the caller treat it as no call.
 */
function skipTypeArgumentsBackward(text: string, from: number): number {
  let index = skipSpaceAndCommentsBackward(text, from);
  if (text[index] !== '>') {
    return index;
  }
  const typeEnd = index;
  let depth = 0;
  while (index >= 0) {
    const ch = text[index];
    if (ch === '>') {
      depth++;
      index--;
      continue;
    }
    if (ch === '<') {
      depth--;
      if (depth === 0) {
        return skipSpaceAndCommentsBackward(text, index - 1);
      }
      index--;
      continue;
    }
    if (ch === ';' || ch === '=' || ch === '(' || ch === ')' || ch === '`') {
      return typeEnd;
    }
    index--;
  }
  return typeEnd;
}

/** Scans a regular-expression literal, or undefined when the `/` is a division. */
function scanRegex(text: string, start: number): number | undefined {
  let index = start + 1;
  let inClass = false;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      return undefined;
    }
    if (inClass) {
      if (ch === ']') {
        inClass = false;
      }
      index++;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      index++;
      continue;
    }
    if (ch === '/') {
      index++;
      while (index < text.length && isLetter(text[index])) {
        index++;
      }
      return index;
    }
    index++;
  }
  return undefined;
}

function endOfLine(text: string, start: number): number {
  const newline = text.indexOf('\n', start);
  return newline < 0 ? text.length : newline;
}

function endOfBlockComment(text: string, start: number): number {
  const close = text.indexOf('*/', start + 2);
  return close < 0 ? text.length : close + 2;
}

function skipSpaceBackward(text: string, from: number): number {
  let index = from;
  while (index >= 0 && isWhitespace(text[index])) {
    index--;
  }
  return index;
}

function skipSpaceAndCommentsBackward(text: string, from: number): number {
  let index = from;
  while (index >= 0) {
    if (isWhitespace(text[index])) {
      index--;
      continue;
    }
    if (text[index] === '/' && text[index - 1] === '*') {
      const open = text.lastIndexOf('/*', index - 2);
      if (open < 0) {
        return index;
      }
      index = open - 1;
      continue;
    }
    return index;
  }
  return -1;
}

function readWord(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && isIdentifierPart(text[index])) {
    index++;
  }
  return index;
}

function readNumber(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && /[0-9A-Za-z_.]/.test(text[index])) {
    index++;
  }
  return index;
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

function isIdentifierStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentifierPart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_$]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isLetter(ch: string): boolean {
  return /[A-Za-z]/.test(ch);
}
