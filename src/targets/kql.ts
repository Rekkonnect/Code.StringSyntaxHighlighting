import { TreeSitterTarget } from './types';

/**
 * KQL (Kusto Query Language): the tree-sitter Kusto grammar
 * (Willem-J-an/tree-sitter-kusto) and its upstream highlight query, used as
 * shipped.
 *
 * Limit: this grammar does not parse the `take` operator. `StormEvents | take 10`
 * produces ERROR nodes, so only inputs that parse cleanly are highlighted here.
 * The grammar is not modified. The upstream query is weak but usable: it
 * captures keywords, variables, function calls, parameters, strings, numbers,
 * booleans, nulls, comments and types. Its punctuation captures are left
 * unmapped, so they stay plain.
 */
export const kqlTarget: TreeSitterTarget = {
  id: 'kql',
  // KQL is the query language of Azure Data Explorer, formerly the Kusto Query
  // Language, so `kusto` is a real alternative id.
  aliases: ['kusto'],
  grammarId: 'kql',
  highlights: 'kql.highlights.scm',
  captures: {
    comment: { color: 'comment', italic: true },
    keyword: { color: 'keyword', bold: true },
    'keyword.operator': { color: 'keyword' },
    'function.call': { color: 'command' },
    parameter: { color: 'variable' },
    variable: { color: 'variable' },
    string: { color: 'string' },
    number: { color: 'number' },
    boolean: { color: 'boolean' },
    'constant.builtin': { color: 'null' },
    constant: { color: 'keyword' },
    type: { color: 'type' },
  },
  shipped: true,
};
