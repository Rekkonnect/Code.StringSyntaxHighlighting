import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRepoRoot, loadRuntime } from '../src/treesitter/runtime';

// Loads the grammars exactly as they are vendored, not from fixtures. This guards
// the manifest shape (a bare array in grammars/manifest.json) and the
// repository-relative file paths, which the fixture-based tests did not cover.
test('the vendored manifest loads its grammars through the runtime', async () => {
  const runtime = await loadRuntime({ root: findRepoRoot() });
  for (const id of ['css', 'json', 'java', 'xpath']) {
    const grammar = await runtime.loadGrammar(id);
    assert.ok(grammar, `${id} must load from the vendored manifest`);
  }
  assert.equal(await runtime.loadGrammar('no-such-grammar'), undefined);
});
