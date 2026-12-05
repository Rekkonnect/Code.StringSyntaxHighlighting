import { readFileSync } from 'node:fs';
import * as path from 'node:path';

/** One grammar listed in `grammars/manifest.json`. */
export interface GrammarManifestEntry {
  /** Grammar id, the manifest key. */
  readonly id: string;
  /** File name inside `grammars/`. */
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  /** npm package and version, or repository and commit. */
  readonly source: string;
  readonly license: string;
}

export interface GrammarManifest {
  readonly version: number;
  readonly grammars: readonly GrammarManifestEntry[];
}

export interface ManifestResult {
  readonly ok: boolean;
  readonly manifest?: GrammarManifest;
  readonly error?: string;
  /** Absolute path of the manifest file that was read. */
  readonly file: string;
}

/**
 * Reads and validates `grammars/manifest.json`. Never throws: a missing or
 * malformed manifest is reported so the caller can turn it into a clear
 * "unsupported" result instead of a crash.
 */
export function loadManifest(root: string): ManifestResult {
  const file = path.join(root, 'grammars', 'manifest.json');

  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    return { ok: false, error: `cannot read ${file}: ${message(error)}`, file };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { ok: false, error: `${file} is not valid JSON: ${message(error)}`, file };
  }

  // The vendored manifest is a bare array; older fixtures wrap it in an object.
  const container = (Array.isArray(parsed) ? { grammars: parsed } : parsed) as {
    version?: unknown;
    grammars?: unknown;
  };
  if (!Array.isArray(container.grammars)) {
    return { ok: false, error: `${file} has no "grammars" array`, file };
  }

  const grammars: GrammarManifestEntry[] = [];
  for (const item of container.grammars) {
    const entry = item as Partial<GrammarManifestEntry>;
    if (typeof entry.id !== 'string' || entry.id.length === 0 || typeof entry.file !== 'string') {
      return { ok: false, error: `${file} has a grammar entry without an "id" and a "file"`, file };
    }
    grammars.push({
      id: entry.id,
      file: entry.file,
      bytes: typeof entry.bytes === 'number' ? entry.bytes : 0,
      sha256: typeof entry.sha256 === 'string' ? entry.sha256 : '',
      source: typeof entry.source === 'string' ? entry.source : '',
      license: typeof entry.license === 'string' ? entry.license : '',
    });
  }

  const version = typeof container.version === 'number' ? container.version : 1;
  return { ok: true, manifest: { version, grammars }, file };
}

/** Finds a manifest entry by id. */
export function manifestEntry(
  manifest: GrammarManifest | undefined,
  id: string,
): GrammarManifestEntry | undefined {
  return manifest?.grammars.find((entry) => entry.id === id);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
