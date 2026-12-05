import { ContentLine } from '../content';
import { highlightFence, FenceColorizers, prepareFences } from '../fences';
import { getRuntime } from '../treesitter';
import { StyleSpec, SyntaxSpan } from '../style';
import { ColorizerContext, SyntaxColorizer } from './types';
import { codeqlColorizer } from './codeql';
import { graphqlColorizer } from './graphql';
import { jsonPathColorizer } from './jsonpath';
import { jsonPointerColorizer } from './jsonpointer';
import { latexColorizer } from './latex';
import { sqlColorizer } from './sql';
import { tomlColorizer } from './toml';
import { toonColorizer } from './toon';
import { xmlColorizer } from './xml';
import { yamlColorizer } from './yaml';

const base: StyleSpec = { color: 'fg' };

export function parseMarkdown(
  lines: readonly ContentLine[],
  context?: ColorizerContext,
): SyntaxSpan[] {
  const spans: SyntaxSpan[] = [];

  for (const line of lines) {
    if (line.text.length > 0) {
      spans.push({ start: line.sourceStart, end: line.sourceStart + line.text.length, style: base, priority: 0 });
    }
  }

  let startLine = 0;
  const frontMatterEnd = findFrontMatterEnd(lines);
  if (frontMatterEnd > 0) {
    addLine(spans, lines[0], 0, lines[0].text.length, { color: 'muted' }, 50);
    addLine(spans, lines[frontMatterEnd], 0, lines[frontMatterEnd].text.length, { color: 'muted' }, 50);
    spans.push(...yamlColorizer.colorize(lines.slice(1, frontMatterEnd)));
    startLine = frontMatterEnd + 1;
  }

  let inFence: { char: string; length: number; startLine: number } | null = null;
  let inTable = false;
  let inHtmlComment = false;
  let inObsidianComment = false;
  let inMathBlock = false;

  const fenceStarts: number[] = [];
  for (let li = startLine; li < lines.length; li++) {
    const line = lines[li];
    const text = line.text;

    if (inFence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text);
      if (closing && closing[1][0] === inFence.char && closing[1].length >= inFence.length) {
        addLine(spans, line, 0, text.length, { color: 'muted' }, 16);
        fenceStarts.push(inFence.startLine);
        inFence = null;
      } else {
        addLine(spans, line, 0, text.length, { color: 'code', background: 'code' }, 15);
      }
      continue;
    }

    if (inHtmlComment) {
      const close = text.indexOf('-->');
      if (close < 0) {
        addLine(spans, line, 0, text.length, { color: 'comment' }, 30);
        continue;
      }
      addLine(spans, line, 0, close + 3, { color: 'comment' }, 30);
      inHtmlComment = false;
      continue;
    }

    if (inObsidianComment) {
      const close = text.indexOf('%%');
      if (close < 0) {
        addLine(spans, line, 0, text.length, { color: 'comment' }, 30);
        continue;
      }
      addLine(spans, line, 0, close + 2, { color: 'comment' }, 30);
      inObsidianComment = false;
      continue;
    }

    if (inMathBlock) {
      const close = text.indexOf('$$');
      if (close < 0) {
        addLine(spans, line, 0, text.length, { color: 'string' }, 20);
        continue;
      }
      addLine(spans, line, 0, close, { color: 'string' }, 20);
      addLine(spans, line, close, close + 2, { color: 'muted' }, 5);
      inMathBlock = false;
      continue;
    }

    const htmlCommentStart = /^\s*<!--/.exec(text);
    if (htmlCommentStart) {
      const close = text.indexOf('-->', htmlCommentStart[0].length);
      if (close < 0) {
        addLine(spans, line, htmlCommentStart[0].length - 4, text.length, { color: 'comment' }, 30);
        inHtmlComment = true;
      } else {
        addLine(spans, line, htmlCommentStart[0].length - 4, close + 3, { color: 'comment' }, 30);
      }
      continue;
    }

    const obsidianCommentStart = /^\s*%%/.exec(text);
    if (obsidianCommentStart) {
      const start = obsidianCommentStart[0].length - 2;
      const close = text.indexOf('%%', start + 2);
      if (close < 0) {
        addLine(spans, line, start, text.length, { color: 'comment' }, 30);
        inObsidianComment = true;
      } else {
        addLine(spans, line, start, close + 2, { color: 'comment' }, 30);
      }
      continue;
    }

    const mathBlockStart = /^\s*\$\$/.exec(text);
    if (mathBlockStart) {
      const start = mathBlockStart[0].length - 2;
      const close = text.indexOf('$$', start + 2);
      if (close < 0) {
        addLine(spans, line, start, start + 2, { color: 'muted' }, 5);
        addLine(spans, line, start + 2, text.length, { color: 'string' }, 20);
        inMathBlock = true;
      } else {
        addLine(spans, line, start, start + 2, { color: 'muted' }, 5);
        addLine(spans, line, start + 2, close, { color: 'string' }, 20);
        addLine(spans, line, close, close + 2, { color: 'muted' }, 5);
      }
      continue;
    }

    if (text.trim().length === 0) {
      inTable = false;
      continue;
    }

    const container = /^( {0,3})(:{3,}|!{3,})\s*([A-Za-z0-9_-]+)?(.*)$/.exec(text);
    if (container) {
      const markerStart = container[1].length;
      addLine(spans, line, markerStart, markerStart + container[2].length, { color: 'muted' }, 6);
      if (container[3]) {
        addLine(
          spans,
          line,
          markerStart + container[2].length,
          markerStart + container[2].length + container[3].length,
          { color: 'keyword', bold: true },
          12,
        );
      }
      if (container[4]) {
        inline(spans, line, markerStart + container[2].length + (container[3]?.length ?? 0), text.length);
      }
      continue;
    }

    const definitionItem = /^( {0,3}):\s+/.exec(text);
    if (definitionItem) {
      addLine(spans, line, definitionItem[1].length, definitionItem[1].length + 1, { color: 'muted' }, 5);
      inline(spans, line, definitionItem[0].length, text.length);
      continue;
    }

    const footnoteDefinition = /^( {0,3})\[\^([^\]]+)\]:\s*/.exec(text);
    if (footnoteDefinition) {
      const start = footnoteDefinition[1].length;
      const markerEnd = start + 3 + footnoteDefinition[2].length;
      addLine(spans, line, start, markerEnd, { color: 'key' }, 12);
      addLine(spans, line, markerEnd, markerEnd + 1, { color: 'muted' }, 5);
      inline(spans, line, footnoteDefinition[0].length, text.length);
      continue;
    }

    const referenceDefinition = /^( {0,3})\[([^\]^][^\]]*)\]:\s*(\S+)(?:\s+["'(]([^"')]+)["')])?\s*$/.exec(
      text,
    );
    if (referenceDefinition) {
      const labelStart = referenceDefinition[1].length + 1;
      const labelEnd = labelStart + referenceDefinition[2].length;
      addLine(spans, line, labelStart, labelEnd, { color: 'link', underline: true }, 12);
      addLine(spans, line, labelEnd, labelEnd + 2, { color: 'muted' }, 5);
      const urlStart = text.indexOf(referenceDefinition[3], labelEnd + 2);
      if (urlStart >= 0) {
        addLine(spans, line, urlStart, urlStart + referenceDefinition[3].length, { color: 'muted' }, 10);
        if (referenceDefinition[4]) {
          const titleStart = text.indexOf(referenceDefinition[4], urlStart + referenceDefinition[3].length);
          if (titleStart >= 0) {
            addLine(spans, line, titleStart, titleStart + referenceDefinition[4].length, { color: 'string' }, 15);
          }
        }
      }
      continue;
    }

    const fence = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(text);
    if (fence) {
      addLine(spans, line, 0, text.length, { color: 'muted' }, 16);
      inFence = { char: fence[2][0], length: fence[2].length, startLine: li };
      continue;
    }

    // Setext heading: the next line is an underline of = or -.
    if (!isThematicBreak(text) && !isListMarker(text) && li + 1 < lines.length) {
      const next = lines[li + 1].text;
      const underline = /^ {0,3}(=+|-+)[ \t]*$/.exec(next);
      if (underline) {
        const level = underline[1][0] === '=' ? 1 : 2;
        addLine(spans, line, 0, text.length, headingStyle(level), 3);
        addLine(spans, lines[li + 1], 0, next.length, { color: 'muted', bold: false }, 4);
        inline(spans, line, 0, text.length);
        li++;
        continue;
      }
    }

    const heading = /^( {0,3})(#{1,6})(?:[ \t]+|$)/.exec(text);
    if (heading) {
      const level = heading[2].length;
      const markerStart = heading[1].length;
      const markerEnd = markerStart + level;
      let contentStart = heading[0].length;
      let contentEnd = text.length;
      const closing = /[ \t]+(#+)[ \t]*$/.exec(text);
      if (closing && closing.index >= contentStart) {
        contentEnd = closing.index;
        addLine(spans, line, closing.index, text.length, { color: 'muted', bold: false }, 4);
      }
      const headingId = /[ \t]*\{#([^}]+)\}[ \t]*$/.exec(text.slice(contentStart, contentEnd));
      if (headingId) {
        const idStart = contentStart + (headingId.index ?? 0);
        addLine(spans, line, idStart, contentEnd, { color: 'muted' }, 4);
        contentEnd = idStart;
      }
      while (contentEnd > contentStart && (text[contentEnd - 1] === ' ' || text[contentEnd - 1] === '\t')) {
        contentEnd--;
      }
      addLine(spans, line, 0, text.length, headingStyle(level), 3);
      addLine(spans, line, markerStart, markerEnd, { color: 'muted', bold: false }, 4);
      if (contentEnd > contentStart) {
        inline(spans, line, contentStart, contentEnd);
      }
      continue;
    }

    if (isThematicBreak(text)) {
      addLine(spans, line, 0, text.length, { color: 'muted' }, 40);
      continue;
    }

    const quote = /^( {0,3}>[ \t]?)+/.exec(text);
    if (quote) {
      for (let i = 0; i < quote[0].length; i++) {
        if (quote[0][i] === '>') {
          addLine(spans, line, i, i + 1, { color: 'muted' }, 1);
        }
      }
      const restStart = quote[0].length;
      if (restStart < text.length) {
        addLine(spans, line, restStart, text.length, { color: 'muted' }, 1);
        const callout = /^\[!([A-Za-z-]+)\]([+-]?)([ \t]+.*)?$/.exec(text.slice(restStart));
        if (callout) {
          const markerEnd = restStart + 2 + callout[1].length + 1;
          addLine(spans, line, restStart, markerEnd, { color: 'keyword', bold: true }, 12);
          let cursor = markerEnd;
          if (callout[2]) {
            addLine(spans, line, cursor, cursor + 1, { color: 'muted' }, 5);
            cursor++;
          }
          if (callout[3]) {
            addLine(spans, line, cursor, text.length, { color: 'link' }, 12);
            inline(spans, line, cursor, text.length);
          }
        } else {
          inline(spans, line, restStart, text.length);
        }
      }
      continue;
    }

    if (inTable) {
      if (!text.includes('|')) {
        inTable = false;
      } else {
        styleTablePipes(spans, line);
        inline(spans, line, 0, text.length);
        continue;
      }
    }

    if (li + 1 < lines.length && text.includes('|') && isTableDelimiter(lines[li + 1].text)) {
      styleTablePipes(spans, line);
      styleTablePipes(spans, lines[li + 1]);
      inline(spans, line, 0, text.length);
      inTable = true;
      li++;
      continue;
    }

    const item = /^( *)([-+*]|\d{1,9}[.)])([ \t]+)/.exec(text);
    if (item) {
      const markerStart = item[1].length;
      const markerEnd = markerStart + item[2].length;
      addLine(spans, line, markerStart, markerEnd, { color: 'muted' }, 2);
      let contentStart = item[0].length;
      const task = /^\[(.)\](?:[ \t]+|$)/u.exec(text.slice(contentStart));
      if (task) {
        const taskStart = contentStart;
        const taskEnd = contentStart + task[0].trimEnd().length;
        addLine(spans, line, taskStart, taskEnd, { color: 'link', bold: true }, 2);
        contentStart += task[0].length;
      }
      if (contentStart < text.length) {
        inline(spans, line, contentStart, text.length);
      }
      continue;
    }

    if (li === 0 || lines[li - 1].text.trim() === '') {
      const indented = /^( {4}|\t)/.exec(text);
      if (indented) {
        addLine(spans, line, 0, text.length, { color: 'code', background: 'code' }, 15);
        continue;
      }
    }

    inline(spans, line, 0, text.length);
  }

  if (inFence) {
    fenceStarts.push(inFence.startLine);
  }

  for (const start of fenceStarts) {
    addFenceHighlight(spans, lines, start, context);
  }

  return spans;
}

