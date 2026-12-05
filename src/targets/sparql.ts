import { TreeSitterTarget } from './types';

/**
 * SPARQL: the tree-sitter SPARQL grammar (GordianDziwis/tree-sitter-sparql)
 * and a highlight query authored for this target.
 *
 * The upstream grammar ships no query, so `grammars/queries/sparql.highlights.scm`
 * is written here from the grammar's node names: keywords, variables, IRIs,
 * prefixed names, strings, numbers, operators and comments. It is deliberately
 * small: a handful of node captures plus the anonymous punctuation and
 * operator tokens. Anything it does not capture stays plain.
 */
export const sparqlTarget: TreeSitterTarget = {
  id: 'sparql',
  aliases: [],
  grammarId: 'sparql',
  highlights: 'sparql.highlights.scm',
  captures: {
    comment: { color: 'comment', italic: true },
    keyword: { color: 'keyword', bold: true },
    variable: { color: 'variable' },
    iri: { color: 'type' },
    prefixed_name: { color: 'type' },
    string: { color: 'string' },
    number: { color: 'number' },
    boolean: { color: 'boolean' },
    operator: { color: 'keyword' },
    tag: { color: 'attribute' },
  },
  shipped: true,
};
