import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { loadManifest, manifestEntry, GrammarManifestEntry } from './manifest';
import { Capture, Query, SyntaxNode } from './types';

/** The vendored web-tree-sitter directory, relative to the repository root. */
export const VENDOR_DIR = path.join('vendor', 'web-tree-sitter');

/** The two files the extension places in the vendor directory. */
export const RUNTIME_FILES = ['web-tree-sitter.cjs', 'web-tree-sitter.wasm'] as const;

/** A grammar loaded from `grammars/<file>`. */
export interface Grammar {
  readonly id: string;
  /** The underlying web-tree-sitter `Language`. */
  readonly language: unknown;
}

/**
 * The tree-sitter runtime: the vendored binding plus the grammars it can load.
 *
 * A runtime that cannot load is still returned, with `ready: false` and an
 * `error` that explains what is missing. Hosts and targets then report
 * themselves as unsupported instead of crashing the extension.
 */
export interface TreeSitterRuntime {
  /** True when the vendored binding and the grammar manifest both loaded. */
  readonly ready: boolean;
  /** Why the runtime is not usable; undefined when `ready`. */
  readonly error: string | undefined;
  /** Repository root the runtime was loaded from. */
  readonly root: string;
  /** Grammar ids that were requested and could not be loaded. */
  readonly failed: ReadonlySet<string>;
  /** Loads a grammar by manifest id, caching successes. Never throws. */
  loadGrammar(id: string): Promise<Grammar | undefined>;
  /** The cached grammar for `id`, if it loaded successfully. */
  grammar(id: string): Grammar | undefined;
  /** Parses `text` with a grammar. Undefined when the grammar is unavailable. */
  parse(grammar: Grammar, text: string): SyntaxNode | undefined;
  /** Compiles a highlight query for a grammar. */
  compileQuery(grammar: Grammar, source: string): Query | undefined;
  /** Runs a compiled query over a node, in document order. */
  runQuery(query: Query, node: SyntaxNode): readonly Capture[];
}

export interface RuntimeOptions {
  /** Repository root. Defaults to the directory that holds `package.json`. */
  readonly root?: string;
  /** Receives a human-readable message for every grammar that fails to load. */
  readonly logger?: (message: string) => void;
  /** Loads the vendored CommonJS binding. Injectable for tests. */
  readonly requireModule?: (file: string) => unknown;
}

interface ParserInstance {
  setLanguage(language: unknown): unknown;
  parse(text: string): { rootNode: SyntaxNode };
}

interface QueryInstance {
  readonly captureNames: readonly string[];
  captures(node: SyntaxNode): readonly Capture[];
}

interface RuntimeApi {
  readonly Parser: new () => ParserInstance;
  readonly Language: { load(input: Uint8Array): Promise<unknown> };
  readonly Query: new (language: unknown, source: string) => QueryInstance;
}

/**
 * Loads the vendored web-tree-sitter runtime and the grammar manifest.
 *
 * This is the only place that touches `vendor/` and `grammars/`. It never
 * throws: a missing vendor directory, a missing manifest, a malformed manifest
 * or a binding that cannot be initialised all produce a `ready: false` runtime
 * with an actionable `error`.
 */
export async function loadRuntime(options: RuntimeOptions = {}): Promise<TreeSitterRuntime> {
  const root = path.resolve(options.root ?? findRepoRoot());
  const vendorDir = path.join(root, VENDOR_DIR);
  const logger = options.logger ?? (() => {});

  const missing = RUNTIME_FILES.filter((file) => !existsSync(path.join(vendorDir, file)));
  if (missing.length > 0) {
    return unavailable(
      root,
      `web-tree-sitter is not vendored: ${path.relative(root, vendorDir)} is missing ${missing.join(', ')}. ` +
        'The extension vendors vendor/web-tree-sitter/ and grammars/.',
    );
  }

  const manifestResult = loadManifest(root);
  if (!manifestResult.ok) {
    return unavailable(root, manifestResult.error ?? 'the grammar manifest could not be read');
  }
  const manifest = manifestResult.manifest;

  let api: RuntimeApi;
  try {
    api = await initializeBinding(options.requireModule ?? require, vendorDir);
  } catch (error) {
    return unavailable(root, `web-tree-sitter could not be initialised: ${message(error)}`);
  }

  const cache = new Map<string, Grammar>();
  const parsers = new Map<string, ParserInstance>();
  const failed = new Set<string>();

  const loadGrammar = async (id: string): Promise<Grammar | undefined> => {
    const cached = cache.get(id);
    if (cached) {
      return cached;
    }
    // A grammar that already failed is not retried, so a host whose grammar is
    // missing stays unsupported without logging on every literal.
    if (failed.has(id)) {
      return undefined;
    }

    const entry = manifestEntry(manifest, id);
    if (!entry) {
      failed.add(id);
      logger(`tree-sitter grammar "${id}" is not listed in ${relative(root, manifestResult.file)}`);
      return undefined;
    }

    // Vendored entries name the file from the repository root; fixtures from grammars/.
    const file = path.join(root, 'grammars', entry.file.replace(/^grammars[\\/]/, ''));
    try {
      const language = await api.Language.load(readFileSync(file));
      const grammar = { id, language };
      cache.set(id, grammar);
      return grammar;
    } catch (error) {
      failed.add(id);
      logger(`tree-sitter grammar "${id}" failed to load from ${relative(root, file)}: ${message(error)}`);
      return undefined;
    }
  };

  return {
    ready: true,
    error: undefined,
    root,
    get failed() {
      return failed;
    },
    loadGrammar,
    grammar: (id) => cache.get(id),
    parse: (grammar, text) => parseWith(api, parsers, grammar, text, logger),
    compileQuery: (grammar, source) => {
      try {
        const compiled = new api.Query(grammar.language, source);
        return { captureNames: compiled.captureNames, captures: compiled.captures.bind(compiled) };
      } catch (error) {
        logger(`the highlight query for "${grammar.id}" could not be compiled: ${message(error)}`);
        return undefined;
      }
    },
    runQuery: (query, node) => query.captures(node),  };
}