/**
 * Adds the grammar highlights of one fenced block, when the fence's info string
 * named a grammar that could be prepared. A fence that was not prepared — an
 * unknown info string, a grammar that failed to load, a missing query — keeps
 * the plain code style and throws nothing.
 */
function addFenceHighlight(
  spans: SyntaxSpan[],
  lines: readonly ContentLine[],
  startLine: number,
  context?: ColorizerContext,
): void {
  const prepared = context?.fences?.get(startLine);
  const runtime = context?.runtime;
  if (!prepared || !runtime) {
    return;
  }
  spans.push(...highlightFence(lines, prepared, runtime, fenceColorizers()));
}

function headingStyle(level: number): StyleSpec {
  if (level === 1) {
    return { color: 'keyword', bold: true, underline: true };
  }
  if (level === 2) {
    return { color: 'keyword', bold: true };
  }
  return { color: 'fg', bold: true };
}

function isThematicBreak(text: string): boolean {
  return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(text);
}

function isListMarker(text: string): boolean {
  return /^ *(?:[-+*]|\d{1,9}[.)])[ \t]+/.test(text);
}

function isTableDelimiter(text: string): boolean {
  return /^ {0,3}\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/.test(text);
}

function styleTablePipes(spans: SyntaxSpan[], line: ContentLine): void {
  for (let i = 0; i < line.text.length; i++) {
    if (
      (line.text[i] === '|' || line.text[i] === ':') &&
      (i === 0 || line.text[i - 1] !== '\\')
    ) {
      addLine(spans, line, i, i + 1, { color: 'muted' }, 17);
    }
  }
}

