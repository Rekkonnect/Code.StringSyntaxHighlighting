import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addSpan, baseSpans, findUnquotedChar } from './util';

type XmlMode = 'text' | 'tag' | 'comment' | 'cdata' | 'pi' | 'doctype';

/**
 * A small XML colorizer: tags, attribute names/values, comments, CDATA,
 * processing instructions and entities. It does not validate XML.
 */
export const xmlColorizer: SyntaxColorizer = {
  id: 'xml',
  aliases: ['html', 'xhtml'],
  colorize: colorizeXml,
};

function colorizeXml(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let mode: XmlMode = 'text';

  for (const line of lines) {
    const text = line.text;
    let i = 0;

    while (i < text.length) {
      if (mode === 'comment') {
        const close = text.indexOf('-->', i);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'comment', italic: true }, 30);
          break;
        }
        addSpan(spans, line, i, close + 3, { color: 'comment', italic: true }, 30);
        mode = 'text';
        i = close + 3;
        continue;
      }

      if (mode === 'cdata') {
        const close = text.indexOf(']]>', i);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'string' }, 20);
          break;
        }
        addSpan(spans, line, i, close + 3, { color: 'string' }, 20);
        mode = 'text';
        i = close + 3;
        continue;
      }

      if (mode === 'pi') {
        const close = text.indexOf('?>', i);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'muted' }, 10);
          break;
        }
        addSpan(spans, line, i, close + 2, { color: 'muted' }, 10);
        mode = 'text';
        i = close + 2;
        continue;
      }

      if (mode === 'doctype') {
        const close = findUnquotedChar(text, '>', i);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'muted' }, 10);
          break;
        }
        addSpan(spans, line, i, close + 1, { color: 'muted' }, 10);
        mode = 'text';
        i = close + 1;
        continue;
      }

      if (mode === 'tag') {
        const close = findUnquotedChar(text, '>', i);
        const end = close < 0 ? text.length : close;
        styleTagContent(spans, line, i, end);
        if (close < 0) {
          break;
        }
        addSpan(spans, line, close, close + 1, { color: 'muted' }, 5);
        mode = 'text';
        i = close + 1;
        continue;
      }

      const open = text.indexOf('<', i);
      if (open < 0) {
        styleEntities(spans, line, i, text.length);
        break;
      }
      styleEntities(spans, line, i, open);

      if (text.startsWith('<!--', open)) {
        addSpan(spans, line, open, open + 4, { color: 'comment', italic: true }, 30);
        mode = 'comment';
        i = open + 4;
        continue;
      }
      if (text.startsWith('<![CDATA[', open)) {
        addSpan(spans, line, open, open + 9, { color: 'string' }, 20);
        mode = 'cdata';
        i = open + 9;
        continue;
      }
      if (text.startsWith('<?', open)) {
        addSpan(spans, line, open, open + 2, { color: 'muted' }, 10);
        mode = 'pi';
        i = open + 2;
        continue;
      }
      if (text.startsWith('<!', open)) {
        addSpan(spans, line, open, open + 2, { color: 'muted' }, 10);
        mode = 'doctype';
        i = open + 2;
        continue;
      }

      addSpan(spans, line, open, open + 1, { color: 'muted' }, 5);
      let nameStart = open + 1;
      if (text[nameStart] === '/') {
        addSpan(spans, line, nameStart, nameStart + 1, { color: 'muted' }, 5);
        nameStart++;
      }
      const name = /^[A-Za-z_:][\w:.-]*/.exec(text.slice(nameStart));
      if (name) {
        addSpan(spans, line, nameStart, nameStart + name[0].length, { color: 'tag', bold: true }, 10);
        i = nameStart + name[0].length;
      } else {
        i = nameStart;
      }
      mode = 'tag';
    }
  }

  return spans;
}

function styleTagContent(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const text = line.text.slice(from, to);
  const attributes = /([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  for (const match of text.matchAll(attributes)) {
    const start = from + (match.index ?? 0);
    const nameStart = start + match[0].indexOf(match[1]);
    addSpan(spans, line, nameStart, nameStart + match[1].length, { color: 'attribute' }, 15);
    const equals = start + match[0].indexOf('=');
    addSpan(spans, line, equals, equals + 1, { color: 'muted' }, 5);
    const valueStart = start + match[0].indexOf(match[2]);
    addSpan(spans, line, valueStart, valueStart + match[2].length, { color: 'string' }, 20);
    addSpan(spans, line, valueStart, valueStart + 1, { color: 'muted' }, 21);
    addSpan(spans, line, valueStart + match[2].length - 1, valueStart + match[2].length, { color: 'muted' }, 21);
  }

  for (let i = from; i < to; i++) {
    if (line.text[i] === '/' && (i + 1 >= to || line.text[i + 1] === '>')) {
      addSpan(spans, line, i, i + 1, { color: 'muted' }, 5);
    }
  }
}

function styleEntities(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const text = line.text.slice(from, to);
  for (const match of text.matchAll(/&(?:#\d+|#x[\da-fA-F]+|[A-Za-z][\w.-]*);/g)) {
    const start = from + (match.index ?? 0);
    addSpan(spans, line, start, start + match[0].length, { color: 'number' }, 15);
  }
}

