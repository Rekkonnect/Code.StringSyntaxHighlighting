import { StringLiteralInfo, Token, nextTokenIndex, previousTokenIndex } from './csharp';

export type TargetKind = 'assignment' | 'namedArgument' | 'langComment' | 'schemaPath';

export interface TargetRef {
  kind: TargetKind;
  /** Assigned symbol or named-argument parameter name; a dotted property path for `schemaPath`. */
  name?: string;
  /** Absolute offset of the identifier, used for go-to-definition. */
  nameStart?: number;
  nameEnd?: number;
  /** Enclosing object initializer / with expression, for safe resolution caching. */
  containerHint?: string;
  /** Syntax identifier from a `lang=...` comment. */
  syntax?: string;
}

export interface FindTargetOptions {
  honorLangComments: boolean;
}

const statementTerminators = new Set([',', ';', ')', ']', '}']);

/**
 * Decides whether a literal is the value of a symbol we can annotate.
 *
 * Supported shapes:
 *   Foo = """..."""
 *   this.Foo = """..."""
 *   Foo: """..."""            (named argument)
 *   lang=markdown comment before """..."""
 *
 * Positional arguments, returns, collection elements and concatenations are
 * intentionally not treated as annotated values.
 */
export function findTarget(
  text: string,
  tokens: readonly Token[],
  literal: StringLiteralInfo,
  options: FindTargetOptions,
): TargetRef | null {
  if (options.honorLangComments) {
    const syntax = langCommentSyntax(text, literal.start);
    if (syntax !== undefined) {
      return { kind: 'langComment', syntax };
    }
  }

  const nextIndex = nextTokenIndex(tokens, literal.end);
  if (nextIndex >= 0 && !statementTerminators.has(tokens[nextIndex].text)) {
    return null;
  }

  const previousIndex = previousTokenIndex(tokens, literal.start);
  if (previousIndex < 0) {
    return null;
  }

  const previous = tokens[previousIndex];

  if (previous.text === '=') {
    return assignmentTarget(tokens, previousIndex);
  }

  if (previous.text === ':') {
    return namedArgumentTarget(tokens, previousIndex);
  }

  return null;
}

function assignmentTarget(tokens: readonly Token[], equalsIndex: number): TargetRef | null {
  const nameIndex = equalsIndex - 1;
  if (nameIndex < 0) {
    return null;
  }
  const name = tokens[nameIndex];
  if (name.kind !== 'ident') {
    return null;
  }

  const clean = stripVerbatimPrefix(name.text);
  if (isKeyword(clean)) {
    return null;
  }

  return {
    kind: 'assignment',
    name: clean,
    nameStart: name.start,
    nameEnd: name.end,
    containerHint:
      findInitializerHint(tokens, nameIndex) ?? findEnclosingTypeHint(tokens, nameIndex),
  };
}

/** Nearest enclosing class/record/struct, used for assignments without an initializer. */
function findEnclosingTypeHint(tokens: readonly Token[], nameIndex: number): string | undefined {
  let depth = 0;
  for (let i = nameIndex - 1; i >= 0; i--) {
    const value = tokens[i].text;
    if (value === '}') {
      depth++;
    } else if (value === '{') {
      if (depth > 0) {
        depth--;
        continue;
      }
      const type = typeNameBeforeBrace(tokens, i);
      if (type) {
        return `type:${type}`;
      }
    }
  }
  return undefined;
}

function typeNameBeforeBrace(tokens: readonly Token[], braceIndex: number): string | undefined {
  for (let i = braceIndex - 1; i >= 0 && i > braceIndex - 40; i--) {
    const value = tokens[i].text;
    if (value === ';' || value === '{' || value === '}') {
      return undefined;
    }
    if (value === 'class' || value === 'record' || value === 'struct' || value === 'interface') {
      const name = tokens[i + 1];
      if (name?.kind === 'ident') {
        return stripVerbatimPrefix(name.text);
      }
    }
  }
  return undefined;
}

/**
 * Identifies the nearest enclosing `new Type { ... }` or `subject with { ... }`
 * so two properties with the same name in different initializers do not share
 * a resolution cache entry.
 */
