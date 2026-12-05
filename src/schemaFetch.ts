import * as http from 'node:http';
import * as https from 'node:https';
import { SchemaRoot } from './yamlAnalyze';

/**
 * Remote schema loading for JSON and TOML documents.
 *
 * These documents read their association from public inputs
 * (`documentSchemas.ts`), so they must not depend on the YAML extension: its
 * `json-schema:` virtual scheme is the YAML language server's route. This module
 * fetches an `http(s)` schema directly with Node's own modules instead, which
 * works in the extension host with no other extension installed.
 *
 * The limits are deliberately small, because a schema is configuration, not
 * content:
 *   - 5 seconds for the whole fetch, redirects included;
 *   - a 2 MB response body;
 *   - at most 3 redirects;
 *   - a 2xx response only;
 *   - a body that must parse as JSON.
 *
 * Every failure is logged with its reason and yields no schema, so the document
 * stays plain instead of the pipeline throwing.
 *
 * Pure apart from the network: no VS Code API is imported, so the tests run a
 * local `node:http` server.
 */

/** Hard limit for one remote schema fetch, redirects included. */
export const remoteSchemaTimeoutMilliseconds = 5000;
/** Largest response body accepted, in bytes. */
export const maxRemoteSchemaBytes = 2 * 1024 * 1024;
/** Redirects followed before the fetch fails. */
export const maxRemoteSchemaRedirects = 3;

/** A redirect status the fetch follows. 303 and 307/308 keep their meaning here. */
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

export type RemoteSchemaFetch =
  | { readonly ok: true; readonly root: unknown }
  | { readonly ok: false; readonly error: string };

/** Fetches one remote schema; injectable so the routing can be tested. */
export type SchemaFetcher = (uri: string) => Promise<RemoteSchemaFetch>;

/** Reads a local (`file:`) schema, or `undefined` when it cannot be read. */
export type LocalSchemaReader = (uri: string) => Promise<unknown | undefined>;

/** True for an `http` or `https` schema URI. */
export function isRemoteSchemaUri(uri: string): boolean {
  return /^https?:/i.test(uri);
}

/**
 * Loads the schemas a JSON or TOML document is associated with: an `http(s)`
 * reference goes through `fetchRemote`, anything else through `readLocal`.
 *
 * The local reader is the caller's `file:` route, so this function never decides
 * how a local schema is read. A remote schema that fails is logged by the
 * fetcher and skipped.
 */
export async function loadDocumentSchemas(
  uris: readonly string[],
  readLocal: LocalSchemaReader,
  log: (message: string) => void,
  fetchRemote: SchemaFetcher = (uri) => fetchJsonSchema(uri, log),
): Promise<SchemaRoot[]> {
  const schemas: SchemaRoot[] = [];
  for (const uri of uris) {
    if (isRemoteSchemaUri(uri)) {
      const fetched = await fetchRemote(uri);
      if (fetched.ok) {
        schemas.push({ uri, root: fetched.root });
      }
      continue;
    }
    const root = await readLocal(uri);
    if (root !== undefined) {
      schemas.push({ uri, root });
    }
  }
  return schemas;
}

/**
 * Fetches one `http(s)` schema and parses it. The overall deadline covers the
 * redirect chain, so a chain of slow redirects cannot exceed the 5 seconds.
 */
export async function fetchJsonSchema(
  uri: string,
  log: (message: string) => void,
): Promise<RemoteSchemaFetch> {
  const deadline = Date.now() + remoteSchemaTimeoutMilliseconds;
  let current = uri;
  let redirects = 0;

  for (;;) {
    const result = await requestText(current, deadline);
    if (result.status === 'failed') {
      log(`schema ${uri} could not be loaded: ${result.error}`);
      return { ok: false, error: result.error };
    }
    if (result.status === 'redirect') {
      if (redirects >= maxRemoteSchemaRedirects) {
        const error = `more than ${maxRemoteSchemaRedirects} redirects`;
        log(`schema ${uri} could not be loaded: ${error}`);
        return { ok: false, error };
      }
      redirects++;
      current = result.location;
      continue;
    }

    try {
      return { ok: true, root: JSON.parse(result.text) };
    } catch (error) {
      const reason = `not valid JSON: ${messageOf(error)}`;
      log(`schema ${uri} is ${reason}`);
      return { ok: false, error: reason };
    }
  }
}

type TextResult =
  | { readonly status: 'ok'; readonly text: string }
  | { readonly status: 'redirect'; readonly location: string }
  | { readonly status: 'failed'; readonly error: string };

/**
 * One request. A redirect is returned to the caller, so the chain and its
 * deadline stay in `fetchJsonSchema`. The timer is the hard deadline: a server
 * that sends nothing, or sends a body slowly, is destroyed at the limit.
 */
function requestText(uri: string, deadline: number): Promise<TextResult> {
  return new Promise((resolve) => {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      resolve({ status: 'failed', error: 'the URL is not valid' });
      return;
    }

    const transport = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : undefined;
    if (!transport) {
      resolve({ status: 'failed', error: `unsupported scheme "${url.protocol}"` });
      return;
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      resolve({ status: 'failed', error: timeoutMessage() });
      return;
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: TextResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      resolve(result);
    };

    const request = transport.get(
      url,
      { headers: { accept: 'application/schema+json, application/json' } },
      (response) => {
        const status = response.statusCode ?? 0;

        if (redirectStatuses.has(status)) {
          const location = response.headers.location;
          response.resume();
          if (!location) {
            finish({ status: 'failed', error: `HTTP ${status} redirect without a Location header` });
            return;
          }
          let target: string;
          try {
            target = new URL(location, url).toString();
          } catch {
            finish({ status: 'failed', error: `HTTP ${status} redirect to an invalid location` });
            return;
          }
          finish({ status: 'redirect', location: target });
          return;
        }

        if (status < 200 || status > 299) {
          response.resume();
          finish({ status: 'failed', error: `HTTP ${status}` });
          return;
        }

        const declared = Number(response.headers['content-length']);
        if (Number.isFinite(declared) && declared > maxRemoteSchemaBytes) {
          response.resume();
          finish({ status: 'failed', error: tooLargeMessage() });
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxRemoteSchemaBytes) {
            response.destroy();
            finish({ status: 'failed', error: tooLargeMessage() });
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          finish({ status: 'ok', text: new TextDecoder().decode(Buffer.concat(chunks)) });
        });
        response.on('error', (error) => {
          finish({ status: 'failed', error: messageOf(error) });
        });
      },
    );

    timer = setTimeout(() => {
      request.destroy(new Error(timeoutMessage()));
    }, remaining);
    request.on('error', (error) => {
      finish({ status: 'failed', error: messageOf(error) });
    });
  });
}

function timeoutMessage(): string {
  return `timed out after ${remoteSchemaTimeoutMilliseconds} ms`;
}

function tooLargeMessage(): string {
  return `the response is larger than ${maxRemoteSchemaBytes} bytes`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
