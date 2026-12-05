import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeJsonText } from '../src/jsonDocument';
import { styleAt } from '../src/style';
import { getRuntime } from '../src/treesitter';
import type { SchemaRoot } from '../src/yamlAnalyze';

const schemaUri = 'file:///schemas/quiz.schema.json';

const quizSchema: SchemaRoot = {
  uri: schemaUri,
  root: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      instructions: { type: 'string', contentMediaType: 'text/markdown' },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            prompt: { type: 'string', format: 'markdown' },
            answer: { type: 'string' },
          },
        },
      },
    },
  },
};

const options = {
  enabledSyntaxes: [] as string[],
  maxLiteralLength: 200000,
  schemas: [quizSchema],
};

const sample = JSON.stringify(
  {
    title: 'Roslyn',
    instructions: '# Introduction\n\n**Read** the [docs](https://example.com).',
    questions: [{ prompt: 'Why *embedded* strings?', answer: 'because' }],
    note: '# not denoted',
  },
  null,
  2,
);

/** Runs the document through the real json grammar. */
async function analyze(text: string, overrides: Partial<typeof options> = {}) {
  return analyzeJsonText(text, { ...options, ...overrides, runtime: await getRuntime() });
}

test('highlights a JSON string whose schema denotes markdown', async () => {
  const analysis = await analyze(sample);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');

  assert.ok(instructions);
  assert.equal(instructions.reason, 'schema');
  assert.equal(instructions.colorizer, 'markdown');
  assert.equal(instructions.definition, schemaUri);
  const heading = sample.indexOf('# Introduction');
  assert.equal(styleAt(instructions.spans, heading + 2)?.color, 'keyword');
});

test('a JSONC document with comments still finds its denoted values', async () => {
  const text = `{
  // a line comment
  "instructions": "# Introduction\\n\\n**Read** the docs.",
  /* a block comment */
  "note": "plain"
}`;
  const analysis = await analyze(text);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');

  assert.ok(instructions, 'the JSONC instructions value was not analyzed');
  assert.equal(instructions.colorizer, 'markdown');
  const heading = text.indexOf('# Introduction');
  assert.equal(styleAt(instructions.spans, heading + 2)?.color, 'keyword');
  assert.ok(!analysis.literals.some((literal) => literal.target.name === 'note'));
});

test('array items are matched through the sequence path', async () => {
  const analysis = await analyze(sample);
  const prompt = analysis.literals.find((literal) => literal.target.name === 'questions.[].prompt');

  assert.ok(prompt);
  assert.equal(prompt.colorizer, 'markdown');
  const emphasis = sample.indexOf('*embedded*');
  assert.equal(styleAt(prompt.spans, emphasis + 1)?.italic, true);
});

test('a plain string is not highlighted', async () => {
  const analysis = await analyze(sample);
  assert.deepEqual(
    analysis.literals.map((literal) => literal.target.name),
    ['instructions', 'questions.[].prompt'],
  );
  assert.equal(analysis.candidateCount, 2);
});

test('an escaped newline maps spans to the source characters', async () => {
  const text = '{"instructions": "**bold**\\n\\ntext"}';
  const analysis = await analyze(text);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');

  assert.ok(instructions);
  const boldWord = text.indexOf('bold');
  const body = text.indexOf('text');
  assert.equal(styleAt(instructions.spans, boldWord)?.bold, true, 'the bold word keeps its emphasis');
  assert.equal(styleAt(instructions.spans, body)?.color, 'fg', 'the text after the escaped newlines is styled');
  assert.ok(instructions.spans.some((span) => span.start === body && span.end === body + 4), 'the text span starts after the escaped newlines');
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
  const analysis = await analyze('{"text": "# Hi"}', { schemas: [ambiguous] });
  assert.equal(analysis.literals.length, 0);
});

test('the schema path is the target, and the definition is the schema uri', async () => {
  const analysis = await analyze(sample);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');
  assert.equal(instructions?.target.kind, 'schemaPath');
  assert.equal(instructions?.definition, schemaUri);
});

test('a missing json grammar yields no literals instead of crashing', async () => {
  const failing = { ...(await getRuntime()), loadGrammar: async () => undefined };
  const analysis = await analyzeJsonText(sample, { ...options, runtime: failing });
  assert.deepEqual(analysis, { literals: [], unresolved: [], candidateCount: 0 });
});
