import { ContentLine, EmbeddedExtent } from './content';
import { arrayItemSegment } from './schema';
import { EmbeddedValue } from './value';

/**
 * A line-oriented YAML scanner for scalar values.
 *
 * It tracks the mapping keys and sequence items above each value, so every
 * scalar is reported with the path a schema would use for it. It does not build
 * a document model and does not validate YAML.
 *
 * A scalar is reported with the source extent it occupies and, when YAML
 * rebuilds the value from the source, with the rebuilt logical value and its
 * per-character source map (see `value`). The highlighter styles the logical
 * value and maps the spans back to source offsets. These are reported:
 *   - literal block scalars (`|`, with optional `-`, `+` and indent digit);
 *   - folded block scalars (`>`): lines are joined with spaces, blank lines
 *     become newlines;
 *   - plain scalars, including ones that continue on the next line;
 *   - quoted scalars, including multi-line ones and decoded escapes.
 * These are still skipped:
 *   - aliases (`*name`), which point at another node;
 *   - flow collections (`[...]`, `{...}`), whose contents are not scanned.
 */

export type YamlScalarStyle = 'block' | 'plain' | 'single' | 'double';

export interface YamlScalar extends EmbeddedExtent {
  /** Property names from the root; `[]` marks a sequence item. */
  path: readonly string[];
  style: YamlScalarStyle;
  /** Logical content lines, dedented the way YAML dedents block scalars. */
  lines: ContentLine[];
  /** Offset just past a block scalar's header (`|`, `>-`, ...). */
  headerEnd?: number;
  /**
   * The logical value with a per-character source map, when YAML rebuilds the
   * value (folded blocks, multi-line scalars, decoded escapes). Characters with
   * no source position map to `-1`, as `value.ts` defines. Absent when the
   * source extent is already the value.
   */
  value?: EmbeddedValue;
}

interface SourceLine {
  text: string;
  start: number;
}

interface Frame {
  column: number;
  segment: string;
  sequence: boolean;
}

interface ParsedKey {
  name: string;
  valueStart: number;
}

