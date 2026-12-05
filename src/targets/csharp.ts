import { StyleSpec } from '../style';
import { TreeSitterTarget } from './types';

/**
 * C#: the tree-sitter C# grammar (tree-sitter/tree-sitter-c-sharp, MIT) and its
 * highlight query, copied unchanged into `grammars/queries/csharp.highlights.scm`.
 *
 * Named by `csharp`, `cs`, `C#` or `c-sharp`, in any case: a `[StringSyntax]`
 * id, a markdown fence info string, or an `enabledSyntaxes` entry.
 *
 * Limit: highlighting only. The grammar gives syntax, not semantics, so a
 * method is coloured as a function by its declaration shape, and no name is
 * resolved across files or overloads.
 */
/** The command style, shared by the function and constructor captures. */
const commandStyle: StyleSpec = { color: 'command' };

export const csharpTarget: TreeSitterTarget = {
  id: 'csharp',
  aliases: ['cs', 'c#', 'c-sharp'],
  grammarId: 'csharp',
  highlights: 'csharp.highlights.scm',
  captures: {
    comment: { color: 'comment', italic: true },
    keyword: { color: 'keyword' },
    type: { color: 'type' },
    'type.builtin': { color: 'keyword' },
    module: { color: 'type' },
    function: { color: 'command' },
    // A typed constant: an object literal under the key `constructor` loses its StyleSpec contextual type.
    'constructor': commandStyle,
    variable: { color: 'variable' },
    'variable.parameter': { color: 'variable', italic: true },
    'property.definition': { color: 'key' },
    attribute: { color: 'attribute' },
    number: { color: 'number' },
    string: { color: 'string' },
    'string.escape': { color: 'keyword' },
    'constant.builtin': { color: 'boolean' },
    operator: { color: 'muted' },
  },
  shipped: true,
};
