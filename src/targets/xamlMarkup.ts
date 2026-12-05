/**
 * XAML markup extensions: `{Name arguments}`, for example
 * `{Binding Value}`, `{StaticResource Brush}` and
 * `{Binding Source={StaticResource Model}, Path=Title}`.
 *
 * The `xml` grammar parses an attribute value as one `AttValue` node (or as
 * `attribute_value` in a document), so the braces and the inner names are not
 * separate nodes: a highlight query alone can only colour the whole value. This
 * module is the deterministic sub-tokenizer that does the finer pass over one
 * value node's text, and it never runs on the whole document.
 *
 * It never throws: a value that is not a markup extension yields no tokens, and
 * a malformed one yields no tokens either, so it keeps the plain string colour.
 *
 * A markup extension can also be a XAML content property and can carry an XML
 * namespace: `{x:Static local:Config.Name}`. This tokenizer sees tokens only,
 * not XML semantics.
 */

import { StyleSpec } from '../style';

/** The capture of a markup token. */
export type MarkupCapture = 'markup.extension' | 'markup.key' | 'markup.value' | 'markup.punctuation';

/** A markup-extension token, in offsets of the value text. */
export interface MarkupToken {
  readonly capture: MarkupCapture;
  readonly start: number;
  readonly end: number;
}

/** A highlight span of one markup-extension token. */
export interface MarkupSpan {
  readonly capture: MarkupCapture;
  readonly start: number;
  readonly end: number;
  readonly style: StyleSpec;
}

/** A quote character an attribute value can start and end with. */
const QUOTES = ['"', "'"];

/**
 * Punctuation that separates markup tokens. `{` and `}` delimit the whole value
 * and are emitted by `tokenizeMarkupExtension`, so they are not here: an
 * argument never starts or ends with a brace.
 *
 * `.` is not punctuation either: a `.` inside a name is part of that name
 * (`Config.Name`), so it is read by `readName` and never reaches this set.
 */
const PUNCTUATION = new Set(['=', ',', '[', ']']);

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

/** The index just past a quote at `from`, or -1 when it is unclosed. */
function readQuoted(text: string, from: number): number {
  const close = text.indexOf(text[from], from + 1);
  return close === -1 ? -1 : close + 1;
}

/**
 * Reads a run of name characters at `from`, or -1 when there is none. `:` is a
 * name character, so `x:Static` is one name.
 */
function readName(text: string, from: number): number {
  const run = /^[A-Za-z_][A-Za-z0-9_.:-]*/.exec(text.slice(from));
  return run ? from + run[0].length : -1;
}

/** Reads a number run at `from`, or -1 when there is none. */
function readNumber(text: string, from: number): number {
  const run = /^-?[0-9]+(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?/.exec(text.slice(from));
  return run ? from + run[0].length : -1;
}

/**
 * The end of the top-level `{}` group that starts at `from`, or -1 when it is
 * unclosed or unbalanced.
 */
function balancedEnd(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '{') {
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
      if (depth < 0) {
        return -1;
      }
    }
  }
  return -1;
}

/** The raw lexical tokens of one argument. A name's meaning is decided later. */
interface RawToken {
  capture: 'name' | MarkupCapture;
  start: number;
  end: number;
  /** The raw text, kept for the key decision. */
  text: string;
}

/** Emits a token, merging an adjacent token of the same capture. */
function push(tokens: RawToken[], capture: RawToken['capture'], start: number, end: number, text: string): void {
  if (end <= start) {
    return;
  }
  const previous = tokens[tokens.length - 1];
  if (previous && previous.capture === capture && previous.end === start && previous.text === text) {
    tokens[tokens.length - 1] = { capture, start: previous.start, end, text: previous.text + text };
    return;
  }
  tokens.push({ capture, start, end, text });
}

/** The index just past the nested `{}` group that starts at `open`, or -1 when it is unbalanced. */
function groupEnd(text: string, open: number): number {
  const end = balancedEnd(text, open);
  return end === -1 ? -1 : end + 1;
}

/**
 * Lexes one token of an extension body.
 *
 * A nested `{...}` group is lexed recursively, so
 * `{Binding Source={StaticResource Model}, Path=Title}` yields the outer
 * extension, a key for `Source=`, the inner extension and its value, then the
 * comma and the second key. The nested braces are punctuation tokens.
 */
