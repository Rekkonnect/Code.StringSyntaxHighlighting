import { ContentLine } from '../content';
import { FenceContext } from '../fences';
import { TreeSitterRuntime } from '../treesitter';
import { SyntaxSpan } from '../style';

/**
 * A pure, line-oriented colorizer for one embedded syntax. It only needs the
 * logical lines of the literal; it never touches Roslyn, the workspace or the
 * editor.
 */
export interface SyntaxColorizer {
  /** Canonical syntax id, matched case-insensitively. */
  readonly id: string;
  /** Additional StringSyntax identifiers for the same syntax. */
  readonly aliases: readonly string[];
  colorize(lines: readonly ContentLine[], context?: ColorizerContext): SyntaxSpan[];
  /**
   * Prepares one call before `colorize` runs, for a colorizer whose syntax
   * needs work that cannot be done synchronously: tree-sitter grammars, for
   * example, load asynchronously.
   *
   * The returned context is passed back to `colorize`. Markdown uses it to
   * hand each fenced block the grammar its info string names. A colorizer that
   * has no async preparation simply omits this method.
   */
  prepare?(lines: readonly ContentLine[]): Promise<ColorizerContext | undefined>;
}

/**
 * What one `colorize` call knows before it runs.
 *
 * A colorizer that needs asynchronous work first — tree-sitter grammars load
 * asynchronously, for example — is prepared once per call and reads the result
 * here. A colorizer that does not need preparation is simply not prepared and
 * ignores the context.
 */
export interface ColorizerContext {
  /**
   * Fenced blocks whose grammar was prepared, keyed by the opening line's
   * zero-based index. Markdown uses it to give each fenced block the grammar
   * its info string names.
   */
  readonly fences?: FenceContext;
  /** The runtime the prepared grammars were loaded through. */
  readonly runtime?: TreeSitterRuntime;
}
