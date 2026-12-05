/**
 * The value model for an embedded-language literal.
 *
 * A host literal is raw text between delimiters. A processor (a tree-sitter
 * grammar, a query, a schema validator) wants the text it would actually see:
 * escape sequences decoded, and interpolation holes replaced by spaces so the
 * surrounding tokens still line up. `EmbeddedValue` carries that logical text
 * plus a per-character map back to the source, so any span a processor reports
 * can be translated to a source range.
 *
 * The map is one entry per character of `text`. `-1` means the character has no
 * source position: it was inserted (an interpolation hole, a decoded escape that
 * has no single source character).
 */

/** How escape sequences in a literal's content are decoded. */
export type ValueDialect =
  | 'none'
  | 'c'
  | 'python'
  | 'ruby-double'
  | 'ruby-single'
  | 'go-interpreted'
  | 'rust'
  | 'java-text-block'
  | 'kotlin'
  | 'elixir'
  | 'js-template';

export interface ValueInput {
  /** The literal's content, without its delimiters. */
  readonly content: string;
  /** Source offset of `content[0]`. */
  readonly contentStart: number;
  readonly dialect: ValueDialect;
  /**
   * Interpolation holes as absolute source offsets. Every character inside a
   * hole becomes a space with no source offset, except newlines, which are kept
   * so line structure survives.
   */
  readonly holes?: readonly { start: number; end: number }[];
}

export interface EmbeddedValue {
  /** The logical text: escapes decoded, holes replaced by spaces. */
  readonly text: string;
  /** Source offset of each character of `text`, or `-1` when inserted. */
  readonly offsets: readonly number[];
  /** The interpolation holes, as absolute source ranges. */
  readonly holes: readonly { start: number; end: number }[];
}

interface EscapeRules {
  /** `\<char>` to its replacement. */
  readonly simple: Readonly<Record<string, string>>;
  /** `\<letter><digits>` with an inclusive digit-count range. */
  readonly hex: Readonly<Record<string, readonly [number, number]>>;
  /** Supports `\u{...}` and `\x{...}`. */
  readonly unicodeBrace: boolean;
  /** Supports octal escapes such as `\0` and `\101`. */
  readonly octal: boolean;
  /** A backslash at end of line suppresses the line break. */
  readonly lineContinuation: boolean;
}

const NONE_RULES: EscapeRules = {
  simple: {},
  hex: {},
  unicodeBrace: false,
  octal: false,
  lineContinuation: false,
};

