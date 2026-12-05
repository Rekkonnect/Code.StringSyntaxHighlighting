import { TreeSitterTarget } from './types';

/**
 * PromQL: the tree-sitter PromQL grammar (MichaHoffmann/tree-sitter-promql) and
 * a highlight query authored for this target.
 *
 * Limit: the grammar defines `and`, `or`, `unless`, `atan2`, `by`, `without`,
 * `on`, `ignoring`, `group_left`, `group_right` and `bool` as regex tokens,
 * so they produce no child node and no query can capture them. They stay plain.
 * The query in `grammars/queries/promql.highlights.scm` is deliberately small:
 * comments, metric and function names, label names and values, strings,
 * numbers, duration units, the string-literal operators, `offset`, and
 * `start()`/`end()`. Punctuation is captured but left unmapped.
 */
export const promqlTarget: TreeSitterTarget = {
  id: 'promql',
  aliases: [],
  grammarId: 'promql',
  highlights: 'promql.highlights.scm',
  captures: {
    comment: { color: 'comment', italic: true },
    metric_name: { color: 'variable' },
    function_name: { color: 'command' },
    label_name: { color: 'attribute' },
    label_value: { color: 'string' },
    string_literal: { color: 'string' },
    float_literal: { color: 'number' },
    number: { color: 'number' },
    operator: { color: 'keyword' },
    keyword: { color: 'keyword', bold: true },
    function: { color: 'command' },
  },
  shipped: true,
};
