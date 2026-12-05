import { LineIndex } from './text';

export interface AttributeHit {
  syntax: string;
  /** The attribute text that produced the hit, useful for the inspect command. */
  evidence: string;
}

/**
 * Reads [StringSyntax("...")] attributes attached to the declaration that
 * starts at `definitionOffset`.
 *
 * The C# language server gives us a definition location; this function walks
 * backwards over the attribute and doc-comment lines immediately above it. It
 * deliberately stops at `;`, `{` or `}` so an attribute on a previous member is
 * never attributed to this one.
 */
export function syntaxAttributesNearDefinition(text: string, definitionOffset: number): AttributeHit[] {
  const index = new LineIndex(text);
  const lineNumber = index.lineAtOffset(definitionOffset);
  const line = index.lineAt(lineNumber);

  const block: string[] = [text.slice(line.start, definitionOffset)];

  for (let i = lineNumber - 1; i >= 0 && block.length < 32; i--) {
    const candidate = index.lineAt(i).text;
    const trimmed = candidate.trim();

    if (trimmed.includes(';') || trimmed.includes('}') || trimmed.includes('{')) {
      break;
    }

    block.unshift(candidate);

    if (trimmed.startsWith('using ') || trimmed.startsWith('namespace ')) {
      break;
    }
  }

  return parseStringSyntaxAttributes(block.join('\n'));
}

export function parseStringSyntaxAttributes(block: string): AttributeHit[] {
  const withoutComments = stripComments(block);
  const pattern = /(?<![\w])StringSyntax(?:Attribute)?\s*\(\s*(?:syntax\s*:\s*)?"((?:[^"\\]|\\.)*)"/g;
  const hits: AttributeHit[] = [];

  for (const match of withoutComments.matchAll(pattern)) {
    const matchIndex = match.index ?? 0;
    if (!isInsideAttributeList(withoutComments, matchIndex)) {
      continue;
    }
    hits.push({
      syntax: unescapeString(match[1]),
      evidence: match[0].replace(/\s+/g, ' ').trim(),
    });
  }

  return hits;
}

function isInsideAttributeList(block: string, index: number): boolean {
  let i = index - 1;
  while (i >= 0 && /[\w.:\s]/.test(block[i])) {
    i--;
  }
  return block[i] === '[' || block[i] === ',';
}

function stripComments(value: string): string {
  return value
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

function unescapeString(value: string): string {
  return value.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_match, escape: string) => {
    if (escape.startsWith('u')) {
      return String.fromCharCode(Number.parseInt(escape.slice(1), 16));
    }
    switch (escape) {
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case '0':
        return '\0';
      case '"':
        return '"';
      case '\\':
        return '\\';
      default:
        return escape;
    }
  });
}


