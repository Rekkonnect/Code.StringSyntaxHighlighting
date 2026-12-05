import { TreeSitterTarget } from './types';
import { markupSpans } from './xamlMarkup';

/**
 * XAML: no grammar of its own. It parses with the `xml` grammar and the
 * `xml.highlights.scm` query, and only the capture mapping is XAML-specific.
 *
 * The query captures an attribute's name as `property`; XAML maps that capture
 * to the attribute colour so `x:Class`, `x:Name`, `Content` and the rest read
 * as attributes rather than as XML properties. `markup` (CharData) stays
 * unmapped because it also covers the whitespace between elements, which must
 * not be painted. Punctuation, entity references and DTD-only captures stay
 * unmapped too: XAML documents do not use them, and the fallback keeps them
 * plain if one appears.
 *
 * Markup extensions are the one part the query cannot colour: the `xml` grammar
 * parses an attribute value as one `AttValue` node, so `{Binding Value}` is a
 * single string and the braces and the inner names are not nodes. The target
 * maps the three markup captures below, and `xamlMarkup.ts` is the one place
 * that runs the sub-tokenizer on those value nodes.
 *
 * The categorical mapping, stated once:
 *
 * | construct | example | color |
 * | --- | --- | --- |
 * | extension name | `Binding`, `StaticResource`, `x:Static` | `command` (function) |
 * | member name before `=` | `Path`, `Mode`, `Source` | `key` |
 * | bare path or value | `Value`, `Items`, `Title`, `TwoWay`, `"Two"`, `42` | `variable` |
 * | punctuation | `{`, `}`, `=`, `,`, `.`, `[`, `]` | unmapped, plain |
 *
 * Rationale: a markup extension is a function call with named arguments, so the
 * name reads like the `command` colour CSS gives a function, the member before
 * `=` reads like the `key` colour CSS gives a property, and a bare path is an
 * identifier expression, the `variable` colour. Punctuation stays plain because
 * the braces and the separators are delimiters, not content.
 */
export const xamlTarget: TreeSitterTarget = {
  id: 'xaml',
  aliases: [],
  grammarId: 'xml',
  highlights: 'xml.highlights.scm',
  captures: {
    tag: { color: 'tag' },
    property: { color: 'attribute' },
    string: { color: 'string' },
    'string.special': { color: 'string' },
    'markup.raw': { color: 'string' },
    comment: { color: 'comment', italic: true },
    operator: { color: 'keyword' },
    keyword: { color: 'keyword', bold: true },
    number: { color: 'number' },
    boolean: { color: 'boolean' },
    type: { color: 'type' },
    'type.builtin': { color: 'type' },
    attribute: { color: 'attribute' },
    'markup.extension': { color: 'command' },
    'markup.key': { color: 'key' },
    'markup.value': { color: 'variable' },
  },
  shipped: true,
  augment: (root) => markupSpans(root, xamlTarget.captures),
};
