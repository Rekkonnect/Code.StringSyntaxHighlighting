const aliases: Record<string, string> = {
  md: 'markdown',
  'text/markdown': 'markdown',
  yml: 'yaml',
  tex: 'latex',
  gql: 'graphql',
  ql: 'codeql',
  postgres: 'sql',
  postgresql: 'sql',
  tsql: 'sql',
  xhtml: 'html',
};

/** Short, stable label for the native inlay hint after a raw string delimiter. */
export function syntaxHintLabel(syntax: string | undefined, colorizer: string | undefined): string {
  const raw = (syntax ?? colorizer ?? '').trim().toLowerCase();
  return aliases[raw] ?? raw;
}
