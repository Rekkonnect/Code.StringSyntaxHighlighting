import * as path from 'node:path';
import * as vscode from 'vscode';
import { analyzeText, TextAnalysis } from './analyze';
import { ExtensionConfig } from './config';
import { analyzeHostText } from './denotation';
import { planDocumentSchemas, schemaDocumentKindForFile, SchemaDocumentKind } from './documentSchemas';
import { findHostByLanguageId, HostAdapter } from './hosts';
import { analyzeJsonText } from './jsonDocument';
import { DefinitionResolver } from './resolver';
import { YamlSchemaSource } from './schemaSource';
import { loadRuntime, TreeSitterRuntime } from './treesitter';
import { analyzeTomlText } from './tomlDocument';
import { analyzeYamlText } from './yamlAnalyze';

/**
 * A host whose language VS Code does not ship (Kotlin) opens as `plaintext`, so
 * the language id alone cannot route it. The file extension is unambiguous for
 * these hosts, so the engine falls back to it.
 */
const hostLanguageIdByExtension: Readonly<Record<string, string>> = {
  '.java': 'java',
  '.kt': 'kotlin',
  '.py': 'python',
  '.rb': 'ruby',
  '.js': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.go': 'go',
  '.rs': 'rust',
  '.ex': 'elixir',
  '.exs': 'elixir',
};

/**
 * The shipped host a document belongs to: by language id first, then by file
 * extension. The extension fallback covers hosts whose language VS Code does
 * not register.
 */
export function hostForDocument(document: vscode.TextDocument): HostAdapter | undefined {
  const byLanguageId = findHostByLanguageId(document.languageId);
  if (byLanguageId) {
    return byLanguageId;
  }
  const languageId = hostLanguageIdByExtension[path.extname(document.uri.fsPath).toLowerCase()];
  return languageId ? findHostByLanguageId(languageId) : undefined;
}

/**
 * The schema-document kind a document belongs to: by language id first, then by
 * file extension, the same fallback the host lookup uses. JSON, JSONC and TOML
 * have their own language ids, so the extension only matters for a document VS
 * Code has not assigned one to.
 */
export function schemaDocumentKindFor(document: vscode.TextDocument): SchemaDocumentKind | undefined {
  return schemaDocumentKindForFile(document.languageId, document.uri.fsPath);
}

/**
 * The workspace settings the document pipelines read. `json.schemas` and
 * `evenBetterToml.schema.associations` are other extensions' settings, so they
 * are read as raw values and interpreted by the pure association functions.
 */
function documentSchemaSettings(document: vscode.TextDocument, kind: SchemaDocumentKind): unknown {
  return kind === 'json'
    ? vscode.workspace.getConfiguration('json', document.uri).get<unknown>('schemas')
    : vscode.workspace.getConfiguration('evenBetterToml.schema', document.uri).get<unknown>('associations');
}

export class AnalysisEngine {
  /**
   * The tree-sitter runtime for host documents, rooted at the extension folder
   * so it finds the vendored binding and the grammars. Loaded once.
   */
  private runtime?: Promise<TreeSitterRuntime>;

  constructor(
    private readonly config: () => ExtensionConfig,
    private readonly resolver: DefinitionResolver,
    private readonly log: (message: string) => void,
    private readonly schemas: YamlSchemaSource,
    /** Folder that holds `vendor/` and `grammars/`; the extension folder. */
    private readonly extensionPath: string,
  ) {}

  async analyze(document: vscode.TextDocument): Promise<TextAnalysis> {
    const host = hostForDocument(document);
    if (host) {
      return this.analyzeHost(document, host);
    }
    if (document.languageId === 'yaml') {
      return this.analyzeYaml(document);
    }
    const documentKind = schemaDocumentKindFor(document);
    if (documentKind) {
      return this.analyzeSchemaDocument(document, documentKind);
    }
    return this.analyzeCSharp(document);
  }