function findInitializerHint(tokens: readonly Token[], nameIndex: number): string | undefined {
  let openBrace = -1;
  let curly = 0;
  for (let i = nameIndex - 1; i >= 0; i--) {
    const value = tokens[i].text;
    if (value === '}') {
      curly++;
    } else if (value === '{') {
      if (curly === 0) {
        openBrace = i;
        break;
      }
      curly--;
    }
  }
  if (openBrace < 0) {
    return undefined;
  }

  let p = openBrace - 1;
  if (tokens[p]?.text === 'with') {
    const subject = tokens[p - 1];
    return subject?.kind === 'ident' ? `with:${stripVerbatimPrefix(subject.text)}` : 'with';
  }

  if (tokens[p]?.text === ')') {
    let depth = 0;
    for (; p >= 0; p--) {
      if (tokens[p].text === ')') {
        depth++;
      } else if (tokens[p].text === '(') {
        depth--;
        if (depth === 0) {
          p--;
          break;
        }
      }
    }
  }

  const parts: string[] = [];
  if (tokens[p]?.kind === 'ident') {
    parts.unshift(stripVerbatimPrefix(tokens[p].text));
    p--;
    while (tokens[p]?.text === '.' && tokens[p - 1]?.kind === 'ident') {
      parts.unshift(stripVerbatimPrefix(tokens[p - 1].text));
      p -= 2;
    }
  }

  if (tokens[p]?.text === 'new' && parts.length > 0 && parts[0] !== 'new') {
    return `init:${parts.join('.')}`;
  }
  return undefined;
}

function namedArgumentTarget(tokens: readonly Token[], colonIndex: number): TargetRef | null {
  const nameIndex = colonIndex - 1;
  if (nameIndex < 0) {
    return null;
  }
  const name = tokens[nameIndex];
  if (name.kind !== 'ident') {
    return null;
  }

  // global::Foo is not a named argument.
  const beforeName = tokens[nameIndex - 1];
  if (beforeName && (beforeName.text === '::' || beforeName.text === ':')) {
    return null;
  }

  const delimiter = enclosingDelimiter(tokens, colonIndex);
  if (!delimiter || delimiter.char !== '(') {
    return null;
  }

  // Named arguments of attribute constructors are not symbol assignments.
  const callName = tokens[delimiter.index - 1];
  const beforeCallName = tokens[delimiter.index - 2];
  if (callName?.kind === 'ident' && (beforeCallName?.text === '[' || beforeCallName?.text === ',')) {
    return null;
  }

  // A conditional expression also looks like `name : value` after the `?`.
  if (hasConditionalOperator(tokens, delimiter.index, colonIndex)) {
    return null;
  }

  return {
    kind: 'namedArgument',
    name: stripVerbatimPrefix(name.text),
    nameStart: name.start,
    nameEnd: name.end,
  };
}

function stripVerbatimPrefix(name: string): string {
  return name.startsWith('@') ? name.slice(1) : name;
}

function isKeyword(name: string): boolean {
  switch (name) {
    case 'return':
    case 'case':
    case 'is':
    case 'as':
    case 'new':
    case 'default':
    case 'yield':
    case 'when':
    case 'in':
    case 'out':
    case 'ref':
    case 'this':
    case 'base':
      return true;
    default:
      return false;
  }
}

function enclosingDelimiter(
  tokens: readonly Token[],
  index: number,
): { char: '(' | '[' | '{'; index: number } | null {
  let round = 0;
  let square = 0;
  let curly = 0;
  for (let i = index - 1; i >= 0; i--) {
    const value = tokens[i].text;
    if (value === ')') {
      round++;
    } else if (value === '(') {
      if (round === 0) {
        return { char: '(', index: i };
      }
      round--;
    } else if (value === ']') {
      square++;
    } else if (value === '[') {
      if (square === 0) {
        return { char: '[', index: i };
      }
      square--;
    } else if (value === '}') {
      curly++;
    } else if (value === '{') {
      if (curly === 0) {
        return { char: '{', index: i };
      }
      curly--;
    }
  }
  return null;
}

function hasConditionalOperator(tokens: readonly Token[], openIndex: number, colonIndex: number): boolean {
  let depth = 0;
  for (let i = colonIndex - 1; i > openIndex; i--) {
    const value = tokens[i].text;
    if (value === ')' || value === ']' || value === '}') {
      depth++;
    } else if (value === '(' || value === '[' || value === '{') {
      if (depth === 0) {
        break;
      }
      depth--;
    } else if (depth === 0 && value === '?') {
      return true;
    }
  }
  return false;
}

/**
 * Returns the syntax identifier of a `/*lang=...* /` or `//lang=...` comment
 * that sits immediately before the literal, if any.
 */
export function langCommentSyntax(text: string, literalStart: number): string | undefined {
  let i = literalStart - 1;
  while (i >= 0 && isSpace(text[i])) {
    i--;
  }

  if (i >= 1 && text[i] === '/' && text[i - 1] === '*') {
    const close = i - 1;
    const open = text.lastIndexOf('/*', close - 1);
    if (open >= 0) {
      const body = text.slice(open + 2, close);
      const match = /^\s*lang(?:uage)?\s*=\s*([^,\s*]+)/i.exec(body);
      if (match) {
        return match[1];
      }
    }
    return undefined;
  }

  const lineStart = text.lastIndexOf('\n', literalStart - 1) + 1;
  const prefix = text.slice(lineStart, literalStart);
  const match = /\/\/\s*lang(?:uage)?\s*=\s*([^\s*]+)\s*$/.exec(prefix);
  return match?.[1];
}

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}
