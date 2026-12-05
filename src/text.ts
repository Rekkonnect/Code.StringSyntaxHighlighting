/**
 * Offset and line helpers shared by the lexer, the attribute reader and the
 * extension. Everything is expressed in UTF-16 code units, which is what both
 * JavaScript strings and VS Code positions use.
 */

export interface LineInfo {
  /** Offset of the first character of the line. */
  readonly start: number;
  /** Offset just past the line's content, before any CR/LF. */
  readonly end: number;
  /** Line text without the trailing CR/LF. */
  readonly text: string;
}

export class LineIndex {
  readonly lines: LineInfo[] = [];
  readonly text: string;

  constructor(text: string) {
    this.text = text;
    let start = 0;
    for (let i = 0; i <= text.length; i++) {
      if (i === text.length || text.charCodeAt(i) === 10 /* \n */) {
        let end = i;
        if (end > start && text.charCodeAt(end - 1) === 13 /* \r */) {
          end--;
        }
        this.lines.push({ start, end, text: text.slice(start, end) });
        start = i + 1;
      }
    }
  }

  get count(): number {
    return this.lines.length;
  }

  lineAtOffset(offset: number): number {
    const clamped = Math.max(0, Math.min(offset, this.text.length));
    let low = 0;
    let high = this.lines.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.lines[mid].start <= clamped) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low;
  }

  lineAt(line: number): LineInfo {
    const clamped = Math.max(0, Math.min(line, this.lines.length - 1));
    return this.lines[clamped];
  }

  lineStartOffset(offset: number): number {
    return this.lineAt(this.lineAtOffset(offset)).start;
  }

  offsetAt(line: number, character: number): number {
    const info = this.lineAt(line);
    return Math.min(info.start + Math.max(0, character), info.end);
  }
}

/** Offsets of the first non-whitespace character of the line containing `offset`. */
export function firstNonWhitespaceOffset(text: string, offset: number): number {
  let start = offset;
  while (start > 0 && text.charCodeAt(start - 1) !== 10) {
    start--;
  }
  let i = start;
  while (i < offset && (text[i] === ' ' || text[i] === '\t')) {
    i++;
  }
  return i;
}

export function isWhitespaceOnly(value: string): boolean {
  return /^[ \t\r\f\v]*$/.test(value);
}
