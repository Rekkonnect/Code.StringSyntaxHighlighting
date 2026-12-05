/**
 * The small structural surface of web-tree-sitter this extension uses.
 *
 * These are structural types, not the real classes: the runtime wraps the real
 * objects, and tests can supply plain objects with the same shape. That keeps
 * the highlight pipeline testable without a grammar.
 */

/** A zero-based row/column position. Columns are UTF-16 code units. */
export interface Point {
  readonly row: number;
  readonly column: number;
}

/** A node of a parsed tree. `startIndex`/`endIndex` are UTF-16 code units. */
export interface SyntaxNode {
  readonly type: string;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly startPosition: Point;
  readonly endPosition: Point;
  readonly childCount: number;
  readonly children: readonly SyntaxNode[];
  readonly namedChildren: readonly SyntaxNode[];
  readonly isNamed: boolean;
  readonly text: string;
}

/** One capture of a highlight query. */
export interface Capture {
  readonly name: string;
  readonly node: SyntaxNode;
}

/** A compiled highlight query. */
export interface Query {
  readonly captureNames: readonly string[];
  captures(node: SyntaxNode): readonly Capture[];
}