const blockHeader = /^([|>])([+-]?[1-9]?|[1-9]?[+-]?)(\s+#.*)?\s*$/;

export function scanYamlScalars(text: string): YamlScalar[] {
  return new YamlScanner(splitLines(text)).run();
}

class YamlScanner {
  private readonly stack: Frame[] = [];
  private readonly scalars: YamlScalar[] = [];
  /** A key whose value is expected on the following, more indented, line. */
  private pending: Frame | undefined;

  constructor(private readonly lines: readonly SourceLine[]) {}

  run(): YamlScalar[] {
    let index = 0;
    while (index < this.lines.length) {
      index = this.scanLine(index);
    }
    return this.scalars;
  }

  private scanLine(index: number): number {
    const line = this.lines[index];
    const text = line.text;
    if (isBlank(text) || text.trimStart().startsWith('#')) {
      return index + 1;
    }
    if (text.startsWith('%') || /^(?:---|\.\.\.)(?:\s|$)/.test(text)) {
      this.stack.length = 0;
      this.pending = undefined;
      return index + 1;
    }

    const pending = this.pending;
    this.pending = undefined;

    const indent = leadingSpaces(text);
    let pos = indent;
    let structural = false;
    let keyFrame: Frame | undefined;

    for (;;) {
      if (isSequenceDash(text, pos)) {
        this.pushSequence(pos);
        structural = true;
        pos = skipSpaces(text, pos + 1);
        continue;
      }
      const key = parseKey(text, pos);
      if (key) {
        keyFrame = this.pushKey(pos, key.name);
        structural = true;
        pos = key.valueStart;
      }
      break;
    }

    if (!structural) {
      const valueOfPending = pending !== undefined && indent > pending.column;
      if (!valueOfPending && this.stack.length > 0) {
        // A line that is neither a key nor a sequence item, and not the value of
        // a pending key: it is not a scalar of its own.
        return index + 1;
      }
    }

    pos = skipProperties(text, skipSpaces(text, pos));
    if (pos >= text.length || text[pos] === '#') {
      if (keyFrame) {
        this.pending = keyFrame;
      }
      return index + 1;
    }

    return this.scanValue(index, pos, line.start);
  }

  /** Scans the value starting at `pos` on line `index` and returns the next line index. */
  private scanValue(index: number, pos: number, lineStart: number): number {
    const text = this.lines[index].text;
    const rest = text.slice(pos).trimEnd();
    const header = blockHeader.exec(rest);
    if (header) {
      return this.scanBlock(index, pos, header);
    }

    const first = text[pos];
    if (first === '"' || first === "'") {
      return this.scanQuoted(index, pos, lineStart);
    }
    if (first === '[' || first === '{') {
      return this.skipFlow(index, pos);
    }
    if (first === '*' || first === '|' || first === '>') {
      // Aliases point at another node; a stray block indicator is not a value.
      return index + 1;
    }

    return this.scanPlain(index, pos, lineStart);
  }

  /**
   * Scans a plain scalar starting at `pos`, including the lines it continues
   * onto. YAML folds the line breaks into spaces and keeps blank lines as
   * newlines, so the value is rebuilt with a per-character source map.
   */
  private scanPlain(index: number, pos: number, lineStart: number): number {
    const chars: string[] = [];
    const offsets: number[] = [];
    const lines: ContentLine[] = [];
    const firstEnd = this.plainLine(chars, offsets, lines, this.lines[index], pos);
    if (firstEnd < 0) {
      return index + 1;
    }

    const ownerColumn = this.top() ? this.top()!.column : -1;
    let next = index + 1;
    let pendingNewlines = 0;
    let lastEnd = firstEnd;
    while (next < this.lines.length) {
      const cont = this.lines[next];
      if (isBlank(cont.text)) {
        // A blank line joins the scalar only when it continues after it.
        let probe = next + 1;
        while (probe < this.lines.length && isBlank(this.lines[probe].text)) {
          probe++;
        }
        if (probe >= this.lines.length || !isPlainContinuation(this.lines[probe].text, ownerColumn)) {
          break;
        }
        pendingNewlines += probe - next;
        for (let k = next; k < probe; k++) {
          const blank = this.lines[k];
          lines.push({ text: '', sourceStart: blank.start + leadingSpaces(blank.text) });
        }
        next = probe;
        continue;
      }
      if (!isPlainContinuation(cont.text, ownerColumn)) {
        break;
      }
      const indent = leadingSpaces(cont.text);
      let end = cont.text.length;
      const comment = commentStart(cont.text, indent);
      if (comment >= 0) {
        end = comment;
      }
      while (end > indent && isSpace(cont.text[end - 1])) {
        end--;
      }
      const content = cont.text.slice(indent, end);
      const sourceStart = cont.start + indent;
      if (chars.length > 0) {
        if (pendingNewlines > 0) {
          for (let k = 0; k < pendingNewlines; k++) {
            chars.push('\n');
            offsets.push(-1);
          }
        } else {
          chars.push(' ');
          offsets.push(-1);
        }
      }
      for (let i = 0; i < content.length; i++) {
        chars.push(content[i]);
        offsets.push(sourceStart + i);
      }
      lines.push({ text: content, sourceStart });
      pendingNewlines = 0;
      lastEnd = cont.start + end;
      next++;
    }

    const start = lineStart + pos;
    const text = chars.join('');
    const raw = lines.map((line) => line.text).join('\n');
    const rebuilt = text !== raw || offsets.some((offset) => offset < 0);
    this.emit({
      style: 'plain',
      start,
      end: lastEnd,
      contentStart: start,
      contentEnd: lastEnd,
      holes: [],
      lines,
      value: rebuilt ? { text, offsets, holes: [] } : undefined,
    });
    return next;
  }

  /** Appends one plain content line; returns its end offset, or -1 when empty. */
  private plainLine(
    chars: string[],
    offsets: number[],
    lines: ContentLine[],
    line: SourceLine,
    pos: number,
  ): number {
    let end = line.text.length;
    const comment = commentStart(line.text, pos);
    if (comment >= 0) {
      end = comment;
    }
    while (end > pos && isSpace(line.text[end - 1])) {
      end--;
    }
    if (end <= pos) {
      return -1;
    }
    const content = line.text.slice(pos, end);
    const sourceStart = line.start + pos;
    for (let i = 0; i < content.length; i++) {
      chars.push(content[i]);
      offsets.push(sourceStart + i);
    }
    lines.push({ text: content, sourceStart });
    return line.start + end;
  }

  /**
   * Skips a flow collection (`[...]`, `{...}`) that starts at `pos`, including
   * the lines it continues onto, so its contents are never read as keys.
   */
  private skipFlow(index: number, pos: number): number {
    let depth = 0;
    let quote: string | undefined;
    for (let k = index; k < this.lines.length; k++) {
      const text = this.lines[k].text;
      for (let i = k === index ? pos : 0; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
          if (quote === '"' && ch === '\\') {
            i++;
          } else if (ch === quote) {
            quote = undefined;
          }
          continue;
        }
        if (ch === '#' && i > 0 && isSpace(text[i - 1])) {
          break;
        }
        // A quote opens a string only at the start of a flow token; `it's` is plain text.
        if ((ch === '"' || ch === "'") && /[\s[{,:]/.test(text[i - 1] ?? ' ')) {
          quote = ch;
        } else if (ch === '[' || ch === '{') {
          depth++;
        } else if (ch === ']' || ch === '}') {
          depth--;
          if (depth === 0) {
            return k + 1;
          }
        }
      }
    }
    return this.lines.length;
  }

  private scanBlock(index: number, pos: number, header: RegExpExecArray): number {
    const owner = this.top();
    const ownerColumn = owner ? owner.column : -1;
    const digit = /[1-9]/.exec(header[2]);
    const headerEnd = this.lines[index].start + pos + 1 + header[2].length;

    let contentIndent: number;
    if (digit) {
      contentIndent = ownerColumn + Number(digit[0]);
    } else {
      let probe = index + 1;
      while (probe < this.lines.length && isBlank(this.lines[probe].text)) {
        probe++;
      }
      const probeIndent = probe < this.lines.length ? leadingSpaces(this.lines[probe].text) : -1;
      contentIndent = probeIndent > ownerColumn ? probeIndent : Number.POSITIVE_INFINITY;
    }

    let last = -1;
    for (let k = index + 1; k < this.lines.length; k++) {
      const text = this.lines[k].text;
      if (isBlank(text)) {
        continue;
      }
      if (leadingSpaces(text) < contentIndent) {
        break;
      }
      last = k;
    }

    const contentLines: ContentLine[] = [];
    for (let k = index + 1; k <= last; k++) {
      const source = this.lines[k];
      const cut = Math.min(contentIndent, source.text.length);
      contentLines.push({ text: source.text.slice(cut), sourceStart: source.start + cut });
    }

    // Folded blocks join their lines with spaces; blank lines become newlines.
    // Literal blocks keep their line breaks, so their source extent is the value.
    const folded = header[1] === '>';
    const start = this.lines[index].start + pos;
    if (last < 0) {
      this.emit({
        style: 'block',
        start,
        end: headerEnd,
        contentStart: headerEnd,
        contentEnd: headerEnd,
        holes: [],
        lines: [],
        headerEnd,
        value: folded ? { text: '', offsets: [], holes: [] } : undefined,
      });
      return index + 1;
    }

    const contentStart = this.lines[index + 1].start;
    const contentEnd = this.lines[last].start + this.lines[last].text.length;
    this.emit({
      style: 'block',
      start,
      end: contentEnd,
      contentStart,
      contentEnd,
      holes: [],
      lines: contentLines,
      headerEnd,
      value: folded ? foldContentLines(contentLines) : undefined,
    });
    return last + 1;
  }

  private scanQuoted(index: number, pos: number, lineStart: number): number {
    const text = this.lines[index].text;
    const quote = text[pos];
    const start = lineStart + pos;
    const found = findQuotedEnd(this.lines, index, pos, quote);
    if (!found) {
      return this.lines.length;
    }

    const endLine = found.line;
    const close = found.close;
    const contentStart = start + 1;
    const contentEnd = this.lines[endLine].start + close;
    const endText = this.lines[endLine].text;
    const after = skipSpaces(endText, close + 1);
    if (after < endText.length && endText[after] !== '#') {
      // Trailing content after the closing quote: not a scalar of its own.
      return endLine + 1;
    }

    const parts: { text: string; sourceStart: number }[] = [];
    for (let k = index; k <= endLine; k++) {
      const source = this.lines[k];
      const from = k === index ? pos + 1 : 0;
      const to = k === endLine ? close : source.text.length;
      parts.push({ text: source.text.slice(from, to), sourceStart: source.start + from });
    }

    const value = buildQuotedValue(parts, quote);
    const raw = parts.map((part) => part.text).join('\n');
    const rebuilt = value.text !== raw || value.offsets.some((offset) => offset < 0);

    this.emit({
      style: quote === '"' ? 'double' : 'single',
      start,
      end: contentEnd + 1,
      contentStart,
      contentEnd,
      holes: [],
      lines:
        parts.length === 1 && parts[0].text.length === 0
          ? []
          : parts.map((part) => ({ text: part.text, sourceStart: part.sourceStart })),
      value: rebuilt ? value : undefined,
    });
    return endLine + 1;
  }

  private emit(scalar: Omit<YamlScalar, 'path'>): void {
    this.scalars.push({ ...scalar, path: this.stack.map((frame) => frame.segment) });
  }

  private pushSequence(column: number): void {
    while (this.stack.length > 0 && this.top()!.column > column) {
      this.stack.pop();
    }
    const top = this.top();
    if (top && top.column === column && top.sequence) {
      this.stack.pop();
    }
    // A key at the same column is the parent of this sequence, so it stays.
    this.stack.push({ column, segment: arrayItemSegment, sequence: true });
  }

  private pushKey(column: number, name: string): Frame {
    while (this.stack.length > 0 && this.top()!.column >= column) {
      this.stack.pop();
    }
    const frame: Frame = { column, segment: name, sequence: false };
    this.stack.push(frame);
    return frame;
  }

  private top(): Frame | undefined {
    return this.stack[this.stack.length - 1];
  }
}

/**
 * Builds the folded value of a block scalar's content lines.
 *
 * YAML folds a line break between two non-empty lines into a space, and keeps
 * the newlines of blank lines. The joining characters are inserted, so they map
 * to `-1`; every other character maps to its source offset.
 */
function foldContentLines(lines: readonly ContentLine[]): EmbeddedValue {
  const chars: string[] = [];
  const offsets: number[] = [];
  let pendingNewlines = 0;
  let started = false;
  for (const line of lines) {
    if (line.text.trim().length === 0) {
      pendingNewlines++;
      continue;
    }
    if (started) {
      if (pendingNewlines > 0) {
        for (let k = 0; k < pendingNewlines; k++) {
          chars.push('\n');
          offsets.push(-1);
        }
      } else {
        chars.push(' ');
        offsets.push(-1);
      }
    }
    for (let i = 0; i < line.text.length; i++) {
      chars.push(line.text[i]);
      offsets.push(line.sourceStart + i);
    }
    started = true;
    pendingNewlines = 0;
  }
  return { text: chars.join(''), offsets, holes: [] };
}

function splitLines(text: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (;;) {
    const newline = text.indexOf('\n', start);
    const end = newline === -1 ? text.length : newline;
    const stop = end > start && text[end - 1] === '\r' ? end - 1 : end;
    lines.push({ text: text.slice(start, stop), start });
    if (newline === -1) {
      return lines;
    }
    start = newline + 1;
  }
}

/** Parses `key:` at `pos`, quoted or plain. Returns undefined when there is no key. */
function parseKey(text: string, pos: number): ParsedKey | undefined {
  const first = text[pos];
  if (first === undefined || '[{#|>&*!%@`?,]}'.includes(first)) {
    return undefined;
  }

  if (first === '"' || first === "'") {
    const closed = findClosingQuote(text, pos + 1, first);
    if (closed.close < 0) {
      return undefined;
    }
    const colon = skipSpaces(text, closed.close + 1);
    if (text[colon] === ':' && (colon + 1 >= text.length || isSpace(text[colon + 1]))) {
      return { name: text.slice(pos + 1, closed.close), valueStart: colon + 1 };
    }
    return undefined;
  }

  for (let i = pos; i < text.length; i++) {
    if (text[i] === '#' && i > pos && isSpace(text[i - 1])) {
      return undefined;
    }
    if (text[i] === ':' && (i + 1 >= text.length || isSpace(text[i + 1]))) {
      const name = text.slice(pos, i).trimEnd();
      return name ? { name, valueStart: i + 1 } : undefined;
    }
  }
  return undefined;
}

/** Finds the closing quote of a quoted scalar starting at `from`, on this line only. */
function findClosingQuote(text: string, from: number, quote: string): { close: number; escaped: boolean } {
  let escaped = false;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (quote === '"' && ch === '\\') {
      escaped = true;
      i++;
      continue;
    }
    if (ch === quote) {
      if (quote === "'" && text[i + 1] === "'") {
        escaped = true;
        i++;
        continue;
      }
      return { close: i, escaped };
    }
  }
  return { close: -1, escaped };
}

/** True when a line continues a plain scalar rather than starting a new node. */
function isPlainContinuation(text: string, ownerColumn: number): boolean {
  if (text.trimStart().startsWith('#')) {
    return false;
  }
  if (/^(?:---|\.\.\.)(?:\s|$)/.test(text)) {
    return false;
  }
  const pos = leadingSpaces(text);
  if (isSequenceDash(text, pos) || parseKey(text, pos) !== undefined) {
    return false;
  }
  return pos > ownerColumn;
}

interface DecodedChar {
  ch: string;
  offset: number;
  sourceNewline: boolean;
}

/**
 * Builds the logical value of a quoted scalar.
 *
 * Double-quoted content decodes escapes with the C dialect; single-quoted
 * content decodes `''` to one quote. Line breaks fold to spaces and blank lines
 * become newlines, with the whitespace around a fold dropped. The joining
 * characters map to `-1`; every other character maps to its source offset.
 */
function buildQuotedValue(
  parts: readonly { text: string; sourceStart: number }[],
  quote: string,
): EmbeddedValue {
  const flat: { ch: string; offset: number }[] = [];
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    for (let i = 0; i < part.text.length; i++) {
      flat.push({ ch: part.text[i], offset: part.sourceStart + i });
    }
    if (p < parts.length - 1) {
      flat.push({ ch: '\n', offset: part.sourceStart + part.text.length });
    }
  }

  const decoded: DecodedChar[] = [];
  let i = 0;
  while (i < flat.length) {
    const { ch, offset } = flat[i];
    if (ch === '\n') {
      decoded.push({ ch, offset, sourceNewline: true });
      i++;
      continue;
    }
    if (quote === '"' && ch === '\\') {
      const next = flat[i + 1];
      if (next && (next.ch === '\n' || next.ch === '\r')) {
        // An escaped line break: drop the backslash, the break and the leading
        // whitespace of the next line.
        i += 2;
        while (i < flat.length && (flat[i].ch === ' ' || flat[i].ch === '\t')) {
          i++;
        }
        continue;
      }
      const escape = readYamlEscape(flat, i);
      if (escape) {
        for (const c of escape.text) {
          decoded.push({ ch: c, offset, sourceNewline: false });
        }
        i = escape.next;
        continue;
      }
      decoded.push({ ch: '\\', offset, sourceNewline: false });
      i++;
      continue;
    }
    if (quote === "'" && ch === "'" && flat[i + 1]?.ch === "'") {
      // `''` is one quote; it consumes both source characters.
      decoded.push({ ch: "'", offset, sourceNewline: false });
      i += 2;
      continue;
    }
    decoded.push({ ch, offset, sourceNewline: false });
    i++;
  }

  return foldQuoted(decoded);
}

