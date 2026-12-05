import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addSpan, baseSpans } from './util';

/**
 * Small JSON Pointer (RFC 6901) colorizer: the leading `/` of each reference
 * token, the token itself as a key (a token of digits as a number) and the
 * `~0`/`~1` escapes.
 *
 * The leading slash is punctuation and stays plain: the base span already gives
 * the document foreground, so no span is emitted for it. The empty pointer `""`
 * and a lone `/` likewise produce no span. Escape sequences take the string
 * colour, matching the generic fence rule (`escape` -> string) and the JSON
 * target, which leaves escapes to the enclosing string.
 */
export const jsonPointerColorizer: SyntaxColorizer = {
  id: 'jsonpointer',
  aliases: ['json-pointer'],
  colorize: colorizeJsonPointer,
};

function colorizeJsonPointer(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);

  for (const line of lines) {
    const text = line.text;
    if (text.length === 0) {
      // The empty pointer `""` is a valid pointer that refers to the whole
      // document, but it has no reference tokens to colour.
      continue;
    }

    let start = text.indexOf('/');
    while (start >= 0) {
      let end = text.indexOf('/', start + 1);
      if (end < 0) {
        end = text.length;
      }
      const token = text.slice(start + 1, end);
      if (token.length > 0) {
        addSpan(
          spans,
          line,
          start + 1,
          end,
          { color: /^\d+$/.test(token) ? 'number' : 'key' },
          10,
        );
        // `~0` and `~1` are the two escapes RFC 6901 defines.
        for (let i = start + 1; i < end - 1; i++) {
          if (text[i] === '~' && (text[i + 1] === '0' || text[i + 1] === '1')) {
            addSpan(spans, line, i, i + 2, { color: 'string' }, 20);
          }
        }
      }
      start = end < text.length ? end : -1;
    }
  }

  return spans;
}
