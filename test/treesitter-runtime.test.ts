import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  detectOffsetUnit,
  findRepoRoot,
  getRuntime,
  loadRuntime,
  resetRuntimeForTests,
  toVSCodeOffset,
} from '../src/treesitter';

function scratch(): string {
  return mkdtempSync(path.join(tmpdir(), 'el00a-runtime-'));
}

function writeVendor(root: string, moduleSource: string): void {
  const vendor = path.join(root, 'vendor', 'web-tree-sitter');
  const grammars = path.join(root, 'grammars');
  const queries = path.join(grammars, 'queries');
  for (const dir of [vendor, grammars, queries]) {
    rmSync(dir, { recursive: true, force: true });
  }
  // mkdtempSync created the root; recreate the directories we need.
  const { mkdirSync } = require('node:fs') as typeof import('node:fs');
  mkdirSync(vendor, { recursive: true });
  mkdirSync(queries, { recursive: true });
  writeFileSync(path.join(vendor, 'web-tree-sitter.wasm'), 'stub wasm');
  writeFileSync(path.join(vendor, 'web-tree-sitter.cjs'), moduleSource);
}

function writeManifest(root: string, grammars: Array<{ id: string; file: string }>): void {
  const { mkdirSync, writeFileSync: write } = require('node:fs') as typeof import('node:fs');
  mkdirSync(path.join(root, 'grammars'), { recursive: true });
  write(
    path.join(root, 'grammars', 'manifest.json'),
    JSON.stringify({
      version: 1,
      grammars: grammars.map((entry) => ({ ...entry, bytes: 7, sha256: 'x', source: 'stub', license: 'MIT' })),
    }),
  );
  for (const entry of grammars) {
    write(path.join(root, 'grammars', entry.file), 'grammar bytes');
  }
}

/** A stub binding that mimics the 0.27.1 class namespace. */
const stubBinding = `
class Parser {
  static async init() {}
  setLanguage(language) { this.language = language; }
  parse(text) { return { rootNode: { type: 'document', startIndex: 0, endIndex: text.length, text } }; }
}
class Language {
  static async load(bytes) { return { bytes: Array.from(bytes).length }; }
}
class Query {
  constructor(language, source) { this.language = language; this.source = source; }
  get captureNames() { return ['keyword']; }
  captures() { return []; }
}
module.exports = { Parser, Language, Query };
`;

