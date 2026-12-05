import { codeqlColorizer } from './codeql';
import { graphqlColorizer } from './graphql';
import { jsonPathColorizer } from './jsonpath';
import { jsonPointerColorizer } from './jsonpointer';
import { latexColorizer } from './latex';
import { markdownColorizer } from './markdown';
import { sqlColorizer } from './sql';
import { tomlColorizer } from './toml';
import { toonColorizer } from './toon';
import { SyntaxColorizer } from './types';
import { xmlColorizer } from './xml';
import { yamlColorizer } from './yaml';
import { shippedTargetIds } from '../targets/registry';

const allColorizers: readonly SyntaxColorizer[] = [
  markdownColorizer,
  yamlColorizer,
  tomlColorizer,
  xmlColorizer,
  latexColorizer,
  toonColorizer,
  graphqlColorizer,
  codeqlColorizer,
  sqlColorizer,
  jsonPointerColorizer,
  jsonPathColorizer,
];

/**
 * Every syntax the extension can colorize: the hand-written colorizers plus
 * the tree-sitter targets in `src/targets/`.
 */
export const supportedSyntaxIds: readonly string[] = [
  ...allColorizers.map((colorizer) => colorizer.id),
  ...shippedTargetIds,
];

/** Finds a colorizer by StringSyntax id or alias, case-insensitively. */
export function findColorizer(syntax: string): SyntaxColorizer | undefined {
  const normalized = syntax.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  return allColorizers.find(
    (colorizer) =>
      colorizer.id.toLowerCase() === normalized ||
      colorizer.aliases.some((alias) => alias.toLowerCase() === normalized),
  );
}

export type { SyntaxColorizer, ColorizerContext } from './types';
