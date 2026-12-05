import { normalizeLanguageName } from './languageAliases';
import { findColorizer } from './syntaxes';
import { resolveTarget } from './targets';

/**
 * The syntax ids the user enabled, resolved to canonical ids. A name may be a
 * hand-written colorizer or a tree-sitter target, by id or alias. Names that are
 * neither are ignored. The checks compare canonical ids, so an alias such as
 * `gql` or `html` restricts the syntax it names.
 */
export function normalizeEnabledSyntaxes(values: readonly string[]): Set<string> {
  const result = new Set<string>();
  for (const value of values) {
    const normalized = normalizeLanguageName(value);
    if (!normalized) {
      continue;
    }
    const colorizer = findColorizer(normalized);
    if (colorizer) {
      result.add(colorizer.id);
      continue;
    }
    const target = resolveTarget(normalized)?.target;
    if (target) {
      result.add(target.id);
    }
  }
  return result;
}

/**
 * True when a syntax may be colorized: the list is not restricted, or the
 * canonical id is in it. An empty `enabledSyntaxes` setting restricts nothing.
 */
export function isSyntaxEnabled(
  canonicalId: string,
  enabled: ReadonlySet<string>,
  restrict: boolean,
): boolean {
  return !restrict || enabled.has(canonicalId);
}