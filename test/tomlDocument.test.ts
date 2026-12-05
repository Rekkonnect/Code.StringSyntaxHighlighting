import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeTomlText } from '../src/tomlDocument';
import { styleAt } from '../src/style';
import { getRuntime } from '../src/treesitter';
import type { SchemaRoot } from '../src/yamlAnalyze';

const schemaUri = 'file:///schemas/config.schema.json';

const configSchema: SchemaRoot = {
  uri: schemaUri,
  root: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      readme: { type: 'string', contentMediaType: 'text/markdown' },
      owner: {
        type: 'object',
        properties: {
          bio: { type: 'string', format: 'markdown' },
        },
      },
    },
  },
};

const options = {
  enabledSyntaxes: [] as string[],
  maxLiteralLength: 200000,
  schemas: [configSchema],
};

const sample = [
  '#:schema file:///schemas/config.schema.json',
  'title = "demo"',
  'readme = """',
  '# Hello',
  '',
  '**Read** the [docs](https://example.com).',
  '"""',
  '[owner]',
  'bio = "Why *embedded* strings?"',
  'note = "not denoted"',
  '',
].join('\n');

/** Runs the document through the real toml grammar. */
async function analyze(text: string, overrides: Partial<typeof options> = {}) {
  return analyzeTomlText(text, { ...options, ...overrides, runtime: await getRuntime() });
}

test('highlights a multi-line TOML string whose schema denotes markdown', async () => {
  const analysis = await analyze(sample);
  const readme = analysis.literals.find((literal) => literal.target.name === 'readme');

  assert.ok(readme);
  assert.equal(readme.reason, 'schema');
  assert.equal(readme.colorizer, 'markdown');
  assert.equal(readme.definition, schemaUri);
  const heading = sample.indexOf('# Hello');
  assert.equal(styleAt(readme.spans, heading + 2)?.color, 'keyword');
});

test('a table property is matched through its path', async () => {
  const analysis = await analyze(sample);
  const bio = analysis.literals.find((literal) => literal.target.name === 'owner.bio');

  assert.ok(bio);
  assert.equal(bio.colorizer, 'markdown');
  const emphasis = sample.indexOf('*embedded*');
  assert.equal(styleAt(bio.spans, emphasis + 1)?.italic, true);
});

test('a plain TOML string is not highlighted', async () => {
  const analysis = await analyze(sample);
  assert.deepEqual(
    analysis.literals.map((literal) => literal.target.name),
    ['readme', 'owner.bio'],
  );
  assert.equal(analysis.candidateCount, 2);
});

test('an escaped newline in a basic string maps spans to the source characters', async () => {
  const text = 'readme = "**bold**\\n\\ntext"\n';
  const analysis = await analyze(text);
  const readme = analysis.literals.find((literal) => literal.target.name === 'readme');

  assert.ok(readme);
  const boldWord = text.indexOf('bold');
  const body = text.indexOf('text');
  assert.equal(styleAt(readme.spans, boldWord)?.bold, true, 'the bold word keeps its emphasis');
  assert.equal(styleAt(readme.spans, body)?.color, 'fg', 'the text after the escaped newlines is styled');
  assert.ok(readme.spans.some((span) => span.start === body && span.end === body + 4), 'the text span starts after the escaped newlines');
});

test('a multi-line string carries the inlay hint after its opening delimiter', async () => {
  const analysis = await analyze(sample);
  const readme = analysis.literals.find((literal) => literal.target.name === 'readme');
  const bio = analysis.literals.find((literal) => literal.target.name === 'owner.bio');

  assert.ok(readme);
  assert.equal(readme.hintOffset, readme.literal.contentStart);
  assert.equal(bio?.hintOffset, undefined);
});

test('a literal string is highlighted when denoted', async () => {
  const text = "readme = '# Title'\n";
  const analysis = await analyze(text);
  const readme = analysis.literals.find((literal) => literal.target.name === 'readme');

  assert.ok(readme);
  const heading = text.indexOf('# Title');
  assert.equal(styleAt(readme.spans, heading + 2)?.color, 'keyword');
});

test('a multi-line literal string is highlighted and carries the hint', async () => {
  const text = "readme = '''\n# Title\n\nBody\n'''\n";
  const analysis = await analyze(text);
  const readme = analysis.literals.find((literal) => literal.target.name === 'readme');

  assert.ok(readme);
  assert.equal(readme.hintOffset, readme.literal.contentStart);
  const heading = text.indexOf('# Title');
  assert.equal(styleAt(readme.spans, heading + 2)?.color, 'keyword');
});

test('a dotted key extends the path', async () => {
  const text = 'owner.bio = "Why *embedded* strings?"\n';
  const analysis = await analyze(text);
  const bio = analysis.literals.find((literal) => literal.target.name === 'owner.bio');
  assert.ok(bio);
  assert.equal(bio.colorizer, 'markdown');
});

test('an array item is matched through the sequence path', async () => {
  const schema: SchemaRoot = {
    uri: 'memory:array',
    root: {
      properties: {
        docs: { type: 'array', items: { type: 'string', contentMediaType: 'text/markdown' } },
      },
    },
  };
  const text = 'docs = ["# One", "# Two"]\n';
  const analysis = await analyze(text, { schemas: [schema] });
  assert.equal(analysis.literals.length, 2);
  assert.ok(analysis.literals.every((literal) => literal.target.name === 'docs.[]'));
});

test('a document without a schema association is never highlighted', async () => {
  const analysis = await analyze(sample, { schemas: [] });
  assert.equal(analysis.literals.length, 0);
  assert.equal(analysis.candidateCount, 0);
  assert.deepEqual(analysis.unresolved, []);
});

test('enabledSyntaxes excludes denoted languages that are not enabled', async () => {
  const analysis = await analyze(sample, { enabledSyntaxes: ['yaml'] });
  assert.equal(analysis.literals.length, 0);
});

test('overlong values are skipped', async () => {
  const analysis = await analyze(sample, { maxLiteralLength: 10 });
  assert.equal(analysis.literals.length, 0);
});

test('a value denoted as two languages is left alone', async () => {
  const ambiguous: SchemaRoot = {
    uri: 'memory:ambiguous',
    root: {
      properties: {
        text: {
          oneOf: [{ contentMediaType: 'text/markdown' }, { contentMediaType: 'application/sql' }],
        },
      },
    },
  };
  const analysis = await analyze('text = "# Hi"\n', { schemas: [ambiguous] });
  assert.equal(analysis.literals.length, 0);
});

test('a missing toml grammar yields no literals instead of crashing', async () => {
  const failing = { ...(await getRuntime()), loadGrammar: async () => undefined };
  const analysis = await analyzeTomlText(sample, { ...options, runtime: failing });
  assert.deepEqual(analysis, { literals: [], unresolved: [], candidateCount: 0 });
});
