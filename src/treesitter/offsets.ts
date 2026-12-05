/**
 * Node offsets and VS Code offsets.
 *
 * VS Code measures document offsets in UTF-16 code units. web-tree-sitter
 * 0.27.1 does too, even though its type definitions call `startIndex` and
 * `endIndex` "byte index":
 *
 *   - `Parser.parse(string)` installs the callback `(index) => string.slice(index)`
 *     (`web-tree-sitter.cjs:3370`).
 *   - `_tree_sitter_parse_callback` then stores `string.length` as the length and
 *     copies the source with `stringToUTF16` (`web-tree-sitter.cjs:1216-1226`).
 *
 * Measured with web-tree-sitter 0.27.1 in Node 24:
 *
 *   "a\u00e9b"     rootNode.endIndex 3   (UTF-8 length 4)
 *   "a\u4e2db"     rootNode.endIndex 3   (UTF-8 length 5)
 *   "a\u{1F600}b"  rootNode.endIndex 4   (UTF-8 length 6)
 *
 * So the conversion is the identity, and `toVSCodeOffset` is the single place
 * to change if a future binding reports bytes. `offsetConverter` also provides
 * the byte path for that case, and `detectOffsetUnit` verifies the assumption
 * against a real parse.
 */

export type OffsetUnit = 'utf16' | 'bytes';

/** The unit the vendored web-tree-sitter 0.27.1 reports. */
export const OFFSET_UNIT: OffsetUnit = 'utf16';

/** Converts a tree-sitter node offset to a VS Code offset. */
export function toVSCodeOffset(offset: number): number {
  return offset;
}

/**
 * Measures the offset unit of a binding from a parse of `text`.
 * Returns 'unknown' when the root end index matches neither length.
 */
export function detectOffsetUnit(text: string, rootEndIndex: number): OffsetUnit | 'unknown' {
  const utf16 = text.length;
  const bytes = Buffer.from(text, 'utf8').length;
  if (rootEndIndex === utf16) {
    return 'utf16';
  }
  if (rootEndIndex === bytes) {
    return 'bytes';
  }
  return 'unknown';
}

export interface OffsetConverter {
  readonly unit: OffsetUnit;
  /** Converts a tree-sitter node offset to a VS Code offset. */
  toVSCode(offset: number): number;
  /** Converts a VS Code offset back to the unit the binding reports. */
  fromVSCode(offset: number): number;
}

/**
 * A converter for one parsed document. The UTF-16 path is the identity; the
 * byte path builds a byte-to-code-unit table once per document.
 */
export function offsetConverter(text: string, unit: OffsetUnit = OFFSET_UNIT): OffsetConverter {
  if (unit === 'utf16') {
    return { unit, toVSCode: (offset) => offset, fromVSCode: (offset) => offset };
  }
  return { unit, toVSCode: (offset) => byteToUtf16(text, offset), fromVSCode: (offset) => utf16ToByte(text, offset) };
}

function byteToUtf16(text: string, byteOffset: number): number {
  const map = byteMap(text);
  const clamped = Math.max(0, Math.min(map.length - 1, byteOffset));
  return map[clamped];
}

function utf16ToByte(text: string, utf16Offset: number): number {
  const bytes = Buffer.from(text, 'utf8');
  let byte = 0;
  for (let i = 0; i < text.length; i++) {
    if (i === utf16Offset) {
      return byte;
    }
    const code = text.charCodeAt(i);
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    byte += utf8Length(code);
  }
  return Math.min(byte, bytes.length);
}

/** Maps every UTF-8 byte offset of `text` to the UTF-16 index it starts at. */
function byteMap(text: string): Int32Array {
  const bytes = Buffer.from(text, 'utf8').length;
  const map = new Int32Array(bytes + 1);
  let byte = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    map[byte] = i;
    byte += utf8Length(code);
  }
  map[byte] = text.length;
  return map;
}

function utf8Length(code: number): number {
  if (code < 0x80) {
    return 1;
  }
  if (code < 0x800) {
    return 2;
  }
  if (code >= 0xd800 && code <= 0xdbff) {
    return 4;
  }
  return 3;
}
