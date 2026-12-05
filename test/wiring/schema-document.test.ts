import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { planDocumentSchemas, SchemaDocumentKind } from '../../src/documentSchemas';
import { analyzeJsonText } from '../../src/jsonDocument';
import { analyzeTomlText } from '../../src/tomlDocument';
import { getRuntime } from '../../src/treesitter';
import type { SchemaRoot } from '../../src/yamlAnalyze';
import { screenshotCatalog } from '../screenshots/catalog';

// Compiled to out/test/wiring, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

/**
 * The wiring proof for the schema-driven document sources: a catalog showcase
 * goes through the same pure association plan the engine runs, its relative
 * schema reference resolves to a file committed in the repository, and the
 * document pipeline then highlights a value with the reason and colorizer the
 * catalog entry names.
 *
 * No VS Code: the plan is pure, the schema is read from disk, and the grammar
 * comes from the repository's vendored runtime.
 */
const documentSources = ['json-schema', 'toml-schema'] as const;

function kindOf(source: string): SchemaDocumentKind {
  return source === 'json-schema' ? 'json' : 'toml';
}

/** The settings value an editor would hold when it has no association. */
function emptySettings(kind: SchemaDocumentKind): unknown {
  return kind === 'json' ? [] : {};
}

test('every schema document showcase resolves its reference to a committed schema', async () => {
  const runtime = await getRuntime();

  for (const source of documentSources) {
    const entries = screenshotCatalog.filter((entry) => entry.source === source);
    assert.ok(entries.length > 0, `no catalog entry for source "${source}"`);

    for (const entry of entries) {
      const filePath = path.join(root, 'showcase', entry.showcase);
      const text = readFileSync(filePath, 'utf8');
      const kind = kindOf(source);

      const plan = planDocumentSchemas({
        kind,
        text,
        filePath,
        workspaceFolder: path.join(root, 'showcase'),
        enabled: true,
        settings: emptySettings(kind),
      });
      assert.equal(plan.status, 'ready', `${entry.showcase}: the plan is disabled`);
      assert.equal(plan.status === 'ready' && plan.uris.length, 1, `${entry.showcase}: expected one schema URI`);

      const [uri] = plan.status === 'ready' ? plan.uris : [];
      assert.ok(uri.startsWith('file:'), `${entry.showcase}: "${uri}" is not a file URI`);
      const schemaPath = fileURLToPath(uri);
      assert.ok(existsSync(schemaPath), `${entry.showcase}: schema ${schemaPath} is not in the repository`);

      const schema: SchemaRoot = { uri, root: JSON.parse(readFileSync(schemaPath, 'utf8')) };
      const options = {
        enabledSyntaxes: [] as string[],
        maxLiteralLength: 200000,
        schemas: [schema],
        runtime,
      };
      const analysis = kind === 'json' ? await analyzeJsonText(text, options) : await analyzeTomlText(text, options);

      const proof = analysis.literals.find(
        (literal) => literal.reason === 'schema' && literal.colorizer === entry.syntax && literal.spans.length > 0,
      );
      assert.ok(
        proof,
        `${entry.showcase}: no schema literal colorized as ${entry.syntax}. ` +
          `Found: ${analysis.literals.map((literal) => `${literal.reason}:${literal.colorizer}`).join(', ') || 'none'}`,
      );
    }
  }
});

test('the disabled setting leaves both document kinds unanalyzed', async () => {
  const runtime = await getRuntime();
  const showcase = screenshotCatalog.find((entry) => entry.source === 'json-schema');
  assert.ok(showcase);
  const filePath = path.join(root, 'showcase', showcase.showcase);
  const text = readFileSync(filePath, 'utf8');

  for (const kind of ['json', 'toml'] as const) {
    assert.deepEqual(
      planDocumentSchemas({ kind, text, filePath, enabled: false, settings: emptySettings(kind) }),
      { status: 'disabled' },
    );

    // With the setting off the engine never loads a schema, so the document is
    // analyzed with no roots and yields no literal.
    const options = {
      enabledSyntaxes: [] as string[],
      maxLiteralLength: 200000,
      schemas: [] as SchemaRoot[],
      runtime,
    };
    const analysis = kind === 'json' ? await analyzeJsonText(text, options) : await analyzeTomlText(text, options);
    assert.equal(analysis.literals.length, 0, `${kind}: a disabled document produced a literal`);
    assert.deepEqual(analysis.unresolved, []);
  }
});

test('a document with no association is never highlighted', async () => {
  const runtime = await getRuntime();
  const cases = [
    { kind: 'json' as const, text: '{"instructions": "# Title\\n\\n**bold**"}', filePath: path.join(root, 'showcase', 'plain.json') },
    { kind: 'toml' as const, text: 'instructions = """# Title\n\n**bold**"""\n', filePath: path.join(root, 'showcase', 'plain.toml') },
  ];

  for (const item of cases) {
    assert.deepEqual(
      planDocumentSchemas({
        kind: item.kind,
        text: item.text,
        filePath: item.filePath,
        enabled: true,
        settings: emptySettings(item.kind),
      }),
      { status: 'ready', uris: [] },
    );

    const options = {
      enabledSyntaxes: [] as string[],
      maxLiteralLength: 200000,
      schemas: [] as SchemaRoot[],
      runtime,
    };
    const analysis =
      item.kind === 'json' ? await analyzeJsonText(item.text, options) : await analyzeTomlText(item.text, options);
    assert.equal(analysis.literals.length, 0, `${item.kind}: a document without an association was highlighted`);
    assert.equal(analysis.candidateCount, 0);
  }
});