  private async analyzeCSharp(document: vscode.TextDocument): Promise<TextAnalysis> {
    const config = this.config();
    const started = Date.now();

    const analysis = await analyzeText(document.getText(), {
      enabledSyntaxes: config.enabledSyntaxes,
      honorLangComments: config.honorLangComments,
      interpolatedStrings: config.interpolatedStrings,
      maxLiteralLength: config.maxLiteralLength,
      resolve: config.useLanguageServer
        ? (target) => this.resolver.resolve(document, target)
        : async () => ({ syntaxes: [] }),
      // A `[StringSyntax]` id can name a shipped tree-sitter target, so the C#
      // path needs the same runtime the host path loads.
      runtime: await this.runtimeForExtension(),
    });

    this.logSummary(document, analysis, started);
    return analysis;
  }

  private async analyzeHost(document: vscode.TextDocument, host: HostAdapter): Promise<TextAnalysis> {
    const config = this.config();
    const started = Date.now();

    const analysis = await analyzeHostText(document.getText(), {
      host,
      enabledSyntaxes: config.enabledSyntaxes,
      inferFromCallSites: config.inferFromCallSites,
      maxLiteralLength: config.maxLiteralLength,
      runtime: await this.runtimeForExtension(),
    });

    this.logSummary(document, analysis, started);
    return analysis;
  }

  /**
   * Highlights the string values of a JSON or TOML document that its associated
   * schema denotes as an embedded language. The association is read from the
   * public inputs (the document's own reference and the editor setting); the
   * schemas are then loaded, and an association that fails to load leaves the
   * document plain instead of throwing.
   */
  private async analyzeSchemaDocument(
    document: vscode.TextDocument,
    kind: SchemaDocumentKind,
  ): Promise<TextAnalysis> {
    const config = this.config();
    const empty: TextAnalysis = { literals: [], unresolved: [], candidateCount: 0 };
    const text = document.getText();
    const plan = planDocumentSchemas({
      kind,
      text,
      filePath: document.uri.fsPath,
      workspaceFolder: vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath,
      enabled: kind === 'json' ? config.jsonSchemaStrings : config.tomlSchemaStrings,
      settings: documentSchemaSettings(document, kind),
    });
    if (plan.status === 'disabled' || plan.uris.length === 0) {
      return empty;
    }

    const started = Date.now();
    const schemas = await this.schemas.loadAll(plan.uris);
    if (schemas.length === 0) {
      // Every association failed to load. With no schema root nothing can be
      // denoted, so skip parsing the document.
      return empty;
    }
    const options = {
      enabledSyntaxes: config.enabledSyntaxes,
      maxLiteralLength: config.maxLiteralLength,
      schemas,
      runtime: await this.runtimeForExtension(),
    };
    const analysis =
      kind === 'json' ? await analyzeJsonText(text, options) : await analyzeTomlText(text, options);

    this.logSummary(document, analysis, started);
    return analysis;
  }

  private runtimeForExtension(): Promise<TreeSitterRuntime> {
    this.runtime ??= loadRuntime({ root: this.extensionPath, logger: this.log });
    return this.runtime;
  }

  private async analyzeYaml(document: vscode.TextDocument): Promise<TextAnalysis> {
    const config = this.config();
    const started = Date.now();
    const empty: TextAnalysis = { literals: [], unresolved: [], candidateCount: 0 };
    if (!config.yamlSchemaStrings) {
      return empty;
    }

    const lookup = await this.schemas.schemasFor(document);
    if (lookup.status === 'unavailable') {
      // The language server may still be starting; the caller retries.
      this.log(`${vscode.workspace.asRelativePath(document.uri, false)}: schema lookup failed: ${lookup.error}`);
      return { ...empty, unresolved: ['yaml-schema'] };
    }

    const analysis = analyzeYamlText(document.getText(), {
      enabledSyntaxes: config.enabledSyntaxes,
      maxLiteralLength: config.maxLiteralLength,
      schemas: lookup.schemas,
    });

    this.logSummary(document, analysis, started);
    return analysis;
  }

  private logSummary(document: vscode.TextDocument, analysis: TextAnalysis, started: number): void {
    const highlighted = analysis.literals.filter((item) => item.spans.length > 0).length;
    this.log(
      `${vscode.workspace.asRelativePath(document.uri, false)}: ` +
        `${analysis.literals.length} annotated literal(s), ${highlighted} highlighted, ` +
        `${analysis.unresolved.length} unresolved, ${Date.now() - started}ms`,
    );
  }
}
