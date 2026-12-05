import { csharpTarget } from './csharp';
import { cssTarget } from './css';
import { jsonTarget } from './json';
import { kqlTarget } from './kql';
import { promqlTarget } from './promql';
import { sparqlTarget } from './sparql';
import { TreeSitterTarget } from './types';
import { xamlTarget } from './xaml';
import { xpathTarget } from './xpath';
import { xqueryTarget } from './xquery';

/**
 * Every tree-sitter target. The registry only exposes the shipped ones, so a
 * target that is still being built stays out of the public syntax list.
 */
export const allTargets: readonly TreeSitterTarget[] = [
  csharpTarget,
  cssTarget,
  jsonTarget,
  xpathTarget,
  xqueryTarget,
  xamlTarget,
  sparqlTarget,
  kqlTarget,
  promqlTarget,
];

/** The targets the registry exposes: shipped ones only. */
export const shippedTargets: readonly TreeSitterTarget[] = allTargets.filter((target) => target.shipped);

/** The ids of the shipped targets. */
export const shippedTargetIds: readonly string[] = shippedTargets.map((target) => target.id);