const YAML_SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  t: '\t',
  r: '\r',
  '\\': '\\',
  '"': '"',
  "'": "'",
};

/** Reads a C-dialect escape at `start` of the flat quoted content. */
function readYamlEscape(
  flat: readonly { ch: string }[],
  start: number,
): { text: string; next: number } | undefined {
  const next = flat[start + 1]?.ch;
  if (next === undefined) {
    return undefined;
  }

  const simple = YAML_SIMPLE_ESCAPES[next];
  if (simple !== undefined) {
    return { text: simple, next: start + 2 };
  }

  if ((next === 'u' || next === 'x') && flat[start + 2]?.ch === '{') {
    let j = start + 3;
    let digits = '';
    while (j < flat.length && flat[j].ch !== '}') {
      digits += flat[j].ch;
      j++;
    }
    if (flat[j]?.ch === '}' && /^[0-9a-fA-F]{1,6}$/.test(digits)) {
      return { text: codePointToString(Number.parseInt(digits, 16)), next: j + 1 };
    }
    return undefined;
  }

  if (next === 'x' || next === 'u') {
    const count = next === 'x' ? 2 : 4;
    let j = start + 2;
    let digits = '';
    while (j < flat.length && digits.length < count && isHexDigit(flat[j].ch)) {
      digits += flat[j].ch;
      j++;
    }
    if (digits.length === count) {
      return { text: codePointToString(Number.parseInt(digits, 16)), next: j };
    }
    return undefined;
  }

  if (next >= '0' && next <= '7') {
    let j = start + 1;
    let digits = '';
    while (j < flat.length && digits.length < 3 && flat[j].ch >= '0' && flat[j].ch <= '7') {
      digits += flat[j].ch;
      j++;
    }
    return { text: codePointToString(Number.parseInt(digits, 8)), next: j };
  }

  return undefined;
}

