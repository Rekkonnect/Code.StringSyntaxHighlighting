import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';

// Compiled to out/test/wiring, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');
const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  name: string;
  publisher: string;
  version: string;
  license: string;
  icon?: string;
  repository?: { url?: string };
  activationEvents?: string[];
};

test('package metadata is release-ready', () => {
  assert.equal(packageJson.name, 'string-syntax-colorizer');
  assert.equal(packageJson.publisher, 'Rekkonnect');
  assert.equal(packageJson.license, 'MIT');
  assert.match(packageJson.version, /^\d+\.\d+\.\d+$/);
  assert.match(
    packageJson.repository?.url ?? '',
    /^https:\/\/github\.com\/Rekkonnect\/Code\.StringSyntaxHighlighting(\.git)?$/,
  );
  assert.ok(packageJson.icon, 'package.json has no icon');
  assert.ok(existsSync(path.join(root, packageJson.icon)), `icon not found: ${packageJson.icon}`);
});

test('activation events cover every document path that needs a language id', () => {
  for (const language of ['csharp', 'yaml', 'json', 'jsonc', 'toml', 'java', 'kotlin', 'python', 'ruby', 'go', 'rust', 'elixir']) {
    assert.ok(
      packageJson.activationEvents?.includes(`onLanguage:${language}`),
      `activationEvents is missing onLanguage:${language}`,
    );
  }
  for (const extension of ['kt', 'ex', 'exs', 'java', 'py', 'rb', 'js', 'jsx', 'ts', 'tsx', 'go', 'rs']) {
    assert.ok(
      packageJson.activationEvents?.includes(`workspaceContains:**/*.${extension}`),
      `activationEvents is missing workspaceContains:**/*.${extension}`,
    );
  }
});
