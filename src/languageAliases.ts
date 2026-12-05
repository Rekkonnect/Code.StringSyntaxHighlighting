/**
 * The central alias table for language names.
 *
 * A language can be named in many places: a heredoc identifier, a directive
 * comment, an `@Language` annotation, a `[StringSyntax]` attribute, an
 * `enabledSyntaxes` entry, a tagged template tag, or a markdown fence's info
 * string. Every one of them reaches the registries through
 * `normalizeLanguageName`, so case and the common short names behave the same
 * everywhere.
 *
 * The table holds names the colorizers and targets do not already declare as
 * aliases (`src/syntaxes/*.ts` and `src/targets/*.ts`). Each value is a
 * canonical id that exists in one of the registries: a hand-written colorizer,
 * a tree-sitter target, or a grammar listed in `grammars/manifest.json`.
 */

/** Lowercase language names mapped to a canonical id, for names the registries do not declare. */
const aliases: Readonly<Record<string, string>> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  rb: 'ruby',
  kt: 'kotlin',
  rs: 'rust',
  golang: 'go',
  ex: 'elixir',
  exs: 'elixir',
  yml: 'yaml',
  md: 'markdown',
  tex: 'latex',
  gql: 'graphql',
  ql: 'codeql',
  postgres: 'sql',
  postgresql: 'sql',
  tsql: 'sql',
  html: 'xml',
  xhtml: 'xml',
  jsonc: 'json',
  'text/markdown': 'markdown',
};

/** The alias table, lowercase name to canonical id. */
export const languageAliases: ReadonlyMap<string, string> = new Map(Object.entries(aliases));

/**
 * Normalizes a language name: trims it, lowercases it, drops one leading `.`,
 * and resolves a central alias to its canonical id. Returns `undefined` for an
 * empty name.
 */
export function normalizeLanguageName(name: string): string | undefined {
  let value = name.trim().toLowerCase();
  if (value.startsWith('.')) {
    value = value.slice(1);
  }
  if (!value) {
    return undefined;
  }
  return aliases[value] ?? value;
}
