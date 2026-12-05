import { ContentLine } from '../content';
import { StyleSpec, SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addPunctuation, addSpan, baseSpans } from './util';

/**
 * Small SQL colorizer: comments, quoted strings/identifiers, dollar-quoted
 * strings, keywords, numbers, types, parameter placeholders and punctuation.
 *
 * Parameter placeholders use one token class, `parameter`, mapped to the
 * existing `number` colour: a placeholder occupies a bound value position, the
 * same role a numeric or string literal fills, so it takes the value colour
 * rather than a keyword or identifier colour. The forms are:
 *
 *   ?            anonymous (JDBC, Python DB-API, Ruby, ODBC)
 *   ?NNN         numbered (SQLite, MySQL-style numbered)
 *   :name        named (Oracle, SQLite, EF, Python sqlite3 named style)
 *   @name        named (SQL Server, ADO.NET, Dapper, Go drivers)
 *   $1 $2        numbered (PostgreSQL, Go pgx)
 *   %s %(name)s  Python DB-API format / pyformat (`%%` is an escaped percent)
 *
 * False positives are excluded: placeholders inside string literals, quoted
 * identifiers, comments, and dollar-quoted strings; Postgres
 * casts (`x::int`); SQL Server system variables (`@@ROWCOUNT`, `@@IDENTITY`);
 * and a leading `?`/`@`/`:`/`$`/`%` glued to a word on its left (`a?b`,
 * `email@host`), because a placeholder starts a token.
 */
export const sqlColorizer: SyntaxColorizer = {
  id: 'sql',
  aliases: ['postgres', 'postgresql', 'tsql'],
  colorize: colorizeSql,
};

/** The one token class for every parameter placeholder form. */
const parameterStyle: StyleSpec = { color: 'number' };

const sqlKeywords =
  /\b(select|from|where|join|inner|left|right|full|outer|cross|on|using|group|by|order|having|limit|offset|insert|into|values|update|set|delete|create|alter|drop|table|view|index|schema|database|primary|foreign|key|references|unique|not|null|default|and|or|in|exists|between|like|ilike|is|as|distinct|union|all|case|when|then|else|end|with|recursive|returning|begin|commit|rollback|transaction|grant|revoke|truncate|asc|desc|true|false)\b/gi;

function colorizeSql(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let inBlockComment = false;
  let dollarTag: string | null = null;

  for (const line of lines) {
    const text = line.text;
    if (text.trim().length === 0) {
      continue;
    }

    const shielded = new Uint8Array(text.length);
    let start = 0;

    if (inBlockComment) {
      const close = text.indexOf('*/');
      if (close < 0) {
        addSpan(spans, line, 0, text.length, { color: 'comment', italic: true }, 30);
        continue;
      }
      addSpan(spans, line, 0, close + 2, { color: 'comment', italic: true }, 30);
      shielded.fill(1, 0, close + 2);
      inBlockComment = false;
      start = close + 2;
    }

    // Strings with '' escaping, quoted identifiers, and dollar-quoted strings.
    const literals = shieldLiterals(text, start, shielded, dollarTag);
    for (const literal of literals.literals) {
      addSpan(spans, line, literal.start, literal.end, { color: literal.color }, 20);
    }
    dollarTag = literals.tag;

    let lineComment = -1;
    for (let i = start; i < text.length - 1; i++) {
      if (shielded[i]) {
        continue;
      }
      if (text[i] === '-' && text[i + 1] === '-') {
        lineComment = i;
        break;
      }
      if (text[i] === '/' && text[i + 1] === '*') {
        const close = text.indexOf('*/', i + 2);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'comment', italic: true }, 30);
          inBlockComment = true;
          lineComment = text.length;
          break;
        }
        addSpan(spans, line, i, close + 2, { color: 'comment', italic: true }, 30);
        shielded.fill(1, i, close + 2);
        i = close + 1;
      }
    }
    const codeEnd = lineComment >= 0 ? lineComment : text.length;
    if (lineComment >= 0 && lineComment < text.length) {
      addSpan(spans, line, lineComment, text.length, { color: 'comment', italic: true }, 30);
    }

    addPlaceholders(spans, line, text, start, codeEnd, shielded);

    for (const match of text.slice(start, codeEnd).matchAll(/\b[A-Za-z_]\w*\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (overlaps(shielded, at, end)) {
        continue;
      }
      const isCall = /^\s*\(/.test(text.slice(end, codeEnd));
      addSpan(
        spans,
        line,
        at,
        end,
        isCall ? { color: 'command', bold: true } : { color: 'variable' },
        isCall ? 12 : 8,
      );
    }

    for (const match of text.slice(start, codeEnd).matchAll(sqlKeywords)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'keyword', bold: true }, 15);
      }
    }

    for (const match of text.slice(start, codeEnd).matchAll(/\b(?:int|integer|bigint|smallint|decimal|numeric|real|double|float|boolean|bool|text|varchar|char|date|time|timestamp|uuid|json|jsonb|bytea)\b/gi)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'type', bold: true }, 14);
      }
    }

    for (const match of text.slice(start, codeEnd).matchAll(/\b\d+(?:\.\d+)?\b/g)) {
      const at = start + (match.index ?? 0);
      const end = at + match[0].length;
      if (!overlaps(shielded, at, end)) {
        addSpan(spans, line, at, end, { color: 'number' }, 15);
      }
    }

    addPunctuation(spans, line, '()[],;.=+-*/<>!', start, codeEnd, 5);
  }

  return spans;
}

