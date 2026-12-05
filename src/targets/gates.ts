/**
 * Content gates for call-site denotation.
 *
 * A call-site rule is an *assumed* denotation: it only applies when the
 * literal's content looks like the target. The SQL gate is:
 * no interpolated parts, and the first word is one of the listed keywords.
 */

export type ContentGate = (value: string, hasInterpolation: boolean) => boolean;

/** The first words the SQL gate accepts, lower case. */
export const SQL_GATE_KEYWORDS = [
  'select',
  'with',
  'insert',
  'update',
  'delete',
  'create',
  'alter',
  'drop',
  'pragma',
  'merge',
] as const;

/** The SQL content gate from the contracts. */
export function sqlContentGate(value: string, hasInterpolation: boolean): boolean {
  if (hasInterpolation) {
    return false;
  }
  const first = value.trimStart().split(/\s+/, 1)[0]?.toLowerCase() ?? '';
  return (SQL_GATE_KEYWORDS as readonly string[]).includes(first);
}

/**
 * The content gate for a target id, for targets that are hand-written
 * colorizers rather than `TreeSitterTarget`s. Returns undefined when the id has
 * no gate, which means every literal passes.
 */
export function contentGateFor(targetId: string): ContentGate | undefined {
  return targetId === 'sql' ? sqlContentGate : undefined;
}
