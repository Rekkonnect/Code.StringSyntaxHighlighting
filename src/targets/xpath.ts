import { TreeSitterTarget } from './types';

/**
 * XPath: the tree-sitter XPath grammar and a highlight query authored for it.
 *
 * Grammar limits, reproduced with the vendored `xpath.wasm` and not fixed here:
 *
 * - An element name that is also a grammar keyword fails to parse. `/root/child`
 *   and `/a/child` end in an ERROR node because `child` is the axis name, while
 *   `/root/a` and `//book/title` parse cleanly.
 * - A predicate with spaces around `=` fails (`//a[ @id = "1" ]`), while
 *   `//a[@id="1"]` parses cleanly.
 * - `=` is not a token in this grammar, so it cannot be captured. The other
 *   comparison operators (`!=`, `<`, `>`, `<=`, `>=`, `<<`, `>>`), the keyword
 *   operators (`and`, `or`, `div`, `mod`) and the union `|` are hidden the same
 *   way, so XPath's comparison, boolean and union operators produce no nodes.
 * - Multi-line input is a single expression.
 *
 * The query captures the grammar's real node names: `name_test`/`identifier`
 * for element and axis node tests, the `name_test` after `abbrev_foward` for
 * attribute names, `string_literal`, `integer_literal`/`decimal_literal`,
 * `function_call`'s `identifier`, and the anonymous `/`, `//`, `@`, `::`, `[`
 * and `]` tokens. Every capture is mapped.
 *
 * The colours are chosen so that categories which appear together do not share
 * a hue: the palette's `keyword` and `tag` are both blue, so element and axis
 * names take the cyan `key` and the operators the bright-blue `tag`; the
 * palette's `attribute` and `command` are both bright yellow, so functions take
 * the bright-cyan `type` to stay distinct from attribute names.
 */
export const xpathTarget: TreeSitterTarget = {
  id: 'xpath',
  aliases: [],
  grammarId: 'xpath',
  highlights: 'xpath.highlights.scm',
  captures: {
    'xpath.node_test': { color: 'key' },
    'xpath.key.attribute': { color: 'attribute' },
    'xpath.operator.at': { color: 'tag' },
    'xpath.operator.path': { color: 'tag' },
    'xpath.operator.axis': { color: 'tag' },
    'xpath.punctuation.bracket': { color: 'muted' },
    'xpath.string': { color: 'string' },
    'xpath.number': { color: 'number' },
    'xpath.function': { color: 'type' },
  },
  shipped: true,
};
