import { SourceRange, StringLiteralInfo } from './csharp';

/**
 * Where one embedded literal sits in its document. C# string literals and YAML
 * scalars both fit, so the same styling and rendering code serves both.
 */
export interface EmbeddedExtent {
  /** Offset of the opening delimiter (quote, `"""`, or a block indicator). */
  start: number;
  /** Offset just past the closing delimiter. */
  end: number;
  /** Offset of the first content character. */
  contentStart: number;
  /** Offset just past the last content character. */
  contentEnd: number;
  /** Interpolation holes that are not rendered as embedded text. */
  holes: readonly SourceRange[];
}

/** One line of a string literal's content, dedented the way C# dedents raw strings. */
export interface ContentLine {
  /** Logical text with interpolation holes replaced by spaces. */
  text: string;
  /** Absolute offset of `text[0]` in the document. */
  sourceStart: number;
}

/**
 * Turns a literal into markdown lines.
 *
 * Raw strings are dedented using the closing delimiter's indentation, exactly
 * like the C# compiler does, so a heading that is 16 spaces deep in the file is
 * still a heading. Interpolation holes are replaced by spaces of the same
 * length; they are clipped out of the rendered ranges later.
 */
export function buildContentLines(text: string, literal: StringLiteralInfo): ContentLine[] {
  const raw = text.slice(literal.contentStart, literal.contentEnd);
  const chars = raw.split('');

  for (const hole of literal.holes) {
    const start = Math.max(0, hole.start - literal.contentStart);
    const end = Math.min(chars.length, hole.end - literal.contentStart);
    for (let i = start; i < end; i++) {
      if (chars[i] !== '\n' && chars[i] !== '\r') {
        chars[i] = ' ';
      }
    }
  }

  const masked = chars.join('');
  const lines: ContentLine[] = [];
  let lineStart = 0;

  while (lineStart <= masked.length) {
    const newline = masked.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? masked.length : newline;
    let textEnd = lineEnd;
    if (textEnd > lineStart && masked[textEnd - 1] === '\r') {
      textEnd--;
    }
    lines.push({
      text: masked.slice(lineStart, textEnd),
      sourceStart: literal.contentStart + lineStart,
    });
    if (newline === -1) {
      break;
    }
    lineStart = newline + 1;
  }

  if (literal.kind !== 'raw') {
    return lines;
  }

  const closingLineStart = text.lastIndexOf('\n', literal.contentEnd - 1) + 1;
  const closingPrefix = text.slice(closingLineStart, literal.contentEnd);
  const closingIndent = /^[ \t]*$/.test(closingPrefix) ? closingPrefix.length : 0;

  if (lines.length > 1 && lines[0].text.trim() === '') {
    lines.shift();
  }
  if (lines.length > 1 && lines[lines.length - 1].text.trim() === '') {
    lines.pop();
  }

  if (closingIndent > 0) {
    for (const line of lines) {
      const leading = /^[ \t]*/.exec(line.text)?.[0].length ?? 0;
      const strip = Math.min(leading, closingIndent);
      if (strip > 0) {
        line.text = line.text.slice(strip);
        line.sourceStart += strip;
      }
    }
  }

  return lines;
}