function inline(spans: SyntaxSpan[], line: ContentLine, from: number, to: number): void {
  if (to <= from) {
    return;
  }

  const text = line.text;
  const shielded = new Uint8Array(text.length);

  // Code spans and escapes win over every other inline construct.
  let p = from;
  while (p < to) {
    if (text[p] === '`') {
      const run = countRun(text, p, '`');
      const close = findClosingRun(text, p + run, to, '`', run);
      if (close >= 0) {
        addLine(spans, line, p, close + run, { color: 'code', background: 'code' }, 20);
        shield(shielded, p, close + run);
        p = close + run;
        continue;
      }
      p += run;
      continue;
    }

    if (text[p] === '\\' && p + 1 < to) {
      addLine(spans, line, p, p + 2, { color: 'muted' }, 30);
      shield(shielded, p, p + 2);
      p += 2;
      continue;
    }

    p++;
  }

  addHtmlInline(spans, line, from, to, shielded);
  addObsidianInlineComments(spans, line, from, to, shielded);
  addFootnoteReferences(spans, line, from, to, shielded);
  addWikiLinks(spans, line, from, to, shielded);

  // Images and links.
  const inlineLink = /!?\[([^\]\n]*)\]\(\s*([^)\n]*?)\s*\)/g;
  for (const match of text.slice(from, to).matchAll(inlineLink)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    const bang = match[0].startsWith('!') ? 1 : 0;
    const openBracket = start + bang;
    const closeBracket = openBracket + 1 + match[1].length;
    const openParen = closeBracket + 1;
    const closeParen = end - 1;
    const labelStart = openBracket + 1;
    const labelEnd = labelStart + match[1].length;
    let destStart = openParen + 1;
    let destEnd = closeParen;
    while (destStart < destEnd && isInlineSpace(text[destStart])) {
      destStart++;
    }
    while (destEnd > destStart && isInlineSpace(text[destEnd - 1])) {
      destEnd--;
    }

    addLine(spans, line, labelStart, labelEnd, { color: 'link', underline: true }, 12);
    if (destEnd > destStart) {
      addLine(spans, line, destStart, destEnd, { color: 'muted', underline: true }, 10);
    }
    addLine(spans, line, openBracket, openBracket + 1, { color: 'muted' }, 11);
    addLine(spans, line, closeBracket, closeBracket + 1, { color: 'muted' }, 11);
    addLine(spans, line, openParen, openParen + 1, { color: 'muted' }, 11);
    addLine(spans, line, closeParen, closeParen + 1, { color: 'muted' }, 11);
    if (bang) {
      addLine(spans, line, start, start + 1, { color: 'muted' }, 11);
    }
    shield(shielded, start, end);
  }

  const referenceLink = /!?\[([^\]\n]+)\]\[([^\]\n]*)\]/g;
  for (const match of text.slice(from, to).matchAll(referenceLink)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    const bang = match[0].startsWith('!') ? 1 : 0;
    const openBracket = start + bang;
    const closeBracket = openBracket + 1 + match[1].length;
    const openSecond = closeBracket + 1;
    addLine(spans, line, openBracket + 1, closeBracket, { color: 'link', underline: true }, 12);
    addLine(spans, line, openSecond, end, { color: 'muted' }, 11);
    addLine(spans, line, openBracket, openBracket + 1, { color: 'muted' }, 11);
    shield(shielded, start, end);
  }

  const autolink = /<((?:https?|mailto):[^>\s]+|[^<>\s]+@[^<>\s]+)>/g;
  for (const match of text.slice(from, to).matchAll(autolink)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start + 1, end - 1, { color: 'link', underline: true }, 12);
    addLine(spans, line, start, start + 1, { color: 'muted' }, 11);
    addLine(spans, line, end - 1, end, { color: 'muted' }, 11);
    shield(shielded, start, end);
  }

  const bareUrl = /\bhttps?:\/\/[^\s<>"'`]+/g;
  for (const match of text.slice(from, to).matchAll(bareUrl)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'link' }, 10);
    shield(shielded, start, end);
  }

  addInlineMath(spans, line, from, to, shielded);
  addShortcutReferences(spans, line, from, to, shielded);
  addTagsAndReferences(spans, line, from, to, shielded);
  addEmoji(spans, line, from, to, shielded);
  addHighlight(spans, line, from, to, shielded);

  let masked = shieldMask(text, shielded);

  applyEmphasis(
    spans,
    line,
    from,
    to,
    masked,
    shielded,
    /(\*\*\*|___)(?=\S)([^\n]*?\S)\1/g,
    { bold: true, italic: true },
    24,
  );
  applyEmphasis(spans, line, from, to, masked, shielded, /(\*\*)(?=\S)([^\n]*?\S)\1/g, { bold: true }, 21);
  applyEmphasis(spans, line, from, to, masked, shielded, /(__)(?=\S)([^\n]*?\S)\1/g, { bold: true }, 21);
  applyEmphasis(spans, line, from, to, masked, shielded, /~~(?=\S)([^\n]*?\S)~~/g, { strike: true, color: 'muted' }, 23);

  addSuperscriptSubscript(spans, line, from, to, shielded);

  masked = shieldMask(text, shielded);
  applyEmphasis(spans, line, from, to, masked, shielded, /(\*)(?=\S)([^\n]*?\S)\1/g, { italic: true }, 22);
  applyEmphasis(spans, line, from, to, masked, shielded, /(_)(?=\S)([^\n]*?\S)\1/g, { italic: true }, 22);
}

