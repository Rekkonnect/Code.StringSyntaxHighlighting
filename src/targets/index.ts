import { findColorizer } from '../syntaxes';
import { contentGateFor, ContentGate } from './gates';
import { shippedTargets } from './registry';
import { TreeSitterTarget } from './types';

export type { CaptureStyles, TreeSitterTarget } from './types';
export type { ContentGate } from './gates';
export { shippedTargetIds } from './registry';

/** The targets the registry exposes: shipped ones only. */
export const targets: readonly TreeSitterTarget[] = shippedTargets;

/** A target id resolved to what the highlighter can do with it. */
export interface ResolvedTarget {
  /** Canonical id. */
  readonly id: string;
  /** The tree-sitter target, when the id names one. */
  readonly target?: TreeSitterTarget;
  /** True when the id names a hand-written colorizer instead of a target. */
  readonly colorizer: boolean;
  /** Content gate for call-site denotation; undefined means every literal passes. */
  readonly contentGate?: ContentGate;
}

/** Resolves a target id or alias to a shipped target. */
export function findTarget(id: string): TreeSitterTarget | undefined {
  const normalized = id.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  return targets.find(
    (target) =>
      target.id.toLowerCase() === normalized ||
      target.aliases.some((alias) => alias.toLowerCase() === normalized),
  );
}

/**
 * Resolves a denotation name to a canonical syntax id: a shipped target first,
 * then a hand-written colorizer. Undefined when nothing supports the name.
 */
export function findTargetId(name: string): string | undefined {
  const normalized = name.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  return findTarget(normalized)?.id ?? findColorizer(normalized)?.id;
}

/** Resolves a denotation name to a `ResolvedTarget`. */
export function resolveTarget(name: string): ResolvedTarget | undefined {
  const id = findTargetId(name);
  if (!id) {
    return undefined;
  }
  const target = targets.find((candidate) => candidate.id === id);
  const colorizer = findColorizer(id);
  if (!target && !colorizer) {
    return undefined;
  }
  return {
    id,
    target,
    colorizer: !target,
    contentGate: target?.contentGate ?? contentGateFor(id),
  };
}
