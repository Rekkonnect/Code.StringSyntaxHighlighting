import * as vscode from 'vscode';

export interface ExtensionConfig {
  enabled: boolean;
  /** Canonical syntax ids; empty means every supported syntax. */
  enabledSyntaxes: string[];
  useLanguageServer: boolean;
  honorLangComments: boolean;
  interpolatedStrings: boolean;
  maxLiteralLength: number;
  showSyntaxHint: boolean;
  yamlSchemaStrings: boolean;
  /** Master switch for assumed call-site denotations in host languages. */
  inferFromCallSites: boolean;
  /** Colorize JSON string values whose schema denotes an embedded language. */
  jsonSchemaStrings: boolean;
  /** Colorize TOML string values whose schema denotes an embedded language. */
  tomlSchemaStrings: boolean;
  debug: boolean;
}

export function readConfig(): ExtensionConfig {
  const configuration = vscode.workspace.getConfiguration('stringSyntaxColorizer');
  const configuredSyntaxes = configuration.get<string[]>('enabledSyntaxes') ?? [];
  const enabledSyntaxes = configuredSyntaxes
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

  return {
    enabled: configuration.get<boolean>('enabled', true),
    enabledSyntaxes,
    useLanguageServer: configuration.get<boolean>('useLanguageServer', true),
    honorLangComments: configuration.get<boolean>('honorLangComments', true),
    interpolatedStrings: configuration.get<boolean>('interpolatedStrings', true),
    maxLiteralLength: Math.max(1000, configuration.get<number>('maxLiteralLength', 200000)),
    showSyntaxHint: configuration.get<boolean>('showSyntaxHint', true),
    yamlSchemaStrings: configuration.get<boolean>('yamlSchemaStrings', true),
    inferFromCallSites: configuration.get<boolean>('inferFromCallSites', true),
    jsonSchemaStrings: configuration.get<boolean>('jsonSchemaStrings', true),
    tomlSchemaStrings: configuration.get<boolean>('tomlSchemaStrings', true),
    debug: configuration.get<boolean>('debug', false),
  };
}
