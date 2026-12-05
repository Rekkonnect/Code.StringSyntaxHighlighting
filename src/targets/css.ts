import { TreeSitterTarget } from './types';

/** CSS: the tree-sitter CSS grammar and its upstream highlight query. */
export const cssTarget: TreeSitterTarget = {
  id: 'css',
  aliases: [],
  grammarId: 'css',
  highlights: 'css.highlights.scm',
  captures: {
    comment: { color: 'comment', italic: true },
    tag: { color: 'tag' },
    operator: { color: 'keyword' },
    string: { color: 'string' },
    'string.special': { color: 'number' },
    variable: { color: 'variable' },
    property: { color: 'key' },
    attribute: { color: 'attribute' },
    function: { color: 'command' },
    keyword: { color: 'keyword', bold: true },
    number: { color: 'number' },
    type: { color: 'type' },
  },
  shipped: true,
};
