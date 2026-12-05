import { ContentLine } from '../content';
import { SyntaxSpan } from '../style';
import { SyntaxColorizer } from './types';
import { addSpan, baseSpans, isEscaped } from './util';

type MathDelimiter = '$' | '$$' | '\\(' | '\\[';

/**
 * A small LaTeX colorizer: commands, environments, comments, braces, math
 * segments and macro parameters. It does not parse LaTeX.
 */
export const latexColorizer: SyntaxColorizer = {
  id: 'latex',
  aliases: ['tex'],
  colorize: colorizeLatex,
};

function colorizeLatex(lines: readonly ContentLine[]): SyntaxSpan[] {
  const spans = baseSpans(lines);
  let math: MathDelimiter | null = null;

  for (const line of lines) {
    const text = line.text;
    let i = 0;

    while (i < text.length) {
      if (math) {
        const close = findMathClose(text, i, math);
        if (close < 0) {
          addSpan(spans, line, i, text.length, { color: 'string' }, 20);
          break;
        }
        addSpan(spans, line, i, close, { color: 'string' }, 20);
        addSpan(spans, line, close, close + math.length, { color: 'muted' }, 5);
        i = close + math.length;
        math = null;
        continue;
      }

      const ch = text[i];
      if (ch === '%' && !isEscaped(text, i)) {
        addSpan(spans, line, i, text.length, { color: 'comment', italic: true }, 30);
        break;
      }

      if (ch === '\\') {
        const command = /^\\([A-Za-z@]+|.)/.exec(text.slice(i));
        if (command) {
          const end = i + command[0].length;
          addSpan(spans, line, i, end, { color: 'command', bold: true }, 15);
          let next = end;
          if (text[next] === '*') {
            addSpan(spans, line, next, next + 1, { color: 'command', bold: true }, 15);
            next++;
          }

          if (command[1] === 'begin' || command[1] === 'end') {
            const environment = /^\{([^}]*)\}/.exec(text.slice(next));
            if (environment) {
              addSpan(spans, line, next, next + 1, { color: 'muted' }, 5);
              addSpan(spans, line, next + 1, next + 1 + environment[1].length, { color: 'type', bold: true }, 15);
              addSpan(spans, line, next + environment[0].length - 1, next + environment[0].length, { color: 'muted' }, 5);
              next += environment[0].length;
            }
          }

          if (command[1] === '(' || command[1] === '[') {
            const delimiter: MathDelimiter = command[1] === '(' ? '\\(' : '\\[';
            const close = findMathClose(text, next, delimiter);
            if (close < 0) {
              addSpan(spans, line, next, text.length, { color: 'string' }, 20);
              math = delimiter;
              break;
            }
            addSpan(spans, line, next, close, { color: 'string' }, 20);
            addSpan(spans, line, close, close + 2, { color: 'muted' }, 5);
            next = close + 2;
          }

          i = next;
          continue;
        }
      }

      if (ch === '$' && !isEscaped(text, i)) {
        const delimiter: MathDelimiter = text[i + 1] === '$' ? '$$' : '$';
        const close = findMathClose(text, i + delimiter.length, delimiter);
        addSpan(spans, line, i, i + delimiter.length, { color: 'muted' }, 5);
        if (close < 0) {
          addSpan(spans, line, i + delimiter.length, text.length, { color: 'string' }, 20);
          math = delimiter;
          break;
        }
        addSpan(spans, line, i + delimiter.length, close, { color: 'string' }, 20);
        addSpan(spans, line, close, close + delimiter.length, { color: 'muted' }, 5);
        i = close + delimiter.length;
        continue;
      }

      if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === '&' || ch === '~') {
        addSpan(spans, line, i, i + 1, { color: 'muted' }, 5);
      } else if (ch === '#' && /\d/.test(text[i + 1] ?? '')) {
        addSpan(spans, line, i, i + 2, { color: 'variable' }, 15);
        i += 2;
        continue;
      }

      i++;
    }
  }

  return spans;
}

function findMathClose(text: string, from: number, delimiter: MathDelimiter): number {
  if (delimiter === '$' || delimiter === '$$') {
    for (let i = from; i < text.length; i++) {
      if (text[i] === '$' && !isEscaped(text, i)) {
        if (delimiter === '$$') {
          if (text[i + 1] === '$') {
            return i;
          }
          continue;
        }
        return i;
      }
    }
    return -1;
  }

  const close = delimiter === '\\(' ? '\\)' : '\\]';
  return text.indexOf(close, from);
}