function lexRange(text: string, start: number, end: number, tokens: RawToken[]): void {
  let i = start;

  while (i < end) {
    const ch = text[i];
    if (isSpace(ch)) {
      i++;
      continue;
    }
    if (ch === '{') {
      const group = groupEnd(text, i);
      if (group === -1) {
        push(tokens, 'markup.punctuation', i, end, text.slice(i, end));
        return;
      }
      push(tokens, 'markup.punctuation', i, i + 1, ch);
      lexRange(text, i + 1, group - 1, tokens);
      push(tokens, 'markup.punctuation', group - 1, group, text[group - 1]);
      i = group;
      continue;
    }
    if (ch === '}') {
      // The outer closing brace, reached only when the body is unbalanced.
      push(tokens, 'markup.punctuation', i, i + 1, ch);
      i++;
      continue;
    }
    if (PUNCTUATION.has(ch)) {
      push(tokens, 'markup.punctuation', i, i + 1, ch);
      i++;
      continue;
    }
    if (QUOTES.includes(ch)) {
      const quoted = readQuoted(text, i);
      if (quoted === -1) {
        push(tokens, 'markup.punctuation', i, end, text.slice(i, end));
        return;
      }
      push(tokens, 'markup.value', i, quoted, text.slice(i, quoted));
      i = quoted;
      continue;
    }
    const numberEnd = readNumber(text, i);
    if (numberEnd !== -1) {
      push(tokens, 'markup.value', i, numberEnd, text.slice(i, numberEnd));
      i = numberEnd;
      continue;
    }
    const nameEnd = readName(text, i);
    if (nameEnd !== -1) {
      push(tokens, 'name', i, nameEnd, text.slice(i, nameEnd));
      i = nameEnd;
      continue;
    }
    // An unexpected character: punctuation, so it stays plain rather than
    // silently becoming part of the surrounding token.
    push(tokens, 'markup.punctuation', i, i + 1, ch);
    i++;
  }
}

/**
 * Decides what each name token means. In each comma-separated argument the first
 * token is the extension name, unless a `=` follows it, in which case it is a
 * named argument key and the `=` joins it (`Path=Items[0]`). A name token after
 * that is a value.
 *
 * A nested `{...}` group is resolved on its own, so its first name is an
 * extension name even though it follows the `=` of the enclosing key.
 */
function resolveNames(tokens: RawToken[]): MarkupToken[] {
  const result: RawToken[] = [];
  let nameSeen = false;

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];

    if (token.capture === 'markup.punctuation' && token.text === '{') {
      // A nested group: resolve it as its own argument.
      const close = matchingClose(tokens, index);
      result.push(token);
      for (const inner of resolveNames(tokens.slice(index + 1, close))) {
        result.push(inner as RawToken);
      }
      if (close < tokens.length) {
        result.push(tokens[close]);
      }
      index = close;
      continue;
    }

    if (token.capture === 'name') {
      let next = index + 1;
      while (
        next < tokens.length &&
        tokens[next].capture === 'markup.punctuation' &&
        isSpace(tokens[next].text[0])
      ) {
        next++;
      }

      if (
        next < tokens.length &&
        tokens[next].capture === 'markup.punctuation' &&
        tokens[next].text[0] === '='
      ) {
        token.capture = 'markup.key';
        token.end = tokens[next].end;
        token.text += tokens[next].text;
        index = next;
        nameSeen = true;
      } else {
        token.capture = nameSeen ? 'markup.value' : 'markup.extension';
        nameSeen = true;
      }
    }

    result.push(token);
  }

  return result as MarkupToken[];
}

/** The index of the `}` that closes the `{` at `open`, or `tokens.length`. */
function matchingClose(tokens: RawToken[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i].capture !== 'markup.punctuation') {
      continue;
    }
    if (tokens[i].text === '{') {
      depth++;
    } else if (tokens[i].text === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return tokens.length;
}

/**
 * Splits the extension body into comma-separated argument spans, tracking the
 * nested `{}` depth. A comma inside a nested group belongs to that group.
 *
 * The spans are the body's inner range, so they exclude the body's own braces:
 * the first argument starts at 1 and the last ends at `body.length - 1`. A comma
 * that separates two arguments is itself emitted as punctuation, because it is
 * not part of either argument.
 */
function splitArguments(body: string): Array<{ start: number; end: number }> {
  const parts: Array<{ start: number; end: number }> = [];
  let start = 1;
  let depth = 0;

  for (let i = 1; i < body.length - 1; i++) {
    const ch = body[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      parts.push({ start, end: i });
      start = i + 1;
    }
  }
  parts.push({ start, end: body.length - 1 });
  return parts;
}

/** The commas that separate the arguments of a body, as punctuation tokens. */
function argumentCommas(body: string): MarkupToken[] {
  const commas: MarkupToken[] = [];
  let depth = 0;

  for (let i = 1; i < body.length - 1; i++) {
    const ch = body[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      commas.push({
        capture: 'markup.punctuation',
        start: i,
        end: i + 1,
      });
    }
  }
  return commas;
}