function addHtmlInline(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const text = line.text;
  const slice = text.slice(from, to);

  for (const match of slice.matchAll(/<!--[\s\S]*?-->/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'comment' }, 30);
    shield(shielded, start, end);
  }

  const tagPattern = /<\/?([A-Za-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g;
  for (const match of slice.matchAll(tagPattern)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end) || isAutolinkAt(text, start)) {
      continue;
    }

    const closing = match[0].startsWith('</');
    const nameStart = start + (closing ? 2 : 1);
    const nameEnd = nameStart + match[1].length;
    addLine(spans, line, start, start + 1, { color: 'muted' }, 5);
    if (closing) {
      addLine(spans, line, start + 1, start + 2, { color: 'muted' }, 5);
    }
    addLine(spans, line, nameStart, nameEnd, { color: 'tag' }, 10);

    const greaterThan = end - 1;
    let attributesEnd = greaterThan;
    if (match[3]) {
      attributesEnd--;
      addLine(spans, line, attributesEnd, attributesEnd + 1, { color: 'muted' }, 5);
    }
    styleHtmlAttributes(spans, line, nameEnd, attributesEnd);
    addLine(spans, line, greaterThan, greaterThan + 1, { color: 'muted' }, 5);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/&(?:#\d+|#x[\da-fA-F]+|[A-Za-z][\w.-]*);/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'number' }, 16);
    shield(shielded, start, end);
  }
}

