import { ValueDialect } from '../value';

/** The comment syntaxes a host uses, for directive comments. */
export type CommentStyle = 'slash-slash' | 'slash-star' | 'hash';

/** One literal in a host document. */
export interface HostLiteral {
  /** Source offset of the opening delimiter. */
  readonly start: number;
  /** Source offset just past the closing delimiter. */
  readonly end: number;
  /** Source offset of the first content character. */
  readonly contentStart: number;
  /** Source offset just past the last content character. */
  readonly contentEnd: number;
  /**
   * Source offset just past the opening delimiter token, when the opener sits on
   * its own line and the content starts later (heredocs). The hint offset is
   * this value for those forms, so it lands right after the opener.
   */
  readonly openerEnd?: number;
  /** The literal's content, without its delimiters. */
  readonly content: string;
  /** Escape dialect used to decode `content`. */
  readonly dialect: ValueDialect;
  /** Interpolation holes, as absolute source offsets. */
  readonly holes: readonly { start: number; end: number }[];
  /** True for multi-line forms (triple quotes, text blocks, heredocs, templates). */
  readonly multiLine: boolean;
  /** Heredoc identifier, when the literal is a heredoc. */
  readonly heredoc?: string;
  /** Callee name, when the literal is a call argument. */
  readonly callee?: string;
  /** Zero-based argument index, when `callee` is set. */
  readonly argument?: number;
  /** Tag name, when the literal is a tagged template. */
  readonly tag?: string;
}

/** An assumed denotation: a callee, the argument that holds the string, a target. */
export interface CallSiteRule {
  readonly callee: string;
  readonly argument: number;
  readonly target: string;
}

/**
 * A host language adapter.
 *
 * `shipped` keeps a host out of the public registry until its literal finder
 * and call-site table are complete.
 */
export interface HostAdapter {
  /** Canonical host id. */
  readonly id: string;
  /** VS Code language ids this host handles. */
  readonly languageIds: readonly string[];
  /** Grammar id, a key of `grammars/manifest.json`. */
  readonly grammarId: string;
  /** Comment syntaxes that may carry a `language=` directive. */
  readonly commentStyles: readonly CommentStyle[];
  /** Annotation simple names that denote a language, such as `Language`. */
  readonly annotations: readonly string[];
  /** Tagged-template tag names that denote a language. */
  readonly templateTags: readonly string[];
  /** Assumed denotations, applied only when the target's content gate accepts. */
  readonly callSites: readonly CallSiteRule[];
  /** Finds every literal in a host document. */
  readonly findLiterals: (text: string) => HostLiteral[];
  /** False until this host is complete and should be exposed. */
  readonly shipped: boolean;
}
