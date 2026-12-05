import { StyleSpec } from '../style';

/** Capture name to style. Captures absent here stay plain. */
export type CaptureStyles = Readonly<Record<string, StyleSpec>>;

/**
 * An embedded target: a tree-sitter grammar, its highlight query and the
 * capture-to-style mapping.
 *
 * `shipped` keeps a target out of the public registry until it is complete.
 */
export interface TreeSitterTarget {
  /** Canonical target id, matched case-insensitively. */
  readonly id: string;
  /** Additional ids that denote this target. */
  readonly aliases: readonly string[];
  /** Grammar id, a key of `grammars/manifest.json`. */
  readonly grammarId: string;
  /** Highlight query file, relative to `grammars/queries/`. */
  readonly highlights: string;
  /** Capture name to style. Captures without an entry stay plain. */
  readonly captures: CaptureStyles;
  /** False until this target is complete and should be exposed. */
  readonly shipped: boolean;
  /**
   * Content gate for call-site denotation: a literal is only denoted when the
   * gate accepts it. Absent means every literal passes.
   */
  readonly contentGate?: (value: string, hasInterpolation: boolean) => boolean;
  /**
   * An extra pass over the parsed tree, run after the highlight query. The
   * `xml` grammar parses an attribute value as one node, so the XAML target
   * uses this for markup extensions, which the query cannot reach. Absent means
   * the query alone colours the value.
   */
  readonly augment?: (root: import('../treesitter').SyntaxNode) => readonly import('../highlight').AugmentSpan[];
}
