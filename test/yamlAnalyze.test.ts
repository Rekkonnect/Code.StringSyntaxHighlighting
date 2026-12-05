import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeYamlText, SchemaRoot } from '../src/yamlAnalyze';
import { styleAt } from '../src/style';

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

const sample = [
  'title: Roslyn',
  'instructions: |',
  '  # Introduction',
  '',
  '  **Read** the [docs](https://example.com).',
  'questions:',
  '  - prompt: |',
  '      Why *embedded* strings?',
  '    answer: because',
  'note: |',
  '  # not denoted',
  '',
].join('\n');

test('highlights a block scalar whose schema denotes markdown', () => {
  const analysis = analyzeYamlText(sample, options);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');

  assert.ok(instructions);
  assert.equal(instructions.reason, 'schema');
  assert.equal(instructions.colorizer, 'markdown');
  assert.equal(instructions.definition, schemaUri);
  assert.equal(styleAt(instructions.spans, sample.indexOf('# Introduction') + 2)?.color, 'keyword');
  assert.equal(styleAt(instructions.spans, sample.indexOf('**Read**') + 2)?.bold, true);
  assert.equal(styleAt(instructions.spans, sample.indexOf('[docs]') + 1)?.color, 'link');
});

test('the header of a block scalar is muted and carries the syntax hint', () => {
  const analysis = analyzeYamlText(sample, options);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');

  assert.ok(instructions);
  assert.equal(instructions.hintOffset, sample.indexOf('|') + 1);
  assert.equal(styleAt(instructions.spans, sample.indexOf('|'))?.color, 'muted');
});

test('array items are matched through the sequence path', () => {
  const analysis = analyzeYamlText(sample, options);
  const prompt = analysis.literals.find((literal) => literal.target.name === 'questions.[].prompt');

  assert.ok(prompt);
  assert.equal(prompt.colorizer, 'markdown');
  assert.equal(styleAt(prompt.spans, sample.indexOf('*embedded*') + 1)?.italic, true);
});

test('values without an explicit denotation are not highlighted', () => {
  const analysis = analyzeYamlText(sample, options);
  const names = analysis.literals.map((literal) => literal.target.name);

  assert.deepEqual(names, ['instructions', 'questions.[].prompt']);
  assert.equal(analysis.candidateCount, 2);
});

test('enabledSyntaxes excludes denoted languages that are not enabled', () => {
  const analysis = analyzeYamlText(sample, { ...options, enabledSyntaxes: ['yaml'] });
  assert.equal(analysis.literals.length, 0);
});

test('overlong values are skipped', () => {
  const analysis = analyzeYamlText(sample, { ...options, maxLiteralLength: 10 });
  assert.equal(analysis.literals.length, 0);
});

test('a value denoted as two languages is left alone', () => {
  const ambiguous: SchemaRoot = {
    uri: 'memory:ambiguous',
    root: {
      properties: {
        text: {
          oneOf: [
            { type: 'string', contentMediaType: 'text/markdown' },
            { type: 'string', contentMediaType: 'application/sql' },
          ],
        },
      },
    },
  };
  const analysis = analyzeYamlText('text: |\n  # Hi\n', { ...options, schemas: [ambiguous] });
  assert.equal(analysis.literals.length, 0);
});

test('no schemas means nothing is highlighted', () => {
  const analysis = analyzeYamlText(sample, { ...options, schemas: [] });
  assert.equal(analysis.literals.length, 0);
  assert.equal(analysis.unresolved.length, 0);
});

test('the schema path is the target, and the definition is the schema uri', () => {
  const analysis = analyzeYamlText(sample, options);
  const instructions = analysis.literals.find((literal) => literal.target.name === 'instructions');
  assert.equal(instructions?.target.kind, 'schemaPath');
  assert.equal(instructions?.definition, schemaUri);
});
