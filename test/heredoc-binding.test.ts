import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnalyzeHostOptions, analyzeHostText } from '../src/denotation';
import { rubyHost } from '../src/hosts/ruby';
import { TreeSitterRuntime } from '../src/treesitter';

/** SQL is a hand-written colorizer, so no grammar is needed. */
function runtime(): TreeSitterRuntime {
  return {
    ready: false,
    error: 'not used',
    root: '.',
    failed: new Set<string>(),
    loadGrammar: async () => undefined,
    grammar: () => undefined,
    parse: () => undefined,
    compileQuery: () => undefined,
    runQuery: () => [],
  };
}

function options(): AnalyzeHostOptions {
  return {
    host: rubyHost,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtime(),
  };
}

test('an identifier that names no language leaves the heredoc to its call site', async () => {
  const text = 'rows = User.find_by_sql(<<-NOT\n  SELECT id FROM users\n  NOT\n)';
  const analysis = await analyzeHostText(text, options());
  const literal = analysis.literals[0];
  assert.equal(literal?.reason, 'call-site', 'NOT is not a language, so find_by_sql binds it');
  assert.equal(literal?.syntax, 'sql');
  assert.ok((literal?.spans.length ?? 0) > 0, 'the bound sql body is colored');
});

test('an identifier that names sql denotes the heredoc itself', async () => {
  const text = 'rows = User.find_by_sql(<<-SQL\n  SELECT id FROM users\n  SQL\n)';
  const analysis = await analyzeHostText(text, options());
  assert.equal(analysis.literals[0]?.reason, 'heredoc');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('a lower-case identifier that names sql denotes the heredoc itself', async () => {
  const text = 'rows = User.find_by_sql(<<-sql\n  SELECT id FROM users\n  sql\n)';
  const analysis = await analyzeHostText(text, options());
  assert.equal(analysis.literals[0]?.reason, 'heredoc');
  assert.equal(analysis.literals[0]?.syntax, 'sql');
});

test('an identifier that names no language and has no call site is reported unsupported and not colored', async () => {
  const text = 'note = <<-NOT\n  SELECT id FROM users\n  NOT\n';
  const analysis = await analyzeHostText(text, options());
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0]?.reason, 'unsupported-syntax');
  assert.deepEqual(analysis.literals[0]?.spans, []);
});

test('a lower-case identifier that names no language is reported unsupported and not colored', async () => {
  const text = 'note = <<-not\n  SELECT id FROM users\n  not\n';
  const analysis = await analyzeHostText(text, options());
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0]?.reason, 'unsupported-syntax');
  assert.deepEqual(analysis.literals[0]?.spans, []);
});
