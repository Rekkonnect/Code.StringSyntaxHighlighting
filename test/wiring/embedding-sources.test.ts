import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { supportedSyntaxIds } from '../../src/syntaxes';
import { embeddingSources, screenshotCatalog } from '../screenshots/catalog';

// Compiled to out/test/wiring, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

/**
 * The screenshot suite owns the `embeddingSources` list and the proof mapping.
 * These tests pin the shared contract: every embedding source a catalog
 * fragment introduces is named in `embeddingSources`, every named source has at
 * least one catalog entry, and every entry names a supported syntax and a
 * showcase file that exists.
 */

/** The host-introduced source ids the catalog must list. */
const hostSources = [
  'java-comment-directive',
  'java-annotation',
  'java-call-site',
  'kotlin-comment-directive',
  'kotlin-annotation',
  'kotlin-call-site',
  'python-directive',
  'python-call-site',
  'ruby-directive',
  'ruby-heredoc',
  'ruby-call-site',
  'javascript-tagged-template',
  'javascript-comment-directive',
  'javascript-call-site',
  'typescript-tagged-template',
  'typescript-comment-directive',
  'typescript-call-site',
  'go-call-site',
  'rust-call-site',
] as const;

test('every catalog entry source is listed in embeddingSources', () => {
  for (const entry of screenshotCatalog) {
    assert.ok(
      embeddingSources.includes(entry.source),
      `catalog entry ${entry.file} uses source "${entry.source}" which is not in embeddingSources`,
    );
  }
});

test('every embedding source has at least one catalog entry', () => {
  for (const source of embeddingSources) {
    assert.ok(
      screenshotCatalog.some((entry) => entry.source === source),
      `embedding source "${source}" has no catalog entry`,
    );
  }
});

test('the host-introduced embedding sources are all listed', () => {
  for (const source of hostSources) {
    assert.ok(
      embeddingSources.includes(source as (typeof embeddingSources)[number]),
      `host embedding source "${source}" is missing from embeddingSources`,
    );
  }
});

test('every catalog entry names a supported syntax and an existing showcase', () => {
  for (const entry of screenshotCatalog) {
    assert.ok(
      supportedSyntaxIds.includes(entry.syntax),
      `unknown syntax "${entry.syntax}" in ${entry.file}`,
    );
    assert.ok(
      existsSync(path.join(root, 'showcase', entry.showcase)),
      `showcase/${entry.showcase} does not exist (needed for ${entry.file})`,
    );
  }
});

test('every embedding source maps to the denotation mechanism it proves', () => {
  // The screenshot suite proves a host entry by the reason the host pipeline
  // reported. A source id must name one of the mechanisms, or be one of the
  // schema-driven sources (C# attributes, YAML, JSON and TOML documents), which
  // are proven by their own pipelines.
  const mechanisms = ['-directive', '-annotation', '-tagged-template', '-heredoc', '-call-site', '-fence'];
  const schemaSources = ['csharp-attribute', 'yaml-schema', 'json-schema', 'toml-schema'];
  for (const source of embeddingSources) {
    if (schemaSources.includes(source)) {
      continue;
    }
    assert.ok(
      mechanisms.some((suffix) => source.endsWith(suffix)),
      `embedding source "${source}" does not name a denotation mechanism`,
    );
  }
});
