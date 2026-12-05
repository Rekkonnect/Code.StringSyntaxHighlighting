import { TreeSitterTarget } from './types';

/**
 * XQuery: the tree-sitter XQuery grammar and a highlight query authored for it.
 *
 * Grammar limits, reproduced with the vendored `xquery.wasm` and not fixed here:
 *
 * - `module namespace ...` does not parse (the module_declaration becomes an
 *   ERROR node); `declare namespace ...` parses.
 * - the `namespace` axis does not parse.
 * - the arrow operator `=>` does not parse.
 * - a type expression alone does not parse; it parses only inside a declaration.
 * - a comment alone is not a program; nested comments do not parse.
 *
 * The query is deliberately small: it captures the grammar's real node names
 * for comments, strings, numbers, variable names, function names, type names,
 * element and tag names, direct attribute names, the anonymous keyword and
 * operator tokens, and the braces of an enclosed expression. Each capture is
 * mapped; the colours are chosen so that no two categories that appear
 * together share a hue (the palette's `keyword` and `tag` are both blue, and
 * `attribute` and `command` are both bright yellow, so element names take the
 * cyan `key` and operators the bright-blue `tag`).
 */
export const xqueryTarget: TreeSitterTarget = {
  id: 'xquery',
  aliases: [],
  grammarId: 'xquery',
  highlights: 'xquery.highlights.scm',
  captures: {
    comment: { color: 'comment', italic: true },
    string: { color: 'string' },
    'string.special': { color: 'string' },
    number: { color: 'number' },
    'variable.name': { color: 'variable' },
    'function.name': { color: 'command' },
    'element.name': { color: 'key' },
    'attribute.name': { color: 'attribute' },
    'type.name': { color: 'type' },
    keyword: { color: 'keyword', bold: true },
    operator: { color: 'tag' },
    punctuation: { color: 'muted' },
  },
  shipped: true,
};