/** Folds the decoded lines of a quoted scalar into its logical value. */
function foldQuoted(decoded: readonly DecodedChar[]): EmbeddedValue {
  const lines: DecodedChar[][] = [];
  let current: DecodedChar[] = [];
  for (const item of decoded) {
    if (item.sourceNewline) {
      lines.push(current);
      current = [];
    } else {
      current.push(item);
    }
  }
  lines.push(current);

  const chars: string[] = [];
  const offsets: number[] = [];
  let pendingNewlines = 0;
  let started = false;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let from = 0;
    let to = line.length;
    if (li > 0) {
      while (from < to && (line[from].ch === ' ' || line[from].ch === '\t')) {
        from++;
      }
    }
    if (li < lines.length - 1) {
      while (to > from && (line[to - 1].ch === ' ' || line[to - 1].ch === '\t')) {
        to--;
      }
    }
    const trimmed = line.slice(from, to);
    if (trimmed.length === 0) {
      pendingNewlines++;
      continue;
    }
    if (started) {
      if (pendingNewlines > 0) {
        for (let k = 0; k < pendingNewlines; k++) {
          chars.push('\n');
          offsets.push(-1);
        }
      } else {
        chars.push(' ');
        offsets.push(-1);
      }
    }
    for (const item of trimmed) {
      chars.push(item.ch);
      offsets.push(item.offset);
    }
    started = true;
    pendingNewlines = 0;
  }

  return { text: chars.join(''), offsets, holes: [] };
}

