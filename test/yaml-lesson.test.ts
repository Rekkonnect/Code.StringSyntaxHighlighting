import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { analyzeYamlText, SchemaRoot } from '../src/yamlAnalyze';
import { TextAnalysis } from '../src/analyze';
import { styleAt } from '../src/style';

/**
 * Proves that the YAML pipeline colors markdown when the schema declares it.
 *
 * The user's lesson.yaml has `text` and `explanation` values under each answer.
 * The schema says they are markdown only in prose, so nothing colors them. This
 * fixture declares `contentMediaType: text/markdown` on exactly those two
 * properties, so the same document must produce markdown spans for them and
 * nothing for the properties the schema does not denote.
 */

// Compiled to out/test, so the repository root is two levels up.
const root = path.resolve(__dirname, '..', '..');
const showcasePath = path.join(root, 'showcase', 'embedded', 'LessonShowcase.yaml');
const schemaPath = path.join(root, 'showcase', 'embedded', 'lesson-markdown.schema.json');

const text = readFileSync(showcasePath, 'utf8');
const fixture: SchemaRoot = {
  uri: 'file:///' + schemaPath.split(path.sep).join('/'),
  root: JSON.parse(readFileSync(schemaPath, 'utf8')),
};

const options = {
  enabledSyntaxes: [] as string[],
  maxLiteralLength: 200000,
  schemas: [fixture],
};

const textPath = 'quiz.questions.[].answers.[].text';
const explanationPath = 'quiz.questions.[].answers.[].explanation';

function literalNamed(analysis: TextAnalysis, name: string) {
  return analysis.literals.find((literal) => literal.target.name === name);
}

/** A deep copy of `value` with every `contentMediaType` key removed. */
function withoutContentMediaType(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withoutContentMediaType);
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'contentMediaType') {
        continue;
      }
      result[key] = withoutContentMediaType(entry);
    }
    return result;
  }
  return value;
}

test('answers[].text and answers[].explanation are markdown because the schema declares contentMediaType', () => {
  const analysis = analyzeYamlText(text, options);

  const textValue = literalNamed(analysis, textPath);
  assert.ok(textValue, `the answer text value was not denoted as markdown (${textPath})`);
  assert.equal(textValue.colorizer, 'markdown');
  const bold = text.indexOf('**simpler equivalent forms**') + 3;
  assert.equal(styleAt(textValue.spans, bold)?.bold, true, 'the answer text bold span is not styled');

  const explanation = literalNamed(analysis, explanationPath);
  assert.ok(explanation, `the answer explanation value was not denoted as markdown (${explanationPath})`);
  assert.equal(explanation.colorizer, 'markdown');
  const code = text.indexOf('`foreach`') + 2;
  assert.equal(styleAt(explanation.spans, code)?.color, 'code', 'the answer explanation code span is not styled');
});

test('question_text and id are plain because the schema does not denote them as markdown', () => {
  const analysis = analyzeYamlText(text, options);
  const names = analysis.literals.map((literal) => literal.target.name ?? '');

  assert.ok(!names.some((name) => name.endsWith('question_text')), 'question_text must not be denoted');
  assert.ok(!names.some((name) => name.endsWith('.id')), 'id must not be denoted');

  const spans = analysis.literals.flatMap((literal) => literal.spans);
  const question = text.indexOf('What does lowering do');
  const id = text.indexOf('lowering-purpose');
  assert.ok(question >= 0 && id >= 0, 'the showcase must contain the question text and the id value');
  assert.equal(spans.some((span) => span.start <= question && question < span.end), false);
  assert.equal(spans.some((span) => span.start <= id && id < span.end), false);
});

test('the same values are plain when the schema has no contentMediaType', () => {
  const plain: SchemaRoot = { uri: fixture.uri, root: withoutContentMediaType(fixture.root) };
  const analysis = analyzeYamlText(text, { ...options, schemas: [plain] });

  assert.equal(analysis.literals.length, 0, 'nothing is denoted without contentMediaType');
  assert.equal(analysis.candidateCount, 0);
});