function styleHtmlAttributes(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
): void {
  const slice = line.text.slice(from, to);
  const pattern = /([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of slice.matchAll(pattern)) {
    const start = from + (match.index ?? 0);
    const nameStart = start + match[0].indexOf(match[1]);
    addLine(spans, line, nameStart, nameStart + match[1].length, { color: 'attribute' }, 15);
    const equals = start + match[0].indexOf('=');
    addLine(spans, line, equals, equals + 1, { color: 'muted' }, 5);
    const valueStart = start + match[0].indexOf(match[2]);
    addLine(spans, line, valueStart, valueStart + match[2].length, { color: 'string' }, 20);
    if (match[2].startsWith('"') || match[2].startsWith("'")) {
      addLine(spans, line, valueStart, valueStart + 1, { color: 'muted' }, 21);
      addLine(
        spans,
        line,
        valueStart + match[2].length - 1,
        valueStart + match[2].length,
        { color: 'muted' },
        21,
      );
    }
  }
}

function isAutolinkAt(text: string, start: number): boolean {
  const rest = text.slice(start + 1, start + 100);
  return /^(?:https?:\/\/|mailto:)/i.test(rest) || /^[^<>\s]+@[^<>\s]+>/.test(rest);
}

function addObsidianInlineComments(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);
  for (const match of slice.matchAll(/%%[\s\S]*?%%/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'comment' }, 30);
    shield(shielded, start, end);
  }
}