test('the runtime fails clearly when the vendor directory is missing', async () => {
  const root = scratch();
  try {
    const runtime = await loadRuntime({ root });
    assert.equal(runtime.ready, false);
    assert.match(runtime.error ?? '', /web-tree-sitter is not vendored/);
    assert.match(runtime.error ?? '', /web-tree-sitter\.cjs/);
    assert.match(runtime.error ?? '', /vendors/);
    assert.equal(await runtime.loadGrammar('java'), undefined);
    assert.deepEqual(runtime.grammar('java'), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the runtime fails clearly when the wasm file is missing', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    const { unlinkSync } = require('node:fs') as typeof import('node:fs');
    unlinkSync(path.join(root, 'vendor', 'web-tree-sitter', 'web-tree-sitter.wasm'));
    const runtime = await loadRuntime({ root });
    assert.equal(runtime.ready, false);
    assert.match(runtime.error ?? '', /web-tree-sitter\.wasm/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the runtime fails clearly when the manifest is missing', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    const runtime = await loadRuntime({ root });
    assert.equal(runtime.ready, false);
    assert.match(runtime.error ?? '', /manifest/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the runtime fails clearly when the manifest is malformed', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    const { mkdirSync, writeFileSync: write } = require('node:fs') as typeof import('node:fs');
    mkdirSync(path.join(root, 'grammars'), { recursive: true });
    write(path.join(root, 'grammars', 'manifest.json'), '{ not json');
    const runtime = await loadRuntime({ root });
    assert.equal(runtime.ready, false);
    assert.match(runtime.error ?? '', /not valid JSON/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the runtime fails clearly when the binding cannot be initialised', async () => {
  const root = scratch();
  try {
    writeVendor(root, 'module.exports = { NotParser: 1 };');
    writeManifest(root, []);
    const runtime = await loadRuntime({ root });
    assert.equal(runtime.ready, false);
    assert.match(runtime.error ?? '', /could not be initialised/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a grammar that is not in the manifest is unsupported, not fatal', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    writeManifest(root, [{ id: 'java', file: 'java.wasm' }]);
    const messages: string[] = [];
    const runtime = await loadRuntime({ root, logger: (message) => messages.push(message) });
    assert.equal(runtime.ready, true);

    assert.equal(await runtime.loadGrammar('kotlin'), undefined);
    assert.ok(runtime.failed.has('kotlin'));
    assert.equal(messages.length, 1);
    assert.match(messages[0], /"kotlin" is not listed/);

    // Asking again does not log a second time and stays unsupported.
    assert.equal(await runtime.loadGrammar('kotlin'), undefined);
    assert.equal(messages.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a grammar whose file is missing is unsupported, not fatal', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    writeManifest(root, [{ id: 'java', file: 'java.wasm' }]);
    const { unlinkSync } = require('node:fs') as typeof import('node:fs');
    unlinkSync(path.join(root, 'grammars', 'java.wasm'));
    const messages: string[] = [];
    const runtime = await loadRuntime({ root, logger: (message) => messages.push(message) });
    assert.equal(await runtime.loadGrammar('java'), undefined);
    assert.ok(runtime.failed.has('java'));
    assert.match(messages[0] ?? '', /failed to load/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('grammars load by id and are cached', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    writeManifest(root, [
      { id: 'java', file: 'java.wasm' },
      { id: 'kotlin', file: 'kotlin.wasm' },
    ]);
    const runtime = await loadRuntime({ root });
    assert.equal(runtime.ready, true);

    const java = await runtime.loadGrammar('java');
    assert.ok(java);
    assert.deepEqual(runtime.grammar('java'), java);
    // The cached instance is returned, not a second load.
    assert.equal(await runtime.loadGrammar('java'), java);
    assert.equal(runtime.failed.size, 0);

    const kotlin = await runtime.loadGrammar('kotlin');
    assert.ok(kotlin);
    assert.notEqual(kotlin, java);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the runtime parses, compiles a query and runs it', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    writeManifest(root, [{ id: 'java', file: 'java.wasm' }]);
    const runtime = await loadRuntime({ root });
    const grammar = await runtime.loadGrammar('java');

    const tree = runtime.parse(grammar!, 'select 1');
    assert.ok(tree);
    assert.equal(tree!.endIndex, 'select 1'.length);

    const query = runtime.compileQuery(grammar!, '(source_file) @keyword');
    assert.ok(query);
    assert.deepEqual(query!.captureNames, ['keyword']);

    assert.deepEqual(runtime.runQuery(query!, tree!), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a parse that throws is reported, not propagated', async () => {
  const root = scratch();
  try {
    writeVendor(
      root,
      stubBinding.replace('parse(text) { return { rootNode: { type: \'document\', startIndex: 0, endIndex: text.length, text } }; }', 'parse() { throw new Error(\'boom\'); }'),
    );
    writeManifest(root, [{ id: 'java', file: 'java.wasm' }]);
    const messages: string[] = [];
    const runtime = await loadRuntime({ root, logger: (message) => messages.push(message) });
    const grammar = await runtime.loadGrammar('java');
    assert.equal(runtime.parse(grammar!, 'select 1'), undefined);
    assert.match(messages[0] ?? '', /parsing with the "java" grammar failed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the shared runtime is loaded once and can be reset', async () => {
  const root = scratch();
  try {
    writeVendor(root, stubBinding);
    writeManifest(root, [{ id: 'java', file: 'java.wasm' }]);
    resetRuntimeForTests();
    const first = await getRuntime({ root });
    const second = await getRuntime();
    assert.equal(first, second);
    resetRuntimeForTests();
    const third = await getRuntime({ root });
    assert.notEqual(first, third);
  } finally {
    resetRuntimeForTests();
    rmSync(root, { recursive: true, force: true });
  }
});

test('findRepoRoot locates the repository root', () => {
  // Checks for the marker file, not the directory name: a checkout can be named anything.
  const root = findRepoRoot();
  assert.ok(require('node:fs').existsSync(require('node:path').join(root, 'package.json')), root);
});

test('node offsets are already UTF-16 code units', () => {
  // Measured with web-tree-sitter 0.27.1: these are the root end indices.
  assert.equal(detectOffsetUnit('a\u00e9b', 3), 'utf16');
  assert.equal(detectOffsetUnit('a\u4e2db', 3), 'utf16');
  assert.equal(detectOffsetUnit('a\u{1F600}b', 4), 'utf16');
  assert.equal(detectOffsetUnit('a\u4e2db', 5), 'bytes');
  assert.equal(detectOffsetUnit('abc', 99), 'unknown');
  assert.equal(toVSCodeOffset(7), 7);
});
