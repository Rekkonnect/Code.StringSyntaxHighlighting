import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Schema association for JSON and TOML documents.
 *
 * JSON and TOML have no language-server route in this extension, so the
 * association is read from the public inputs the editors already understand:
 *
 *   - JSON: a top-level `$schema` property, and the `json.schemas` setting.
 *   - TOML: a `#:schema <url>` header directive, and the
 *     `evenBetterToml.schema.associations` setting.
 *
 * Every function here is pure: it takes the document text, the file path and
 * the raw settings value, and returns the schema URIs. It never touches the
 * VS Code API, so it can be unit tested without an editor. The caller loads the
 * URIs and hands the loaded roots to `analyzeJsonText` / `analyzeTomlText`.
 *
 * Relative references are resolved here, before loading:
 *   - `$schema` and `#:schema` are written next to the document, so they
 *     resolve against the document's directory.
 *   - a `json.schemas[].url` and an `evenBetterToml.schema.associations` value
 *     are workspace settings, so they resolve against the workspace folder.
 * Absolute `http(s)` and `file:` URIs are returned unchanged.
 */

/** The document kinds that carry a schema association. */
export type SchemaDocumentKind = 'json' | 'toml';

/**
 * The schema-document kind for a language id and file path. JSON with comments
 * (`jsonc`, `.jsonc`) uses the same JSON schema path as JSON; the tree-sitter
 * JSON grammar tolerates comments, and the `$schema` reader has a lexical
 * fallback for JSONC.
 */
export function schemaDocumentKindForFile(
  languageId: string,
  filePath: string,
): SchemaDocumentKind | undefined {
  const id = languageId.toLowerCase();
  if (id === 'toml') {
    return 'toml';
  }
  if (id === 'json' || id === 'jsonc') {
    return 'json';
  }
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.toml') {
    return 'toml';
  }
  return extension === '.json' || extension === '.jsonc' ? 'json' : undefined;
}

/** One `json.schemas` entry, as VS Code stores it. */
interface JsonSchemaSetting {
  readonly fileMatch: readonly string[];
  readonly url?: string;
}

/** A schema reference and the folder a relative value resolves against. */
interface SchemaReference {
  readonly reference: string;
  readonly baseDirectory: string;
}

/**
 * Resolves one schema reference to a loadable URI.
 *
 * An absolute `http(s)` or `file:` URI (any URI with a scheme) is returned
 * unchanged. A relative path, including a bare file name, resolves against
 * `baseDirectory` and is converted to a `file:` URI. A fragment-only reference
 * (`#/definitions/x`) names no document, and an empty value names nothing, so
 * both yield `undefined`.
 */
export function resolveSchemaReference(reference: string, baseDirectory: string): string | undefined {
  const value = reference.trim();
  if (value.length === 0 || value.startsWith('#')) {
    return undefined;
  }
  if (hasScheme(value)) {
    return value;
  }
  try {
    return pathToFileURL(path.resolve(baseDirectory, value)).toString();
  } catch {
    // A path the platform cannot turn into a URI is passed through; the loader
    // then skips it rather than the pipeline throwing.
    return value;
  }
}

/**
 * True when the value starts with a URI scheme. A Windows drive letter is not a
 * scheme, so `C:\schemas\a.json` stays a path; the scheme needs two or more
 * characters, which every real scheme (`file`, `http`, `https`, `urn`, ...) has.
 */
function hasScheme(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(value);
}

/**
 * The schema URIs a JSON document is associated with: its top-level `$schema`
 * property first, then every `json.schemas` entry whose `fileMatch` names the
 * file. An entry with an inline `schema` object has no URI and is skipped.
 *
 * `$schema` resolves against the document's directory; a setting value resolves
 * against `workspaceFolder`, or the document's directory when the document has
 * no workspace folder.
 */
