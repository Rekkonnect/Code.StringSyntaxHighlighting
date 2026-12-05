import { TreeSitterTarget } from './types';

/**
 * JSON: the tree-sitter JSON grammar and its upstream highlight query.
 *
 * The grammar is the one the JSON document path reuses; this file only
 * registers the target. `jsonc` is an alias because the vendored grammar parses
 * `//` comments and the query maps them.
 *
 * `null`, `true` and `false` share the query's single `constant.builtin`
 * capture, so all three take the boolean colour. Escape sequences are left
 * unmapped: the enclosing `string` capture already covers them, so nothing is
 * lost by not styling the escape on its own.
 */
export const jsonTarget: TreeSitterTarget = {
  id: 'json',
  aliases: ['jsonc'],
  grammarId: 'json',
  highlights: 'json.highlights.scm',
  captures: {
    'string.special.key': { color: 'key' },
    string: { color: 'string' },
    number: { color: 'number' },
    'constant.builtin': { color: 'boolean' },
    comment: { color: 'comment', italic: true },
  },
  shipped: true,
};
