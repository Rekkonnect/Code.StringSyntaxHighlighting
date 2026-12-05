import assert from 'node:assert/strict';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { analyzeJsonText } from '../src/jsonDocument';
import { fetchJsonSchema, loadDocumentSchemas, maxRemoteSchemaBytes } from '../src/schemaFetch';
import { getRuntime } from '../src/treesitter';

/**
 * The remote document-schema loader, exercised against a local `node:http`
 * server on 127.0.0.1: no network, no VS Code, and no YAML extension. The last
 * step of each case is the real JSON document pipeline, so a loaded schema is
 * proven to highlight the string it denotes.
 */

interface TestServer {
  readonly origin: string;
  close(): Promise<void>;
}

/** Starts a server on an ephemeral loopback port. */
async function serve(handler: http.RequestListener): Promise<TestServer> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        // Keep-alive sockets would otherwise hold the close for seconds.
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

const quizSchema = JSON.stringify({
  type: 'object',
  properties: {
    instructions: { type: 'string', contentMediaType: 'text/markdown' },
  },
});

/** Runs the document pipeline with the given roots. */
async function analyze(text: string, schemas: readonly { uri: string; root: unknown }[]) {
  return analyzeJsonText(text, {
    enabledSyntaxes: [],
    maxLiteralLength: 200000,
    schemas,
    runtime: await getRuntime(),
  });
}

test('a remote schema loads and its contentMediaType string is highlighted', async () => {
  const server = await serve((request, response) => {
    if (request.url === '/quiz.schema.json') {
      response.writeHead(200, { 'content-type': 'application/schema+json' });
      response.end(quizSchema);
      return;
    }
    response.writeHead(404);
    response.end();
  });

  try {
    const uri = `${server.origin}/quiz.schema.json`;
    const logs: string[] = [];
    const schemas = await loadDocumentSchemas([uri], async () => undefined, (message) => logs.push(message));

    assert.equal(schemas.length, 1);
    assert.equal(schemas[0].uri, uri);
    assert.deepEqual(schemas[0].root, JSON.parse(quizSchema));
    assert.deepEqual(logs, [], 'a successful load logs nothing');

    const text = '{"instructions": "# Title\\n\\n**bold**"}';
    const analysis = await analyze(text, schemas);
    const literal = analysis.literals.find((item) => item.target.name === 'instructions');

    assert.ok(literal, 'the denoted string was not highlighted');
    assert.equal(literal.reason, 'schema');
    assert.equal(literal.colorizer, 'markdown');
    assert.equal(literal.definition, uri);
    assert.ok(literal.spans.length > 0, 'the literal has no styled range');
  } finally {
    await server.close();
  }
});

test('a 404 leaves the document plain and does not throw', async () => {
  const server = await serve((_request, response) => {
    response.writeHead(404);
    response.end('not here');
  });

  try {
    const uri = `${server.origin}/missing.schema.json`;
    const logs: string[] = [];
    const schemas = await loadDocumentSchemas([uri], async () => undefined, (message) => logs.push(message));

    assert.deepEqual(schemas, []);
    assert.ok(
      logs.some((line) => line.includes('404')),
      `the failure reason was not logged: ${logs.join(' | ')}`,
    );

    const analysis = await analyze('{"instructions": "# Title"}', schemas);
    assert.deepEqual(analysis.literals, []);
  } finally {
    await server.close();
  }
});

test('an oversized response is rejected before it is parsed', async () => {
  const body = 'x'.repeat(maxRemoteSchemaBytes + 1);
  const server = await serve((_request, response) => {
    // The client destroys the connection once the cap is crossed.
    response.on('error', () => undefined);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(body);
  });

  try {
    const uri = `${server.origin}/huge.schema.json`;
    const logs: string[] = [];
    const fetched = await fetchJsonSchema(uri, (message) => logs.push(message));

    assert.equal(fetched.ok, false);
    assert.ok(!fetched.ok && fetched.error.includes('larger than'), `unexpected error: ${JSON.stringify(fetched)}`);
    assert.ok(logs.some((line) => line.includes('larger than')));
  } finally {
    await server.close();
  }
});

test('a redirect is followed and more than three redirects fail', async () => {
  const server = await serve((request, response) => {
    switch (request.url) {
      case '/start':
        response.writeHead(302, { location: '/quiz.schema.json' });
        response.end();
        return;
      case '/loop':
        response.writeHead(307, { location: '/loop' });
        response.end();
        return;
      case '/quiz.schema.json':
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(quizSchema);
        return;
      default:
        response.writeHead(404);
        response.end();
    }
  });

  try {
    const followed = await fetchJsonSchema(`${server.origin}/start`, () => undefined);
    assert.equal(followed.ok, true);

    const looped = await fetchJsonSchema(`${server.origin}/loop`, () => undefined);
    assert.equal(looped.ok, false);
    assert.ok(!looped.ok && looped.error.includes('redirects'), `unexpected error: ${JSON.stringify(looped)}`);
  } finally {
    await server.close();
  }
});

test('document schemas route http(s) to the fetcher and file: to the reader', async () => {
  const fetched: string[] = [];
  const read: string[] = [];
  const remote = 'https://example.com/a.schema.json';
  const local = 'file:///schemas/b.schema.json';
  const plainHttp = 'http://example.com/c.schema.json';

  const schemas = await loadDocumentSchemas(
    [remote, local, plainHttp],
    async (uri) => {
      read.push(uri);
      return { type: 'object', title: 'local' };
    },
    () => undefined,
    async (uri) => {
      fetched.push(uri);
      return { ok: true, root: { type: 'object', title: 'remote' } };
    },
  );

  assert.deepEqual(fetched, [remote, plainHttp]);
  assert.deepEqual(read, [local]);
  assert.deepEqual(
    schemas.map((schema) => schema.uri),
    [remote, local, plainHttp],
  );
  assert.deepEqual(
    schemas.map((schema) => (schema.root as { title: string }).title),
    ['remote', 'local', 'remote'],
  );
});

test('a failing fetcher contributes no schema', async () => {
  const schemas = await loadDocumentSchemas(
    ['https://example.com/missing.schema.json'],
    async () => undefined,
    () => undefined,
    async () => ({ ok: false, error: 'HTTP 500' }),
  );
  assert.deepEqual(schemas, []);
});
