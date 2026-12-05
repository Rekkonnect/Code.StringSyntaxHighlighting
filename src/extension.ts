import * as vscode from 'vscode';
import { TextAnalysis } from './analyze';
import { findTarget } from './context';
import { lexCSharp } from './csharp';
import { ExtensionConfig, readConfig } from './config';
import { AnalysisEngine, hostForDocument, schemaDocumentKindFor } from './engine';
import { syntaxHintLabel } from './hints';
import { hosts as shippedHosts } from './hosts';
import { DefinitionResolver } from './resolver';
import { DecorationRenderer } from './renderer';
import { YamlSchemaSource } from './schemaSource';

/**
 * The language ids a shipped host declares. They are tracked (see `isTracked`)
 * and receive native inlay hints; C# and YAML keep their existing paths.
 */
const hostLanguageIds: readonly string[] = shippedHosts.flatMap((host) => host.languageIds);

export interface ExtensionApi {
  analyzeDocument(document: vscode.TextDocument): Promise<TextAnalysis>;
  getLastAnalysis(uri: vscode.Uri): TextAnalysis | undefined;
  getAppliedRangeCount(uri: vscode.Uri): number | undefined;
  clearCaches(): void;
}

interface DocumentState {
  timer?: ReturnType<typeof setTimeout>;
  generation: number;
  retries: number;
  analysis?: TextAnalysis;
  analyzedVersion?: number;
  appliedRangeCount?: number;
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  const output = vscode.window.createOutputChannel('StringSyntax Colorizer');
  context.subscriptions.push(output);

  let config: ExtensionConfig = readConfig();
  let sessionEnabled = true;
  let log = (message: string): void => {
    if (config.debug) {
      output.appendLine(`[${new Date().toISOString()}] ${message}`);
    }
  };

  const resolver = new DefinitionResolver((message) => log(message));
  const renderer = new DecorationRenderer();
  const schemaSource = new YamlSchemaSource((message) => log(message));
  const engine = new AnalysisEngine(() => config, resolver, log, schemaSource, context.extensionPath);
  const states = new Map<string, DocumentState>();
  const hintsChanged = new vscode.EventEmitter<void>();

  context.subscriptions.push(renderer, hintsChanged);

  const isEnabled = (): boolean => config.enabled && sessionEnabled;

  const stateFor = (document: vscode.TextDocument): DocumentState => {
    const key = document.uri.toString();
    let state = states.get(key);
    if (!state) {
      state = { generation: 0, retries: 0 };
      states.set(key, state);
    }
    return state;
  };

  const visibleEditors = (document: vscode.TextDocument): vscode.TextEditor[] =>
    vscode.window.visibleTextEditors.filter(
      (editor) => editor.document.uri.toString() === document.uri.toString(),
    );

  const isVisible = (document: vscode.TextDocument): boolean => visibleEditors(document).length > 0;

  const isCSharp = (document: vscode.TextDocument): boolean => document.languageId === 'csharp';
  const isTracked = (document: vscode.TextDocument): boolean =>
    document.languageId === 'csharp' ||
    document.languageId === 'yaml' ||
    hostForDocument(document) !== undefined ||
    schemaDocumentKindFor(document) !== undefined;

  const apply = (document: vscode.TextDocument): void => {
    const state = states.get(document.uri.toString());
    if (!state?.analysis || state.analyzedVersion === undefined) {
      return;
    }

    const ranges = state.analysis.literals.flatMap((literal) => literal.spans);
    state.appliedRangeCount = ranges.length;
    for (const editor of visibleEditors(document)) {
      if (editor.document.version === state.analyzedVersion) {
        renderer.apply(editor, ranges);
      }
    }
    hintsChanged.fire();
  };