/**
 * Tokenizes one attribute value.
 *
 * A value is a markup extension when it is a quoted string whose content is
 * exactly one balanced `{...}` group: `{Binding Value}`, `{x:Null}`. A value
 * that is not quoted, that does not start with `{`, that has text around the
 * braces, or whose braces are unbalanced (an unclosed brace, nested unbalanced
 * braces) yields no tokens, so it keeps the plain string colour.
 *
 * Offsets are relative to the value text, so `baseOffset` is the value's start
 * in the document.
 */
export function tokenizeMarkupExtension(text: string, baseOffset = 0): MarkupToken[] {
  const quote = text[0];
  if (!QUOTES.includes(quote) || text.length < 2 || text[text.length - 1] !== quote) {
    return [];
  }

  const body = text.slice(1, text.length - 1);
  if (body[0] !== '{' || balancedEnd(body, 0) !== body.length - 1) {
    return [];
  }

  // The outer braces delimit the whole value, so they are emitted once here.
  // The body starts one character into the value, past the opening quote.
  const tokens: MarkupToken[] = [
    { capture: 'markup.punctuation', start: baseOffset + 1, end: baseOffset + 2 },
  ];
  for (const part of splitArguments(body)) {
    if (body.slice(part.start, part.end).trim().length === 0) {
      continue;
    }
    const raw: RawToken[] = [];
    lexRange(body, part.start, part.end, raw);
    for (const token of resolveNames(raw)) {
      tokens.push({
        capture: token.capture,
        start: baseOffset + token.start + 1,
        end: baseOffset + token.end + 1,
      });
    }
  }
  for (const comma of argumentCommas(body)) {
    tokens.push({
      capture: comma.capture,
      start: baseOffset + comma.start + 1,
      end: baseOffset + comma.end + 1,
    });
  }
  tokens.sort((a, b) => a.start - b.start || a.end - b.end);
  tokens.push({
    capture: 'markup.punctuation',
    start: baseOffset + body.length,
    end: baseOffset + body.length + 1,
  });
  return tokens;
}

/**
 * The style of a markup token, from the XAML target's capture map. Punctuation
 * is intentionally left unmapped: the braces, `=`, `,` and `.` stay plain.
 */
export function styleForMarkupToken(
  token: MarkupToken,
  captures: Readonly<Record<string, StyleSpec>>,
): StyleSpec | undefined {
  return captures[token.capture];
}

/**
 * The node types the `xml` grammar uses for an attribute value. The tag form
 * (`<Button Content="..."/>`) names the node `AttValue`; the document form names
 * it `attribute_value`. Both are accepted so a XAML attribute value is found
 * whichever way the value was written.
 */
export const ATTRIBUTE_VALUE_TYPES = ['AttValue', 'attribute_value'] as const;

/**
 * The markup-extension tokens of every attribute value in a parsed document, in
 * document order.
 *
 * This is the single place a target hooks the sub-tokenizer in: it walks the
 * tree-sitter tree that the query already used, finds the value nodes, and runs
 * the sub-tokenizer on each value's text only. A value that is not a markup
 * extension contributes nothing.
 */
export function findMarkupExtensions(root: import('../treesitter').SyntaxNode): MarkupToken[] {
  const tokens: MarkupToken[] = [];
  const stack = [root];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) {
      continue;
    }
    if (ATTRIBUTE_VALUE_TYPES.includes(node.type as (typeof ATTRIBUTE_VALUE_TYPES)[number])) {
      for (const token of tokenizeMarkupExtension(node.text, node.startIndex)) {
        tokens.push(token);
      }
    }
    for (const child of node.children) {
      stack.push(child);
    }
  }

  tokens.sort((a, b) => a.start - b.start || a.end - b.end);
  return tokens;
}

/**
 * The markup-extension spans of a parsed XAML document, in document order.
 *
 * `findMarkupExtensions` walks the tree, and this maps each token through the
 * target's capture map. An unmapped capture (the punctuation) is dropped, which
 * is how the braces, `=`, `,` and `.` stay plain.
 */
export function markupSpans(
  root: import('../treesitter').SyntaxNode,
  captures: Readonly<Record<string, StyleSpec>>,
): MarkupSpan[] {
  const spans: MarkupSpan[] = [];
  for (const token of findMarkupExtensions(root)) {
    const style = styleForMarkupToken(token, captures);
    if (style) {
      spans.push({ capture: token.capture, start: token.start, end: token.end, style });
    }
  }
  return spans;
}
