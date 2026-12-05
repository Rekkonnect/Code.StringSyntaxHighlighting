import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  planDocumentSchemas,
  resolveJsonSchemaUris,
  resolveSchemaReference,
  resolveTomlSchemaUris,
  schemaDocumentKindForFile,
} from '../src/documentSchemas';

const jsonPath = 'C:\\project\\quiz.json';
const tomlPath = 'C:\\project\\template.app.toml';

/** The `file:` URI a relative reference resolves to, for the current platform. */
function fileUri(base: string, reference: string): string {
  return pathToFileURL(path.resolve(base, reference)).toString();
}

test('jsonc routes to the JSON schema path by language id or extension', () => {
  assert.equal(schemaDocumentKindForFile('jsonc', 'C:\\project\\quiz.jsonc'), 'json');
  assert.equal(schemaDocumentKindForFile('plaintext', 'C:\\project\\quiz.jsonc'), 'json');
  assert.equal(schemaDocumentKindForFile('json', 'C:\\project\\quiz.json'), 'json');
  assert.equal(schemaDocumentKindForFile('toml', 'C:\\project\\quiz.toml'), 'toml');
  assert.equal(schemaDocumentKindForFile('plaintext', 'C:\\project\\notes.txt'), undefined);
});

test('a JSONC document with comments still exposes its top-level $schema', () => {
  const text = `{
  // the editor schema
  "$schema": "https://example.com/a.schema.json",
  "title": "x"
}`;
  assert.deepEqual(resolveJsonSchemaUris(text, 'C:\\project\\quiz.jsonc', []), [
    'https://example.com/a.schema.json',
  ]);
});

test('a top-level $schema property is returned', () => {
  const text = '{"$schema": "https://example.com/a.schema.json", "title": "x"}';
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, []), ['https://example.com/a.schema.json']);
});

test('a nested $schema is not treated as the top-level one', () => {
  const text = '{"nested": {"$schema": "https://example.com/nested.schema.json"}}';
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, []), []);
});

test('a json.schemas entry whose fileMatch names the file is returned', () => {
  const text = '{"title": "x"}';
  const settings = [{ fileMatch: '*.json', url: 'https://example.com/a.schema.json' }];
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, settings), ['https://example.com/a.schema.json']);
});

test('a json.schemas fileMatch that does not name the file is skipped', () => {
  const text = '{"title": "x"}';
  const settings = [{ fileMatch: '*.yaml', url: 'https://example.com/a.schema.json' }];
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, settings), []);
});

test('fileMatch accepts a string or an array', () => {
  const text = '{"title": "x"}';
  const first = 'https://example.com/u1.schema.json';
  const second = 'https://example.com/u2.schema.json';
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, [{ fileMatch: 'quiz.json', url: first }]), [first]);
  assert.deepEqual(
    resolveJsonSchemaUris(text, jsonPath, [{ fileMatch: ['*.yaml', 'quiz.json'], url: second }]),
    [second],
  );
});

test('an entry with an inline schema and no url is skipped', () => {
  const text = '{"title": "x"}';
  const settings = [{ fileMatch: '*.json', schema: { type: 'object' } }];
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, settings), []);
});

test('the $schema property and a matching setting are both returned, deduplicated', () => {
  const text = '{"$schema": "https://example.com/a.schema.json"}';
  const settings = [
    { fileMatch: '*.json', url: 'https://example.com/a.schema.json' },
    { fileMatch: '*.json', url: 'https://example.com/b.schema.json' },
  ];
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, settings), [
    'https://example.com/a.schema.json',
    'https://example.com/b.schema.json',
  ]);
});

test('a non-array json.schemas value yields only the $schema property', () => {
  const text = '{"$schema": "https://example.com/a.schema.json"}';
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, 'nope'), ['https://example.com/a.schema.json']);
});

test('a #:schema directive is returned', () => {
  const text = '#:schema https://example.com/a.schema.json\ntitle = "x"\n';
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, {}), ['https://example.com/a.schema.json']);
});

test('a directive may follow other comments and blank lines', () => {
  const text = '# a comment\n\n#:schema https://example.com/a.schema.json\ntitle = "x"\n';
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, {}), ['https://example.com/a.schema.json']);
});

test('a directive after content is not a header directive', () => {
  const text = 'title = "x"\n#:schema https://example.com/a.schema.json\n';
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, {}), []);
});

test('an association whose regex matches the document URI is returned', () => {
  const text = 'title = "x"\n';
  const settings = { 'template\\.app\\.toml$': 'https://example.com/a.schema.json' };
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, settings), ['https://example.com/a.schema.json']);
});

test('an association whose regex does not match is skipped', () => {
  const text = 'title = "x"\n';
  const settings = { 'other\\.toml$': 'https://example.com/a.schema.json' };
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, settings), []);
});

test('an invalid association regex is skipped', () => {
  const text = 'title = "x"\n';
  const settings = { '(': 'https://example.com/a.schema.json' };
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, settings), []);
});

test('the directive and a matching association are both returned', () => {
  const text = '#:schema https://example.com/a.schema.json\ntitle = "x"\n';
  const settings = { 'template\\.app\\.toml$': 'https://example.com/b.schema.json' };
  assert.deepEqual(resolveTomlSchemaUris(text, tomlPath, settings), [
    'https://example.com/a.schema.json',
    'https://example.com/b.schema.json',
  ]);
});

test('a non-object associations value yields nothing', () => {
  assert.deepEqual(resolveTomlSchemaUris('title = "x"\n', tomlPath, 'nope'), []);
});