function addFootnoteReferences(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const text = line.text;
  const slice = text.slice(from, to);

  for (const match of slice.matchAll(/\^\[([^\]\n]+)\]/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, start + 2, { color: 'muted' }, 5);
    addLine(spans, line, start + 2, end - 1, { color: 'link' }, 13);
    addLine(spans, line, end - 1, end, { color: 'muted' }, 5);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/\[\^([^\]\n]+)\]/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, start + 1, { color: 'muted' }, 5);
    addLine(spans, line, start + 1, end - 1, { color: 'key' }, 13);
    addLine(spans, line, end - 1, end, { color: 'muted' }, 5);
    shield(shielded, start, end);
  }
}

function addWikiLinks(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const text = line.text;
  const slice = text.slice(from, to);

  for (const match of slice.matchAll(/!?\[\[([^\]\n]+)\]\]/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }

    const bang = match[0].startsWith('!') ? 1 : 0;
    const innerStart = start + 2 + bang;
    const innerEnd = end - 2;
    addLine(spans, line, start, start + bang, { color: 'muted' }, 5);
    addLine(spans, line, start + bang, innerStart, { color: 'muted' }, 5);
    addLine(spans, line, innerEnd, end, { color: 'muted' }, 5);

    const pipe = text.indexOf('|', innerStart);
    if (pipe >= 0 && pipe < innerEnd) {
      addLine(spans, line, innerStart, pipe, { color: 'link', underline: true }, 13);
      addLine(spans, line, pipe, pipe + 1, { color: 'muted' }, 5);
      addLine(spans, line, pipe + 1, innerEnd, { color: 'link', underline: true }, 13);
    } else {
      addLine(spans, line, innerStart, innerEnd, { color: 'link', underline: true }, 13);
    }
    shield(shielded, start, end);
  }
}