export function resolveJsonSchemaUris(
  text: string,
  filePath: string,
  settings: unknown,
  workspaceFolder?: string,
): string[] {
  const documentDirectory = path.dirname(filePath);
  const references: SchemaReference[] = [];
  const inline = topLevelSchemaProperty(text);
  if (inline) {
    references.push({ reference: inline, baseDirectory: documentDirectory });
  }
  const settingsBase = workspaceFolder ?? documentDirectory;
  for (const entry of jsonSchemaEntries(settings)) {
    if (entry.url && matchesFileMatch(entry.fileMatch, filePath)) {
      references.push({ reference: entry.url, baseDirectory: settingsBase });
    }
  }
  return resolveReferences(references);
}

/**
 * The schema URIs a TOML document is associated with: a `#:schema <url>` header
 * directive first, then every `evenBetterToml.schema.associations` entry whose
 * regular expression matches the document URI.
 *
 * The directive resolves against the document's directory; an association value
 * resolves against `workspaceFolder`, or the document's directory when the
 * document has no workspace folder.
 */
export function resolveTomlSchemaUris(
  text: string,
  filePath: string,
  settings: unknown,
  workspaceFolder?: string,
): string[] {
  const documentDirectory = path.dirname(filePath);
  const references: SchemaReference[] = [];
  const directive = tomlSchemaDirective(text);
  if (directive) {
    references.push({ reference: directive, baseDirectory: documentDirectory });
  }
  const settingsBase = workspaceFolder ?? documentDirectory;
  for (const [pattern, uri] of tomlAssociations(settings)) {
    if (matchesDocumentUri(pattern, filePath)) {
      references.push({ reference: uri, baseDirectory: settingsBase });
    }
  }
  return resolveReferences(references);
}

/** Resolves references to URIs and drops the ones that name no document. */
function resolveReferences(references: readonly SchemaReference[]): string[] {
  const uris: string[] = [];
  for (const item of references) {
    const uri = resolveSchemaReference(item.reference, item.baseDirectory);
    if (uri) {
      uris.push(uri);
    }
  }
  return unique(uris);
}

/** The inputs the engine has for one JSON or TOML document. */
export interface SchemaDocumentInput {
  readonly kind: SchemaDocumentKind;
  readonly text: string;
  /** Absolute path of the document. */
  readonly filePath: string;
  /** Absolute workspace folder; relative setting values resolve against it. */
  readonly workspaceFolder?: string;
  /** `stringSyntaxColorizer.jsonSchemaStrings` or `tomlSchemaStrings`. */
  readonly enabled: boolean;
  /** `json.schemas` for JSON, `evenBetterToml.schema.associations` for TOML. */
  readonly settings: unknown;
}

/** What the engine should do with a document's schema association. */
export type SchemaDocumentPlan =
  | { readonly status: 'disabled' }
  | { readonly status: 'ready'; readonly uris: readonly string[] };

/**
 * Decides which schemas a document loads. Pure: the engine reads the text, the
 * path and the raw setting values, and this turns them into loadable URIs.
 *
 * `disabled` means the setting for this kind is off and the document is left
 * entirely alone. `ready` with no URIs means the document has no schema
 * association, so it stays plain; an association that names a schema which
 * cannot be loaded is the loader's concern and is also left plain.
 */
export function planDocumentSchemas(input: SchemaDocumentInput): SchemaDocumentPlan {
  if (!input.enabled) {
    return { status: 'disabled' };
  }
  const uris =
    input.kind === 'json'
      ? resolveJsonSchemaUris(input.text, input.filePath, input.settings, input.workspaceFolder)
      : resolveTomlSchemaUris(input.text, input.filePath, input.settings, input.workspaceFolder);
  return { status: 'ready', uris };
}

/** Reads the `json.schemas` setting: an array of `{ fileMatch, url }`. */
function jsonSchemaEntries(settings: unknown): JsonSchemaSetting[] {
  if (!Array.isArray(settings)) {
    return [];
  }
  const entries: JsonSchemaSetting[] = [];
  for (const item of settings) {
    if (!isRecord(item)) {
      continue;
    }
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    const raw = item.fileMatch;
    const fileMatch = Array.isArray(raw)
      ? raw.filter((value): value is string => typeof value === 'string')
      : typeof raw === 'string'
        ? [raw]
        : [];
    entries.push({ fileMatch, url: url.length > 0 ? url : undefined });
  }
  return entries;
}

