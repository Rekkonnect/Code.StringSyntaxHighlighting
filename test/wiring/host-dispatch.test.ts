import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { allHosts, findHostByLanguageId, findHostStub, hosts } from '../../src/hosts';
import { findRepoRoot } from '../../src/treesitter/runtime';
import { loadManifest } from '../../src/treesitter/manifest';

// Compiled to out/test/wiring, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

/**
 * The engine routes a document by looking its language id up in the host
 * registry. These tests pin that registry contract without VS Code: a shipped
 * host is reachable by every language id it declares, an unshipped stub is not,
 * and no host collides with the C# or YAML paths the engine keeps.
 */
test('the registry exposes exactly the shipped hosts', () => {
  assert.deepEqual(
    hosts.map((host) => host.id),
    allHosts.filter((host) => host.shipped).map((host) => host.id),
  );
});

test('every shipped host is reachable by each of its language ids', () => {
  assert.ok(hosts.length > 0, 'no shipped host is registered');
  for (const host of hosts) {
    assert.ok(host.languageIds.length > 0, `host "${host.id}" declares no language id`);
    for (const languageId of host.languageIds) {
      assert.equal(
        findHostByLanguageId(languageId)?.id,
        host.id,
        `language id "${languageId}" does not resolve to host "${host.id}"`,
      );
      // The lookup is case-insensitive, matching how VS Code reports ids.
      assert.equal(findHostByLanguageId(languageId.toUpperCase())?.id, host.id);
    }
  }
});

test('shipped host language ids are unique and leave C# and YAML to their own paths', () => {
  const seen = new Map<string, string>();
  for (const host of hosts) {
    for (const languageId of host.languageIds) {
      const normalized = languageId.toLowerCase();
      assert.equal(seen.get(normalized), undefined, `language id "${languageId}" is declared twice`);
      seen.set(normalized, host.id);
      assert.notEqual(normalized, 'csharp', 'a host must not claim the C# language id');
      assert.notEqual(normalized, 'yaml', 'a host must not claim the YAML language id');
    }
  }
});

test('every shipped host names a grammar the manifest lists', () => {
  const manifest = loadManifest(root);
  assert.equal(manifest.ok, true, `the grammar manifest could not be read: ${manifest.error ?? ''}`);
  const ids = new Set(manifest.manifest?.grammars.map((entry) => entry.id) ?? []);
  for (const host of hosts) {
    assert.ok(ids.has(host.grammarId), `host "${host.id}" names unknown grammar "${host.grammarId}"`);
  }
});

test('an unshipped host stub is not exposed or resolvable', () => {
  // Vacuous once every host ships; the rule still applies to any future stub.
  for (const stub of allHosts.filter((host) => !host.shipped)) {
    assert.equal(findHostStub(stub.id)?.id, stub.id);
    assert.equal(
      hosts.some((host) => host.id === stub.id),
      false,
      `unshipped host "${stub.id}" is exposed by the registry`,
    );
    for (const languageId of stub.languageIds) {
      assert.equal(
        findHostByLanguageId(languageId),
        undefined,
        `unshipped host "${stub.id}" is reachable by language id "${languageId}"`,
      );
    }
  }
});
test('the repository root the runtime walks from is this checkout', () => {
  assert.equal(path.resolve(findRepoRoot()), root);
});