function addInlineMath(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);

  for (const match of slice.matchAll(/\$\$(?=\S)([^\n]*?\S)\$\$/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, start + 2, { color: 'muted' }, 5);
    addLine(spans, line, start + 2, end - 2, { color: 'string' }, 24);
    addLine(spans, line, end - 2, end, { color: 'muted' }, 5);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/\$(?=\S)([^$\n]*?[^\s$])\$/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, start + 1, { color: 'muted' }, 5);
    addLine(spans, line, start + 1, end - 1, { color: 'string' }, 24);
    addLine(spans, line, end - 1, end, { color: 'muted' }, 5);
    shield(shielded, start, end);
  }
}

function addShortcutReferences(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);
  for (const match of slice.matchAll(/(?<!!)\[([^\]\n]+)\](?![\(\[])/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end) || match[1].startsWith('^')) {
      continue;
    }
    addLine(spans, line, start, start + 1, { color: 'muted' }, 5);
    addLine(spans, line, start + 1, end - 1, { color: 'link', underline: true }, 12);
    addLine(spans, line, end - 1, end, { color: 'muted' }, 5);
    shield(shielded, start, end);
  }
}

function addTagsAndReferences(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);

  for (const match of slice.matchAll(/(^|[\s(])#([A-Za-z][\w/-]*)/g)) {
    const start = from + (match.index ?? 0) + match[1].length;
    const end = start + 1 + match[2].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'keyword' }, 14);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/(^|[\s(])#(\d+)\b/g)) {
    const start = from + (match.index ?? 0) + match[1].length;
    const end = start + 1 + match[2].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'link' }, 14);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/(^|[\s(])@([A-Za-z0-9_-]+)/g)) {
    const start = from + (match.index ?? 0) + match[1].length;
    const end = start + 1 + match[2].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'link' }, 14);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/(?:^|\s)\^([A-Za-z0-9-]+)\s*$/g)) {
    const start = from + (match.index ?? 0) + match[0].indexOf('^');
    const end = start + 1 + match[1].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'muted' }, 14);
    shield(shielded, start, end);
  }
}

function addEmoji(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);
  for (const match of slice.matchAll(/(?<!\d):([a-z0-9_+-]+):(?!\d)/gi)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'type' }, 14);
    shield(shielded, start, end);
  }
}

function addHighlight(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);
  for (const match of slice.matchAll(/==(?=\S)([^\n]*?\S)==/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { background: 'highlight', bold: true }, 24);
    shield(shielded, start, end);
  }
}

function addSuperscriptSubscript(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  shielded: Uint8Array,
): void {
  const slice = line.text.slice(from, to);

  for (const match of slice.matchAll(/\^(?=\S)([^\s^]+)\^/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'type' }, 24);
    shield(shielded, start, end);
  }

  for (const match of slice.matchAll(/~(?=\S)([^\s~]+)~/g)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end)) {
      continue;
    }
    addLine(spans, line, start, end, { color: 'type' }, 24);
    shield(shielded, start, end);
  }
}

function applyEmphasis(
  spans: SyntaxSpan[],
  line: ContentLine,
  from: number,
  to: number,
  masked: string,
  shielded: Uint8Array,
  pattern: RegExp,
  style: StyleSpec,
  priority: number,
): void {
  const slice = masked.slice(from, to);
  for (const match of slice.matchAll(pattern)) {
    const start = from + (match.index ?? 0);
    const end = start + match[0].length;
    if (overlaps(shielded, start, end) || start < from || end > to) {
      continue;
    }

    const delimiter =
      match[0].startsWith('***') || match[0].startsWith('___')
        ? match[0].slice(0, 3)
        : match[0][0] === '~'
          ? '~~'
          : match[0].startsWith('**') || match[0].startsWith('__')
            ? match[0].slice(0, 2)
            : match[0][0];

    if (delimiter.includes('_')) {
      const before = start > 0 ? line.text[start - 1] : '';
      const after = end < line.text.length ? line.text[end] : '';
      if (isWordChar(before) || isWordChar(after)) {
        continue;
      }
    }

    if (delimiter[0] === '*' || delimiter[0] === '_') {
      const before = start > 0 ? line.text[start - 1] : '';
      if (before === '*' || before === '_') {
        continue;
      }
    }

    addLine(spans, line, start, end, style, priority);
    addLine(spans, line, start, start + delimiter.length, { color: 'muted' }, priority + 2);
    addLine(spans, line, end - delimiter.length, end, { color: 'muted' }, priority + 2);
    shield(shielded, start, end);
  }
}