/**
 * The top-level `$schema` property of a JSON document. A real parse is tried
 * first and is authoritative; a depth-aware lexical scan covers JSONC and
 * malformed documents, matching only a `"$schema"` directly inside the root
 * object.
 */
function topLevelSchemaProperty(text: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed) && typeof parsed.$schema === 'string') {
      const value = parsed.$schema.trim();
      return value.length > 0 ? value : undefined;
    }
    return undefined;
  } catch {
    return scanTopLevelSchema(text);
  }
}

/** Finds a `"$schema"` at brace depth one, skipping strings and comments. */
function scanTopLevelSchema(text: string): string | undefined {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i + 2);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (ch === '"') {
      if (depth === 1 && text.startsWith('"$schema"', i)) {
        const match = /^\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text.slice(i + 9));
        if (match) {
          return decodeJsonString(match[1]);
        }
      }
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
    }
  }
  return undefined;
}

/** Decodes the body of a JSON string literal, leaving an invalid one as written. */
function decodeJsonString(raw: string): string {
  try {
    const decoded: unknown = JSON.parse(`"${raw}"`);
    return typeof decoded === 'string' ? decoded : raw;
  } catch {
    return raw;
  }
}

/**
 * The `#:schema <url>` header directive of a TOML document. A header directive
 * sits at the beginning of the document and may be preceded only by other
 * directives or comments, so the scan stops at the first line that is neither.
 */
function tomlSchemaDirective(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (!trimmed.startsWith('#')) {
      return undefined;
    }
    const match = /^#:\s*schema\s+(\S+)/i.exec(trimmed);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

/**
 * Reads `evenBetterToml.schema.associations`: an object whose keys are regular
 * expressions matched against the absolute document URI, and whose values are
 * schema URIs or paths.
 */
function tomlAssociations(settings: unknown): [string, string][] {
  if (!isRecord(settings)) {
    return [];
  }
  const associations: [string, string][] = [];
  for (const [pattern, value] of Object.entries(settings)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      associations.push([pattern, value.trim()]);
    }
  }
  return associations;
}

/** True when any `fileMatch` pattern names `filePath`. */
function matchesFileMatch(patterns: readonly string[], filePath: string): boolean {
  const path = normalizePath(filePath);
  const base = baseName(path);
  return patterns.some((pattern) => {
    const glob = normalizePath(pattern.trim());
    if (glob.length === 0) {
      return false;
    }
    const regex = globToRegExp(glob);
    return regex.test(glob.includes('/') ? path : base);
  });
}

/** True when the association regular expression matches the document URI. */
function matchesDocumentUri(pattern: string, filePath: string): boolean {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch {
    return false;
  }
  return documentUriCandidates(filePath).some((candidate) => regex.test(candidate));
}

/** The file path and its `file:` URI, both as `/`-separated strings. */
function documentUriCandidates(filePath: string): string[] {
  const normalized = normalizePath(filePath);
  const candidates = [normalized];
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized)) {
    try {
      candidates.push(pathToFileURL(normalized).toString());
    } catch {
      // A relative path has no absolute URI; the raw path still matches.
    }
  }
  return unique(candidates);
}

/** Converts a `fileMatch` glob to an anchored regular expression. */
function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        source += '.*';
        i++;
      } else {
        source += '[^/]*';
      }
    } else if (ch === '?') {
      source += '[^/]';
    } else {
      source += escapeRegExp(ch);
    }
  }
  return new RegExp(`^${source}$`);
}

function escapeRegExp(ch: string): string {
  return /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/');
}

function baseName(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? path : path.slice(slash + 1);
}

function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
