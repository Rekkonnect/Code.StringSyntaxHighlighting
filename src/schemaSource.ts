import * as vscode from 'vscode';
import { fetchJsonSchema, loadDocumentSchemas, RemoteSchemaFetch } from './schemaFetch';
import { SchemaRoot } from './yamlAnalyze';

/**
 * Asks the YAML language server which JSON schemas apply to a document, then
 * loads them. The schema association (modelines, `yaml.schemas`, the schema
 * store) is the language server's own decision; this file only reads it.
 *
 * There is no public query in the Red Hat YAML extension (2.x), so two routes
 * are tried in order:
 *   1. `getSchemasForDocument(uri)` on the object `activate()` returns. The
 *      extension does not provide this yet; it is the shape to ask for upstream.
 *      When present it is used and the private route is never reached.
 *   2. `_yamlClient.sendRequest('yaml/get/jsonSchema', uri)`. The client is a
 *      private field, and the request is the language server's documented
 *      custom request. Every step is checked, so an incompatible extension
 *      reports `unavailable` and nothing is highlighted.
 *
 * JSON and TOML documents do not use this class's schema lookup: their
 * association is read from public inputs and their remote schemas are fetched
 * directly (`schemaFetch.ts`), so they work without the YAML extension.
 */

const yamlExtensionId = 'redhat.vscode-yaml';
const schemaRequest = 'yaml/get/jsonSchema';
/** Major version of the YAML extension this code was tested against. */
const testedYamlMajor = 2;
/** Loaded schemas are reused for this long, so edits to a local schema show up. */
const cacheMilliseconds = 10000;

interface YamlLanguageClient {
  sendRequest(method: string, params: unknown): Promise<unknown>;
}

interface YamlExtensionApi {
  getSchemasForDocument?(uri: vscode.Uri): Promise<unknown>;
  /** Undocumented: the extension keeps its language client here (2.x). */
  _yamlClient?: YamlLanguageClient;
}

export type SchemaLookup =
  | { status: 'ready'; schemas: SchemaRoot[] }
  | { status: 'unavailable'; error: string };

type Loaded = { status: 'loaded'; root: unknown } | { status: 'skipped' } | { status: 'failed'; error: string };

interface CacheEntry {
  loaded: Loaded;
  expires: number;
}

export class YamlSchemaSource {
  private readonly cache = new Map<string, CacheEntry>();
  /** Remote document schemas, cached for the same window as local ones. */
  private readonly remoteCache = new Map<string, { root: unknown; expires: number }>();
  private missingReported = false;
  private versionReported = false;

  constructor(private readonly log: (message: string) => void) {}

  clear(): void {
    this.cache.clear();
    this.remoteCache.clear();
  }

  async schemasFor(document: vscode.TextDocument): Promise<SchemaLookup> {
    const extension = vscode.extensions.getExtension<YamlExtensionApi>(yamlExtensionId);
    if (!extension) {
      if (!this.missingReported) {
        this.missingReported = true;
        this.log(`${yamlExtensionId} is not installed, so YAML schemas cannot be resolved.`);
      }
      return { status: 'ready', schemas: [] };
    }

    this.reportUntestedVersion(extension.packageJSON?.version);

    let entries: unknown;
    try {
      const api = await extension.activate();
      if (typeof api?.getSchemasForDocument === 'function') {
        entries = await api.getSchemasForDocument(document.uri);
      } else {
        const client = api?._yamlClient;
        if (typeof client?.sendRequest !== 'function') {
          return { status: 'unavailable', error: 'the YAML extension exposes neither a schema query nor its language client' };
        }
        entries = await client.sendRequest(schemaRequest, document.uri.toString());
      }
    } catch (error) {
      return { status: 'unavailable', error: messageOf(error) };
    }

    const schemas: SchemaRoot[] = [];
    for (const uri of schemaUris(entries)) {
      const loaded = await this.load(uri);
      if (loaded.status === 'failed') {
        return { status: 'unavailable', error: loaded.error };
      }
      if (loaded.status === 'loaded') {
        schemas.push({ uri, root: loaded.root });
      }
    }
    return { status: 'ready', schemas };
  }

