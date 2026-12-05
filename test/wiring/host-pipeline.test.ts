import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { analyzeHostText } from '../../src/denotation';
import { findHostByLanguageId } from '../../src/hosts';
import { TreeSitterRuntime } from '../../src/treesitter';
import { embeddingSources, screenshotCatalog, EmbeddingSource } from '../screenshots/catalog';

// Compiled to out/test/wiring, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

/**
 * The wiring proof for the host sources: for every embedding source, the host
 * that owns the showcase produces a literal whose reason is the mechanism the
 * source names and whose colorizer is the entry's syntax. This runs the same
 * registry lookup the engine performs, then the host pipeline, without VS Code.
 *
 * Every syntax in these showcases is a hand-written colorizer, so no grammar is
 * loaded and a stub runtime is enough.
 */
const stubRuntime = {
  loadGrammar: async () => undefined,
} as unknown as TreeSitterRuntime;

function expectedReason(source: EmbeddingSource): string {
  if (source === 'csharp-attribute') {
    return 'attribute';
  }
  if (source === 'yaml-schema') {
    return 'schema';
  }
  if (source.endsWith('-directive')) {
    return 'comment-directive';
  }
  if (source.endsWith('-annotation')) {
    return 'annotation';
  }
  if (source.endsWith('-tagged-template')) {
    return 'tagged-template';
  }
  if (source.endsWith('-heredoc')) {
    return 'heredoc';
  }
  if (source.endsWith('-call-site')) {
    return 'call-site';
  }
  return source;
}

// Schema-driven document sources (YAML, JSON, TOML) are proven by their own
// document pipelines, not by a host adapter.
// A markdown fence is proven inside a markdown literal (C# or Java), not by a host adapter.
const documentSources = ['csharp-attribute', 'yaml-schema', 'json-schema', 'toml-schema', 'markdown-fence'];
const hostSources = embeddingSources.filter((source) => !documentSources.includes(source));

test('every host embedding source is proven by its showcase through the host pipeline', async () => {
  for (const source of hostSources) {
    const entries = screenshotCatalog.filter((entry) => entry.source === source);
    assert.ok(entries.length > 0, `no catalog entry for source "${source}"`);

    for (const entry of entries) {
      const text = readFileSync(path.join(root, 'showcase', entry.showcase), 'utf8');
      const host = findHostByLanguageId(languageIdOf(entry.showcase));
      assert.ok(host, `no shipped host handles ${entry.showcase}`);

      const analysis = await analyzeHostText(text, {
        host,
        enabledSyntaxes: [],
        inferFromCallSites: true,
        maxLiteralLength: 200000,
        runtime: stubRuntime,
      });

      const proven = analysis.literals.some(
        (literal) => literal.reason === expectedReason(source) && literal.colorizer === entry.syntax,
      );
      assert.ok(
        proven,
        `${entry.showcase}: no ${expectedReason(source)} literal colorized as ${entry.syntax}. ` +
          `Found: ${analysis.literals.map((literal) => `${literal.reason}:${literal.colorizer}`).join(', ') || 'none'}`,
      );
    }
  }
});

/** The VS Code language id for a showcase file, from its extension. */
function languageIdOf(showcase: string): string {
  const extension = path.extname(showcase).toLowerCase();
  switch (extension) {
    case '.java':
      return 'java';
    case '.kt':
      return 'kotlin';
    case '.py':
      return 'python';
    case '.rb':
      return 'ruby';
    case '.js':
      return 'javascript';
    case '.ts':
      return 'typescript';
    case '.tsx':
      return 'typescriptreact';
    case '.go':
      return 'go';
    case '.rs':
      return 'rust';
    case '.ex':
    case '.exs':
      return 'elixir';
    default:
      return extension.replace(/^\./, '');
  }
}