function codePointToString(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
    return '';
  }
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

function isHexDigit(ch: string): boolean {
  return /[0-9a-fA-F]/.test(ch);
}

/** Finds the closing quote of a quoted scalar, across lines. */
function findQuotedEnd(
  lines: readonly SourceLine[],
  index: number,
  pos: number,
  quote: string,
): { line: number; close: number } | undefined {
  for (let k = index; k < lines.length; k++) {
    const text = lines[k].text;
    for (let i = k === index ? pos + 1 : 0; i < text.length; i++) {
      const ch = text[i];
      if (quote === '"' && ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") {
          i++;
          continue;
        }
        return { line: k, close: i };
      }
    }
  }
  return undefined;
}

function commentStart(text: string, from: number): number {
  for (let i = from + 1; i < text.length; i++) {
    if (text[i] === '#' && isSpace(text[i - 1])) {
      return i;
    }
  }
  return -1;
}

/** Skips anchors and tags (`&name`, `!tag`) that may precede a value. */
function skipProperties(text: string, pos: number): number {
  let i = pos;
  while (i < text.length && (text[i] === '&' || text[i] === '!')) {
    while (i < text.length && !isSpace(text[i])) {
      i++;
    }
    i = skipSpaces(text, i);
  }
  return i;
}

function isSequenceDash(text: string, pos: number): boolean {
  return text[pos] === '-' && (pos + 1 >= text.length || isSpace(text[pos + 1]));
}

function skipSpaces(text: string, pos: number): number {
  let i = pos;
  while (i < text.length && isSpace(text[i])) {
    i++;
  }
  return i;
}

function leadingSpaces(text: string): number {
  return skipSpaces(text, 0);
}

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t';
}

function isBlank(text: string): boolean {
  return text.trim().length === 0;
}