const C_RULES: EscapeRules = {
  simple: { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'" },
  hex: { x: [2, 2], u: [4, 4] },
  unicodeBrace: true,
  octal: true,
  lineContinuation: false,
};

const PYTHON_RULES: EscapeRules = {
  simple: {
    '\\': '\\',
    "'": "'",
    '"': '"',
    a: '\x07',
    b: '\b',
    f: '\f',
    n: '\n',
    r: '\r',
    t: '\t',
    v: '\v',
  },
  hex: { x: [2, 2], u: [4, 4], U: [8, 8] },
  unicodeBrace: false,
  octal: true,
  lineContinuation: true,
};

const RUBY_DOUBLE_RULES: EscapeRules = {
  simple: {
    '\\': '\\',
    "'": "'",
    '"': '"',
    a: '\x07',
    b: '\b',
    e: '\x1b',
    f: '\f',
    n: '\n',
    r: '\r',
    s: ' ',
    t: '\t',
    v: '\v',
  },
  hex: { x: [1, 2], u: [4, 4] },
  unicodeBrace: true,
  octal: true,
  lineContinuation: false,
};

const RUBY_SINGLE_RULES: EscapeRules = {
  // Only `\\` and `\'` are escapes; `\"` stays as written.
  simple: { '\\': '\\', "'": "'" },
  hex: {},
  unicodeBrace: false,
  octal: false,
  lineContinuation: false,
};

const GO_INTERPRETED_RULES: EscapeRules = {
  simple: {
    '\\': '\\',
    "'": "'",
    '"': '"',
    a: '\x07',
    b: '\b',
    f: '\f',
    n: '\n',
    r: '\r',
    t: '\t',
    v: '\v',
  },
  hex: { x: [2, 2], u: [4, 4], U: [8, 8] },
  unicodeBrace: false,
  octal: true,
  lineContinuation: false,
};

const RUST_RULES: EscapeRules = {
  simple: { '\\': '\\', "'": "'", '"': '"', n: '\n', r: '\r', t: '\t', 0: '\0' },
  hex: { x: [2, 2] },
  unicodeBrace: true,
  octal: false,
  lineContinuation: true,
};

const JAVA_TEXT_BLOCK_RULES: EscapeRules = {
  simple: { '\\': '\\', "'": "'", '"': '"', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', s: ' ' },
  hex: { u: [4, 4] },
  unicodeBrace: false,
  octal: true,
  lineContinuation: true,
};

const KOTLIN_RULES: EscapeRules = {
  simple: {
    '\\': '\\',
    "'": "'",
    '"': '"',
    t: '\t',
    r: '\r',
    n: '\n',
    b: '\b',
    f: '\f',
    $: '$',
  },
  hex: { u: [4, 4] },
  unicodeBrace: false,
  octal: false,
  lineContinuation: false,
};

const ELIXIR_RULES: EscapeRules = {
  simple: {
    '\\': '\\',
    "'": "'",
    '"': '"',
    a: '\x07',
    b: '\b',
    d: '\x7f',
    e: '\x1b',
    f: '\f',
    n: '\n',
    r: '\r',
    s: ' ',
    t: '\t',
    v: '\v',
  },
  hex: { x: [1, 2], u: [4, 4] },
  unicodeBrace: true,
  octal: true,
  lineContinuation: false,
};

const JS_TEMPLATE_RULES: EscapeRules = {
  simple: {
    '\\': '\\',
    "'": "'",
    '"': '"',
    b: '\b',
    f: '\f',
    n: '\n',
    r: '\r',
    t: '\t',
    v: '\v',
    0: '\0',
  },
  hex: { x: [2, 2], u: [4, 4] },
  unicodeBrace: true,
  octal: false,
  lineContinuation: true,
};

const RULES: Readonly<Record<ValueDialect, EscapeRules>> = {
  none: NONE_RULES,
  c: C_RULES,
  python: PYTHON_RULES,
  'ruby-double': RUBY_DOUBLE_RULES,
  'ruby-single': RUBY_SINGLE_RULES,
  'go-interpreted': GO_INTERPRETED_RULES,
  rust: RUST_RULES,
  'java-text-block': JAVA_TEXT_BLOCK_RULES,
  kotlin: KOTLIN_RULES,
  elixir: ELIXIR_RULES,
  'js-template': JS_TEMPLATE_RULES,
};

const BACKSLASH = '\\';

/**
 * Builds the logical value of a literal.
 *
 * An escape that the dialect does not know stays exactly as written, backslash
 * included, so a literal is never silently mangled.
 */
export function buildValue(input: ValueInput): EmbeddedValue {
  const { content, contentStart } = input;
  const rules = RULES[input.dialect] ?? NONE_RULES;
  const holes = input.holes ?? [];
  const chars: string[] = [];
  const offsets: number[] = [];

  let i = 0;
  while (i < content.length) {
    if (insideHole(holes, contentStart + i)) {
      const ch = content[i];
      chars.push(ch === '\n' || ch === '\r' ? ch : ' ');
      offsets.push(-1);
      i++;
      continue;
    }

    const ch = content[i];
    if (ch !== BACKSLASH) {
      chars.push(ch);
      offsets.push(contentStart + i);
      i++;
      continue;
    }

    const escape = readEscape(content, i, rules);
    if (escape === undefined) {
      // Unknown escape: keep the backslash, then read the next character normally.
      chars.push(BACKSLASH);
      offsets.push(contentStart + i);
      i++;
      continue;
    }
    if (escape.replacement.length > 0) {
      chars.push(escape.replacement);
      offsets.push(contentStart + i);
    }
    i = escape.next;
  }

  return { text: chars.join(''), offsets, holes: holes.map((hole) => ({ start: hole.start, end: hole.end })) };
}

interface DecodedEscape {
  readonly replacement: string;
  readonly next: number;
}

function readEscape(content: string, start: number, rules: EscapeRules): DecodedEscape | undefined {
  const next = content[start + 1];
  if (next === undefined) {
    return undefined;
  }

  if (rules.lineContinuation && (next === '\n' || next === '\r')) {
    let i = next === '\r' && content[start + 2] === '\n' ? start + 3 : start + 2;
    while (i < content.length && (content[i] === ' ' || content[i] === '\t')) {
      i++;
    }
    return { replacement: '', next: i };
  }

  const simple = rules.simple[next];
  if (simple !== undefined) {
    return { replacement: simple, next: start + 2 };
  }

  // The brace form must be checked before the fixed-digit form, otherwise
  // `\u{1F600}` reads `\u1F60` and leaves the brace behind.
  if (rules.unicodeBrace && (next === 'u' || next === 'x') && content[start + 2] === '{') {
    const close = content.indexOf('}', start + 3);
    if (close > start + 2) {
      const digits = content.slice(start + 3, close);
      if (/^[0-9a-fA-F]{1,6}$/.test(digits)) {
        return { replacement: codePointToString(Number.parseInt(digits, 16)), next: close + 1 };
      }
    }
    return undefined;
  }

  const hexRule = rules.hex[next];
  if (hexRule !== undefined) {
    const [min, max] = hexRule;
    let j = start + 2;
    let digits = '';
    while (j < content.length && digits.length < max && isHexDigit(content[j])) {
      digits += content[j];
      j++;
    }
    if (digits.length >= min) {
      return { replacement: codePointToString(Number.parseInt(digits, 16)), next: j };
    }
    return undefined;
  }

  if (rules.octal && next >= '0' && next <= '7') {    let j = start + 1;
    let digits = '';
    while (j < content.length && digits.length < 3 && content[j] >= '0' && content[j] <= '7') {
      digits += content[j];
      j++;
    }
    return { replacement: codePointToString(Number.parseInt(digits, 8)), next: j };
  }

  return undefined;
}

function insideHole(holes: readonly { start: number; end: number }[], offset: number): boolean {
  return holes.some((hole) => offset >= hole.start && offset < hole.end);
}

function isHexDigit(ch: string): boolean {
  return /[0-9a-fA-F]/.test(ch);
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

/**
 * Maps a range of the logical value back to a source range.
 *
 * Characters with no source offset are anchored to the nearest character that
 * has one, so a span covering a decoded escape still covers that escape's
 * source text rather than collapsing.
 */
export function mapValueRange(
  value: EmbeddedValue,
  start: number,
  end: number,
): { start: number; end: number } {
  const n = value.text.length;
  const s = Math.max(0, Math.min(n, Math.floor(start)));
  const e = Math.max(s, Math.min(n, Math.floor(end)));
  if (e <= s) {
    const anchor = anchorAt(value.offsets, s);
    return { start: anchor, end: anchor };
  }
  const lo = mappedStart(value.offsets, s, e);
  const hi = mappedEnd(value.offsets, s, e);
  return { start: lo, end: Math.max(lo, hi) };
}

/** True when the value has at least one interpolation hole. */
export function hasInterpolation(value: EmbeddedValue): boolean {
  return value.holes.length > 0;
}

function mappedStart(offsets: readonly number[], from: number, to: number): number {
  for (let i = from; i < to; i++) {
    if (offsets[i] >= 0) {
      return offsets[i];
    }
  }
  for (let i = from - 1; i >= 0; i--) {
    if (offsets[i] >= 0) {
      return offsets[i] + 1;
    }
  }
  return 0;
}

function mappedEnd(offsets: readonly number[], from: number, to: number): number {
  for (let i = to - 1; i >= from; i--) {
    if (offsets[i] >= 0) {
      return offsets[i] + 1;
    }
  }
  for (let i = to; i < offsets.length; i++) {
    if (offsets[i] >= 0) {
      return offsets[i];
    }
  }
  return 0;
}

function anchorAt(offsets: readonly number[], index: number): number {
  for (let i = index; i < offsets.length; i++) {
    if (offsets[i] >= 0) {
      return offsets[i];
    }
  }
  for (let i = index - 1; i >= 0; i--) {
    if (offsets[i] >= 0) {
      return offsets[i] + 1;
    }
  }
  return 0;
}