  /**
   * Loads the schema URIs a JSON or TOML document is associated with. The
   * association is the document pipeline's own decision (`documentSchemas.ts`);
   * this only reads the schemas. A `file:` URI is read through the workspace
   * filesystem, an `http(s)` URI is fetched directly, and anything else is
   * skipped. A URI that cannot be read is logged and skipped, so an unknown or
   * failing schema leaves the document plain.
   */
  async loadAll(uris: readonly string[]): Promise<SchemaRoot[]> {
    return loadDocumentSchemas(
      uris,
      (uri) => this.loadFileSchema(uri),
      this.log,
      (uri) => this.fetchRemoteSchema(uri),
    );
  }

  /**
   * Reads a `file:` schema. The document pipeline only knows local files and
   * remote URLs; the YAML `json-schema:` route is never reached from here.
   */
  private async loadFileSchema(uri: string): Promise<unknown | undefined> {
    if (!/^file:/i.test(uri)) {
      this.log(`schema ${uri} is not a file: URI and was skipped`);
      return undefined;
    }
    const loaded = await this.load(uri);
    if (loaded.status === 'loaded') {
      return loaded.root;
    }
    if (loaded.status === 'failed') {
      this.log(loaded.error);
    }
    return undefined;
  }

  /** Fetches an `http(s)` schema, reusing a recent result for the cache window. */
  private async fetchRemoteSchema(uri: string): Promise<RemoteSchemaFetch> {
    const now = Date.now();
    const cached = this.remoteCache.get(uri);
    if (cached && cached.expires > now) {
      return { ok: true, root: cached.root };
    }
    const fetched = await fetchJsonSchema(uri, this.log);
    if (fetched.ok) {
      this.remoteCache.set(uri, { root: fetched.root, expires: now + cacheMilliseconds });
    }
    return fetched;
  }

  private async load(uri: string): Promise<Loaded> {
    const now = Date.now();
    const cached = this.cache.get(uri);
    if (cached && cached.expires > now) {
      return cached.loaded;
    }

    const loaded = await this.read(uri);
    if (loaded.status !== 'failed') {
      this.cache.set(uri, { loaded, expires: now + cacheMilliseconds });
    }
    return loaded;
  }

  private async read(uri: string): Promise<Loaded> {
    let text: string;
    try {
      const parsed = vscode.Uri.parse(uri);
      if (parsed.scheme === 'file') {
        text = new TextDecoder().decode(await vscode.workspace.fs.readFile(parsed));
      } else if (parsed.scheme === 'http' || parsed.scheme === 'https') {
        // YAML only. The YAML extension serves remote schemas through this
        // scheme, with its own cache and proxy settings. JSON and TOML document
        // schemas are fetched directly by `schemaFetch.ts` instead, so they do
        // not depend on the YAML extension.
        const document = await vscode.workspace.openTextDocument(
          vscode.Uri.from({ scheme: 'json-schema', path: '/schema', fragment: uri }),
        );
        text = document.getText();
      } else {
        return { status: 'skipped' };
      }
    } catch (error) {
      return { status: 'failed', error: `could not read schema ${uri}: ${messageOf(error)}` };
    }

    try {
      return { status: 'loaded', root: JSON.parse(text) };
    } catch (error) {
      this.log(`schema ${uri} is not valid JSON: ${messageOf(error)}`);
      return { status: 'skipped' };
    }
  }

  private reportUntestedVersion(version: unknown): void {
    if (this.versionReported || typeof version !== 'string') {
      return;
    }
    this.versionReported = true;
    const major = Number(version.split('.')[0]);
    if (major !== testedYamlMajor) {
      this.log(`${yamlExtensionId} ${version} is outside the tested ${testedYamlMajor}.x line; YAML schema lookup may not work.`);
    }
  }
}

function schemaUris(entries: unknown): string[] {
  if (!Array.isArray(entries)) {
    return [];
  }
  const uris: string[] = [];
  for (const entry of entries) {
    const uri = typeof entry === 'object' && entry !== null ? (entry as { uri?: unknown }).uri : undefined;
    if (typeof uri === 'string' && uri.length > 0 && !uris.includes(uri)) {
      uris.push(uri);
    }
  }
  return uris;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