  const clearTimers = (): void => {
    for (const state of states.values()) {
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = undefined;
      }
      state.generation++;
    }
  };

  const clearVisible = (): void => {
    for (const state of states.values()) {
      state.appliedRangeCount = undefined;
    }
    for (const editor of vscode.window.visibleTextEditors) {
      if (isTracked(editor.document)) {
        renderer.clear(editor);
      }
    }
    hintsChanged.fire();
  };

  context.subscriptions.push(
    vscode.languages.registerInlayHintsProvider(
      [
        { language: 'csharp' },
        { language: 'yaml' },
        // TOML multi-line strings carry the same native hint as host literals.
        { language: 'toml' },
        ...hostLanguageIds.map((language) => ({ language })),
      ],
      {
        onDidChangeInlayHints: hintsChanged.event,
        provideInlayHints(document, range) {
          if (!isEnabled() || !config.showSyntaxHint) {
            return [];
          }
          const inlayHintsEnabled = vscode.workspace
            .getConfiguration('editor', document)
            .get<boolean | string>('inlayHints.enabled', 'on');
          if (inlayHintsEnabled === false || inlayHintsEnabled === 'off') {
            return [];
          }

          const state = states.get(document.uri.toString());
          if (!state?.analysis || state.analyzedVersion !== document.version) {
            return [];
          }

          const hints: vscode.InlayHint[] = [];
          for (const literal of state.analysis.literals) {
            if (literal.hintOffset === undefined || literal.colorizer === undefined) {
              continue;
            }
            const position = document.positionAt(literal.hintOffset);
            if (!range.contains(position)) {
              continue;
            }

            const label = syntaxHintLabel(literal.syntax, literal.colorizer);
            const hint = new vscode.InlayHint(position, label, vscode.InlayHintKind.Type);
            hint.tooltip = `Embedded language: ${label}`;
            hints.push(hint);
          }
          return hints;
        },
      },
    ),
  );

  const schedule = (document: vscode.TextDocument, delay: number): void => {
    if (!isTracked(document) || !isEnabled() || !isVisible(document)) {
      return;
    }

    const state = stateFor(document);
    if (state.timer) {
      clearTimeout(state.timer);
    }
    state.timer = setTimeout(() => {
      state.timer = undefined;
      void run(document);
    }, delay);
  };

  const run = async (document: vscode.TextDocument): Promise<void> => {
    if (!isTracked(document) || !isEnabled() || !isVisible(document)) {
      return;
    }

    const state = stateFor(document);
    const generation = ++state.generation;
    const version = document.version;

    try {
      const analysis = await engine.analyze(document);
      if (generation !== state.generation || document.version !== version) {
        return;
      }

      state.analysis = analysis;
      state.analyzedVersion = version;
      apply(document);

      if (analysis.unresolved.length > 0 && state.retries < 4) {
        const delays = [2000, 5000, 10000, 20000];
        const delay = delays[Math.min(state.retries, delays.length - 1)];
        state.retries++;
        schedule(document, delay);
      } else if (analysis.unresolved.length === 0) {
        state.retries = 0;
      }
    } catch (error) {
      log(`analysis failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    }
  };

  const scheduleVisible = (delay: number, resetRetries: boolean): void => {
    for (const editor of vscode.window.visibleTextEditors) {
      if (!isTracked(editor.document)) {
        continue;
      }
      const state = stateFor(editor.document);
      if (resetRetries) {
        state.retries = 0;
      }
      schedule(editor.document, delay);
    }
  };

  const reconfigure = (): void => {
    config = readConfig();
    log = (message: string): void => {
      if (config.debug) {
        output.appendLine(`[${new Date().toISOString()}] ${message}`);
      }
    };
    resolver.clear();
    clearTimers();
    clearVisible();

    for (const state of states.values()) {
      state.analysis = undefined;
      state.analyzedVersion = undefined;
      state.retries = 0;
    }

    if (isEnabled()) {
      scheduleVisible(0, true);
    }
  };

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (isTracked(document) && isVisible(document)) {
        schedule(document, 150);
      }
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (!isTracked(event.document)) {
        return;
      }
      resolver.invalidate(event.document.uri);
      const state = states.get(event.document.uri.toString());
      if (state) {
        state.analysis = undefined;
        state.analyzedVersion = undefined;
        state.retries = 0;
      }
      hintsChanged.fire();

      schedule(event.document, 250);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (!isTracked(document)) {
        return;
      }
      resolver.clear();
      const state = states.get(document.uri.toString());
      if (state) {
        state.retries = 0;
      }
      schedule(document, 50);
    }),
    vscode.window.onDidChangeVisibleTextEditors(() => {
      for (const editor of vscode.window.visibleTextEditors) {
        if (!isTracked(editor.document)) {
          continue;
        }
        const state = states.get(editor.document.uri.toString());
        if (state?.analysis && state.analyzedVersion === editor.document.version) {
          apply(editor.document);
        } else {
          schedule(editor.document, 100);
        }
      }
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor && isTracked(editor.document)) {
        const state = states.get(editor.document.uri.toString());
        if (state?.analysis && state.analysis.unresolved.length > 0 && state.retries < 4) {
          schedule(editor.document, 500);
        }
        if (!state?.analysis) {
          schedule(editor.document, 100);
        }
      }
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      if (isVisible(document)) {
        return;
      }
      const key = document.uri.toString();
      const state = states.get(key);
      if (state?.timer) {
        clearTimeout(state.timer);
      }
      states.delete(key);
      hintsChanged.fire();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('stringSyntaxColorizer')) {
        reconfigure();
      }
    }),
    vscode.extensions.onDidChange(() => {
      for (const [key, state] of states) {
        if (!state.analysis?.unresolved.length || !isEnabled()) {
          continue;
        }
        const document = vscode.workspace.textDocuments.find((candidate) => candidate.uri.toString() === key);
        if (document && isVisible(document)) {
          state.retries = 0;
          schedule(document, 100);
        }
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('stringSyntaxColorizer.toggle', () => {
      sessionEnabled = !sessionEnabled;
      if (!sessionEnabled) {
        clearTimers();
        clearVisible();
        void vscode.window.showInformationMessage('StringSyntax Colorizer: highlighting off for this session.');
      } else {
        reconfigure();
        void vscode.window.showInformationMessage('StringSyntax Colorizer: highlighting on.');
      }
    }),
    vscode.commands.registerCommand('stringSyntaxColorizer.refresh', () => {
      resolver.clear();
      schemaSource.clear();
      clearTimers();
      for (const state of states.values()) {
        state.analysis = undefined;
        state.analyzedVersion = undefined;
        state.retries = 0;
      }
      hintsChanged.fire();

      applyAllVisible();
      scheduleVisible(0, true);
    }),
    vscode.commands.registerCommand('stringSyntaxColorizer.clearCache', () => {
      resolver.clear();
      schemaSource.clear();
      void vscode.window.showInformationMessage('StringSyntax Colorizer: resolution cache cleared.');
    }),
    vscode.commands.registerCommand('stringSyntaxColorizer.inspectAtCursor', () => inspectAtCursor()),
  );

  const inspectAtCursor = async (): Promise<void> => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isTracked(editor.document)) {
      void vscode.window.showInformationMessage('StringSyntax Colorizer: open a supported file first.');
      return;
    }

    const document = editor.document;
    const text = document.getText();
    const offset = document.offsetAt(editor.selection.active);
    const analysis = await ensureAnalysis(document);
    const entry = analysis.literals.find(
      (candidate) => candidate.literal.start <= offset && offset <= candidate.literal.end,
    );

    if (!entry) {
      if (!isCSharp(document)) {
        void vscode.window.showInformationMessage(
          'StringSyntax Colorizer: no analyzed string literal at the cursor.',
        );
        return;
      }

      const lexed = lexCSharp(text);
      const literal = lexed.strings.find((candidate) => candidate.start <= offset && offset <= candidate.end);
      if (!literal) {
        void vscode.window.showInformationMessage('StringSyntax Colorizer: no string literal at the cursor.');
        return;
      }

      const target = findTarget(text, lexed.tokens, literal, {
        honorLangComments: config.honorLangComments,
      });
      const detail = target
        ? `Target ${target.kind} ${target.name ?? target.syntax ?? ''}, but it was not analyzed.`
        : 'The literal is not directly assigned to a symbol (positional argument, return value, collection element, or concatenation).';
      void vscode.window.showInformationMessage(`StringSyntax Colorizer: not highlighted. ${detail}`);
      return;
    }

    const reason = describeReason(entry.reason);
    const literalRange = `${document.positionAt(entry.literal.start).line + 1}:${
      document.positionAt(entry.literal.start).character + 1
    }`;
    const items: vscode.QuickPickItem[] = [
      {
        label: '$(symbol-property) Target',
        description: `${entry.target.kind} ${entry.target.name ?? ''}${
          entry.target.containerHint ? ` in ${entry.target.containerHint}` : ''
        }`.trim(),
      },
      {
        label: '$(file-code) Definition',
        description: entry.definition ?? 'not resolved',
      },
      {
        label: '$(symbol-constant) StringSyntax',
        description: entry.syntax
          ? `${entry.syntax}${entry.colorizer ? ` → ${entry.colorizer}` : ''}`
          : 'none',
      },
      {
        label: '$(check) Result',
        description: entry.spans.length > 0 ? `${reason} (${entry.spans.length} styled range(s))` : reason,
      },
      {
        label: '$(symbol-string) Literal',
        description: `${entry.literal.end - entry.literal.start} characters at ${literalRange}`,
      },
    ];

    if (isCSharp(document)) {
      const lexed = lexCSharp(text);
      const literal = lexed.strings.find((candidate) => candidate.start === entry.literal.start);
      if (literal) {
        items[4] = {
          label: '$(symbol-string) Literal',
          description: `${literal.kind}${literal.interpolated ? ' interpolated' : ''}, ${
            literal.contentEnd - literal.contentStart
          } characters at ${literalRange}`,
        };
      }
    }

    if (analysis.unresolved.includes(entry.target.name ?? '')) {
      items.push({
        label: '$(warning) Language server',
        description: 'Definition not found; the C# language server may still be loading. Run Refresh.',
      });
    }

    await vscode.window.showQuickPick(items, {
      title: 'StringSyntax Colorizer',
      placeHolder: 'Why is this literal highlighted (or not)?',
      matchOnDescription: true,
    });
  };

  const ensureAnalysis = async (document: vscode.TextDocument): Promise<TextAnalysis> => {
    const state = stateFor(document);
    if (state.analysis && state.analyzedVersion === document.version) {
      return state.analysis;
    }
    const analysis = await engine.analyze(document);
    state.analysis = analysis;
    state.analyzedVersion = document.version;
    return analysis;
  };

  const applyAllVisible = (): void => {
    for (const editor of vscode.window.visibleTextEditors) {
      if (isTracked(editor.document)) {
        apply(editor.document);
      }
    }
  };

  log('activated');
  scheduleVisible(150, true);

  const api: ExtensionApi = {
    analyzeDocument: (document) => engine.analyze(document),
    getLastAnalysis: (uri) => states.get(uri.toString())?.analysis,
    getAppliedRangeCount: (uri) => states.get(uri.toString())?.appliedRangeCount,
    clearCaches: () => {
      resolver.clear();
      schemaSource.clear();
    },
  };

  return api;
}

export function deactivate(): void {
  // Disposables registered in the extension context handle cleanup.
}

function describeReason(reason: string): string {
  switch (reason) {
    case 'lang-comment':
      return 'Highlighted via /*lang=...*/';
    case 'attribute':
      return 'Highlighted via StringSyntax';
    case 'schema':
      return 'Highlighted via the document schema (contentMediaType or format)';
    case 'comment-directive':
      return 'Highlighted via a language=/lang= directive comment in the host language';
    case 'annotation':
      return 'Highlighted via a @Language("...") annotation in the host language';
    case 'tagged-template':
      return 'Highlighted via a tagged template literal';
    case 'heredoc':
      return 'Highlighted via a heredoc identifier';
    case 'call-site':
      return 'Highlighted via an assumed call-site rule (stringSyntaxColorizer.inferFromCallSites)';
    case 'no-syntax-attribute':
      return 'The target has no StringSyntax attribute';
    case 'no-definition':
      return 'The target definition was not found';
    case 'unsupported-syntax':
      return 'The StringSyntax value has no supported colorizer';
    case 'disabled-syntax':
      return 'The syntax is disabled in stringSyntaxColorizer.enabledSyntaxes';
    case 'too-long':
      return 'Skipped: the literal is longer than maxLiteralLength';
    case 'interpolated-disabled':
      return 'Skipped: interpolated string highlighting is disabled';
    default:
      return reason;
  }
}