test('a relative reference resolves against the base directory as a file URI', () => {
  const base = path.join(path.sep, 'project', 'embedded');
  assert.equal(resolveSchemaReference('../quiz.schema.json', base), fileUri(base, '../quiz.schema.json'));
  assert.equal(resolveSchemaReference('quiz.schema.json', base), fileUri(base, 'quiz.schema.json'));
  assert.equal(resolveSchemaReference('  ./schemas/quiz.json  ', base), fileUri(base, 'schemas/quiz.json'));
});

test('absolute http(s) and file URIs are returned unchanged', () => {
  const base = path.join(path.sep, 'project');
  for (const uri of [
    'https://example.com/a.schema.json',
    'http://example.com/a.schema.json',
    'file:///schemas/a.schema.json',
    'urn:example:a',
  ]) {
    assert.equal(resolveSchemaReference(uri, base), uri);
  }
});

test('a fragment-only or empty reference names no document', () => {
  const base = path.join(path.sep, 'project');
  assert.equal(resolveSchemaReference('#/definitions/quiz', base), undefined);
  assert.equal(resolveSchemaReference('   ', base), undefined);
});

test('a Windows drive path is a path, not a URI scheme', () => {
  if (process.platform !== 'win32') {
    return;
  }
  const resolved = resolveSchemaReference('C:\\schemas\\quiz.schema.json', 'C:\\project');
  assert.ok(resolved !== undefined && resolved.startsWith('file:'), `expected a file URI, got ${resolved}`);
  assert.ok(resolved.includes('schemas/quiz.schema.json'));
});

test('a relative $schema resolves against the document directory', () => {
  const documentPath = path.join(path.sep, 'project', 'embedded', 'quiz.json');
  const text = '{"$schema": "../quiz.schema.json"}';
  assert.deepEqual(resolveJsonSchemaUris(text, documentPath, []), [
    fileUri(path.dirname(documentPath), '../quiz.schema.json'),
  ]);
});

test('a relative json.schemas url resolves against the workspace folder', () => {
  const documentPath = path.join(path.sep, 'project', 'embedded', 'quiz.json');
  const workspace = path.join(path.sep, 'project');
  const text = '{"title": "x"}';
  const settings = [{ fileMatch: '*.json', url: './schemas/quiz.schema.json' }];
  assert.deepEqual(resolveJsonSchemaUris(text, documentPath, settings, workspace), [
    fileUri(workspace, 'schemas/quiz.schema.json'),
  ]);
  // Without a workspace folder the document directory is the fallback base.
  assert.deepEqual(resolveJsonSchemaUris(text, documentPath, settings), [
    fileUri(path.dirname(documentPath), 'schemas/quiz.schema.json'),
  ]);
});

test('a relative #:schema resolves against the document directory', () => {
  const documentPath = path.join(path.sep, 'project', 'embedded', 'quiz.toml');
  const text = '#:schema ../quiz.schema.json\ntitle = "x"\n';
  assert.deepEqual(resolveTomlSchemaUris(text, documentPath, {}), [
    fileUri(path.dirname(documentPath), '../quiz.schema.json'),
  ]);
});

test('a relative association value resolves against the workspace folder', () => {
  const documentPath = path.join(path.sep, 'project', 'embedded', 'quiz.toml');
  const workspace = path.join(path.sep, 'project');
  const settings = { 'quiz\\.toml$': './schemas/quiz.schema.json' };
  assert.deepEqual(resolveTomlSchemaUris('title = "x"\n', documentPath, settings, workspace), [
    fileUri(workspace, 'schemas/quiz.schema.json'),
  ]);
});

test('an absolute schema reference is never rebased', () => {
  const text = '{"$schema": "https://example.com/a.schema.json"}';
  const settings = [{ fileMatch: '*.json', url: 'file:///schemas/b.schema.json' }];
  assert.deepEqual(resolveJsonSchemaUris(text, jsonPath, settings, 'C:\\project'), [
    'https://example.com/a.schema.json',
    'file:///schemas/b.schema.json',
  ]);
});

test('the disabled setting skips the document for both kinds', () => {
  const json = '{"$schema": "../quiz.schema.json"}';
  const toml = '#:schema ../quiz.schema.json\ntitle = "x"\n';
  assert.deepEqual(
    planDocumentSchemas({
      kind: 'json',
      text: json,
      filePath: jsonPath,
      enabled: false,
      settings: [],
    }),
    { status: 'disabled' },
  );
  assert.deepEqual(
    planDocumentSchemas({
      kind: 'toml',
      text: toml,
      filePath: tomlPath,
      enabled: false,
      settings: {},
    }),
    { status: 'disabled' },
  );
});

test('a document with no association plans no schemas', () => {
  assert.deepEqual(
    planDocumentSchemas({
      kind: 'json',
      text: '{"title": "x"}',
      filePath: jsonPath,
      enabled: true,
      settings: [],
    }),
    { status: 'ready', uris: [] },
  );
  assert.deepEqual(
    planDocumentSchemas({
      kind: 'toml',
      text: 'title = "x"\n',
      filePath: tomlPath,
      enabled: true,
      settings: {},
    }),
    { status: 'ready', uris: [] },
  );
});

test('an enabled document plans its resolved association', () => {
  const text = '{"$schema": "../quiz.schema.json"}';
  assert.deepEqual(
    planDocumentSchemas({
      kind: 'json',
      text,
      filePath: jsonPath,
      enabled: true,
      settings: [],
    }),
    { status: 'ready', uris: [fileUri(path.dirname(jsonPath), '../quiz.schema.json')] },
  );
});