interface LiteralSpan {
  start: number;
  end: number;
  color: 'string' | 'key';
}

/** The `$tag$` / `$$` delimiter starting at `from`, or null when it is not one. */
function dollarDelimiter(text: string, from: number): string | null {
  let i = from + 1;
  if (i < text.length && /[A-Za-z_]/.test(text[i])) {
    while (i < text.length && /[A-Za-z0-9_]/.test(text[i])) {
      i++;
    }
  }
  return text[i] === '$' ? text.slice(from, i + 1) : null;
}

/**
 * Marks string literals, quoted identifiers and Postgres dollar-quoted strings
 * as shielded, and returns the spans to colour them. Dollar-quoted strings are
 * coloured as strings: their content is not SQL, so a `?` inside is not a
 * placeholder. An unclosed dollar-quote carries its tag to the next line.
 */
function shieldLiterals(
  text: string,
  start: number,
  shielded: Uint8Array,
  openTag: string | null,
): { literals: LiteralSpan[]; tag: string | null } {
  const literals: LiteralSpan[] = [];
  let i = start;
  let tag = openTag;

  if (tag !== null) {
    const close = text.indexOf(tag);
    if (close < 0) {
      literals.push({ start: i, end: text.length, color: 'string' });
      shielded.fill(1, i, text.length);
      return { literals, tag };
    }
    const end = close + tag.length;
    literals.push({ start: i, end, color: 'string' });
    shielded.fill(1, i, end);
    tag = null;
    i = end;
  }

  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let end = i + 1;
      let closed = false;
      while (end < text.length) {
        if (text[end] === quote) {
          if (text[end + 1] === quote) {
            end += 2;
            continue;
          }
          end++;
          closed = true;
          break;
        }
        end++;
      }
      if (closed) {
        literals.push({ start: i, end, color: quote === '"' ? 'key' : 'string' });
        shielded.fill(1, i, end);
        i = end;
        continue;
      }
      i++;
      continue;
    }
    if (ch === '$') {
      const delim = dollarDelimiter(text, i);
      if (delim) {
        const close = text.indexOf(delim, i + delim.length);
        const end = close < 0 ? text.length : close + delim.length;
        literals.push({ start: i, end, color: 'string' });
        shielded.fill(1, i, end);
        if (close < 0) {
          tag = delim;
        }
        i = end;
        continue;
      }
    }
    i++;
  }

  return { literals, tag };
}

/**
 * Colours parameter placeholders in the code region. A placeholder starts a
 * token, so a leading `?`/`@`/`:`/`$`/`%` glued to a word (or to a second
 * marker, for `::`, `@@`, `$$`) is not one. `%%` is an escaped percent.
 */
function addPlaceholders(
  spans: SyntaxSpan[],
  line: ContentLine,
  text: string,
  start: number,
  codeEnd: number,
  shielded: Uint8Array,
): void {
  const isWord = (ch: string) => /[A-Za-z0-9_]/.test(ch);

  for (let i = start; i < codeEnd; ) {
    if (shielded[i]) {
      i++;
      continue;
    }
    const ch = text[i];
    const before = i > 0 ? text[i - 1] : '';
    let end = -1;

    if (ch === '?') {
      if (!isWord(before)) {
        end = i + 1;
        while (end < codeEnd && /[0-9]/.test(text[end])) {
          end++;
        }
      }
    } else if (ch === ':') {
      if (!isWord(before) && before !== ':' && text[i + 1] !== ':' && /[A-Za-z_]/.test(text[i + 1] ?? '')) {
        end = i + 1;
        while (end < codeEnd && isWord(text[end])) {
          end++;
        }
      }
    } else if (ch === '@') {
      if (!isWord(before) && before !== '@' && text[i + 1] !== '@' && /[A-Za-z_]/.test(text[i + 1] ?? '')) {
        end = i + 1;
        while (end < codeEnd && isWord(text[end])) {
          end++;
        }
      }
    } else if (ch === '$') {
      if (!isWord(before) && before !== '$' && /[0-9]/.test(text[i + 1] ?? '')) {
        end = i + 1;
        while (end < codeEnd && /[0-9]/.test(text[end])) {
          end++;
        }
      }
    } else if (ch === '%') {
      if (!isWord(before)) {
        if (text[i + 1] === '%') {
          i += 2;
          continue;
        }
        const named = /^%\([A-Za-z_]\w*\)[a-zA-Z]/.exec(text.slice(i, codeEnd));
        if (named) {
          end = i + named[0].length;
        } else if (/[a-zA-Z]/.test(text[i + 1] ?? '')) {
          end = i + 2;
        }
      }
    }

    if (end > i && !overlaps(shielded, i, end)) {
      addSpan(spans, line, i, end, parameterStyle, 16);
      i = end;
    } else {
      i++;
    }
  }
}

function overlaps(shielded: Uint8Array, start: number, end: number): boolean {
  for (let i = Math.max(0, start); i < Math.min(shielded.length, end); i++) {
    if (shielded[i]) {
      return true;
    }
  }
  return false;
}