/** Finds the repository root by walking up from this module to `package.json`. */
export function findRepoRoot(from: string = __dirname): string {
  let current = path.resolve(from);
  for (let depth = 0; depth < 8; depth++) {
    if (existsSync(path.join(current, 'package.json'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  // Compiled to out/src/treesitter, so the repository root is three levels up.
  return path.resolve(from, '..', '..', '..');
}

/**
 * The shared runtime used by the extension. Loaded once; the first call wins,
 * so later callers cannot change the root or the logger.
 */
let shared: Promise<TreeSitterRuntime> | undefined;

export function getRuntime(options?: RuntimeOptions): Promise<TreeSitterRuntime> {
  shared ??= loadRuntime(options);
  return shared;
}

/** Forgets the shared runtime. Tests use this to probe different roots. */
export function resetRuntimeForTests(): void {
  shared = undefined;
}

function unavailable(root: string, error: string): TreeSitterRuntime {
  return {
    ready: false,
    error,
    root,
    failed: new Set<string>(),
    loadGrammar: async () => undefined,
    grammar: () => undefined,
    parse: () => undefined,
    compileQuery: () => undefined,
    runQuery: () => [],
  };
}

/**
 * Resolves the web-tree-sitter binding. 0.27.1 is an ES module whose CommonJS
 * entry exports the class namespace directly; older releases export an
 * emscripten factory function. Both are handled.
 */
async function initializeBinding(
  requireModule: (file: string) => unknown,
  vendorDir: string,
): Promise<RuntimeApi> {
  const locateFile = (name: string): string => path.join(vendorDir, name);
  const loaded = requireModule(path.join(vendorDir, 'web-tree-sitter.cjs'));

  let candidate: unknown = loaded;
  if (typeof loaded === 'function') {
    candidate = await (loaded as (options?: unknown) => Promise<unknown>)({ locateFile });
  }
  const api = ((candidate as { default?: unknown })?.default ?? candidate) as Partial<RuntimeApi>;

  const Parser = api.Parser;
  const Language = api.Language;
  const Query = api.Query;
  if (typeof Parser !== 'function') {
    throw new Error('the binding does not export Parser');
  }
  if (typeof Language !== 'function' || typeof (Language as { load?: unknown }).load !== 'function') {
    throw new Error('the binding does not export Language.load');
  }
  if (typeof Query !== 'function') {
    throw new Error('the binding does not export Query');
  }

  const init = (Parser as unknown as { init?: (options?: unknown) => Promise<unknown> }).init;
  if (typeof init === 'function') {
    await init.call(Parser, { locateFile });
  }

  return api as RuntimeApi;
}

function parseWith(
  api: RuntimeApi,
  parsers: Map<string, ParserInstance>,
  grammar: Grammar,
  text: string,
  logger: (message: string) => void,
): SyntaxNode | undefined {
  try {
    let parser = parsers.get(grammar.id);
    if (!parser) {
      parser = new api.Parser();
      parser.setLanguage(grammar.language);
      parsers.set(grammar.id, parser);
    }
    return parser.parse(text).rootNode;
  } catch (error) {
    logger(`parsing with the "${grammar.id}" grammar failed: ${message(error)}`);
    return undefined;
  }
}

function relative(root: string, file: string): string {
  const value = path.relative(root, file);
  return value.length > 0 ? value : file;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type { GrammarManifestEntry };