function addLine(
  spans: SyntaxSpan[],
  line: ContentLine,
  startColumn: number,
  endColumn: number,
  style: StyleSpec,
  priority: number,
): void {
  const from = Math.max(0, Math.min(startColumn, line.text.length));
  const to = Math.max(from, Math.min(endColumn, line.text.length));
  if (to <= from) {
    return;
  }
  spans.push({
    start: line.sourceStart + from,
    end: line.sourceStart + to,
    style,
    priority,
  });
}

function countRun(text: string, start: number, ch: string): number {
  let i = start;
  while (i < text.length && text[i] === ch) {
    i++;
  }
  return i - start;
}

function findClosingRun(text: string, start: number, limit: number, ch: string, length: number): number {
  let i = start;
  while (i < limit) {
    if (text[i] === ch) {
      const run = countRun(text, i, ch);
      if (run === length) {
        return i;
      }
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

function shield(shielded: Uint8Array, start: number, end: number): void {
  shielded.fill(1, Math.max(0, start), Math.min(shielded.length, end));
}

function overlaps(shielded: Uint8Array, start: number, end: number): boolean {
  const from = Math.max(0, start);
  const to = Math.min(shielded.length, end);
  for (let i = from; i < to; i++) {
    if (shielded[i]) {
      return true;
    }
  }
  return false;
}

function shieldMask(text: string, shielded: Uint8Array): string {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += shielded[i] ? '\u0001' : text[i];
  }
  return result;
}

function isInlineSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t';
}

function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}



export const markdownColorizer: SyntaxColorizer = {
  id: 'markdown',
  aliases: ['md', 'text/markdown'],
  colorize: (lines, context) => parseMarkdown(lines, context),
  prepare: (lines) => prepareMarkdownFences(lines),
};

/**
 * The hand-written colorizers a fence can name, by id and alias. Markdown
 * supplies this to `prepareFences` and `highlightFence` so `src/fences.ts` does
 * not have to import `src/syntaxes/` back (which would be a cycle through this
 * file).
 */
export function fenceColorizers(): FenceColorizers {
  const colorizers = [
    markdownColorizer,
    yamlColorizer,
    tomlColorizer,
    xmlColorizer,
    latexColorizer,
    toonColorizer,
    graphqlColorizer,
    codeqlColorizer,
    sqlColorizer,
    jsonPointerColorizer,
    jsonPathColorizer,
  ];
  const map = new Map<string, (block: readonly ContentLine[]) => SyntaxSpan[]>();
  for (const colorizer of colorizers) {
    const run = (block: readonly ContentLine[]): SyntaxSpan[] => colorizer.colorize(block);
    map.set(colorizer.id, run);
    for (const alias of colorizer.aliases) {
      map.set(alias, run);
    }
  }
  return map;
}

/**
 * Prepares a markdown literal: scans its fenced code blocks, loads the grammars
 * their info strings name, and returns the per-line context the colorizer reads.
 */
async function prepareMarkdownFences(lines: readonly ContentLine[]): Promise<ColorizerContext | undefined> {
  const runtime = await getRuntime();
  const fences = await prepareFences(lines, runtime, fenceColorizers());
  if (fences.size === 0) {
    return undefined;
  }
  return { fences, runtime };
}

function findFrontMatterEnd(lines: readonly ContentLine[]): number {
  if (lines.length < 2 || lines[0].text.trim() !== '---') {
    return -1;
  }
  for (let i = 1; i < lines.length; i++) {
    if (/^(---|\.\.\.)\s*$/.test(lines[i].text)) {
      return i;
    }
  }
  return -1;
}
