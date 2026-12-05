import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeText, TargetResolver } from '../src/analyze';
import { analyzeHostText } from '../src/denotation';
import { elixirHost } from '../src/hosts/elixir';
import { HostAdapter } from '../src/hosts/types';
import { javaHost } from '../src/hosts/java';
import { javascriptHost } from '../src/hosts/javascript';
import { kotlinHost } from '../src/hosts/kotlin';
import { findRubyLiterals, rubyHost } from '../src/hosts/ruby';
import { pythonHost } from '../src/hosts/python';
import { typescriptHost } from '../src/hosts/typescript';
import { TreeSitterRuntime } from '../src/treesitter';

/**
 * Pure tests for the native inlay hint rule, with no VS Code: one case per rule,
 * a positive and a negative assertion, and the offset asserted on
 * `LiteralAnalysis`.
 */

/** A runtime with no grammars: every `sql`/`graphql` literal resolves to a colorizer. */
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

async function analyze(text: string, host: HostAdapter = rubyHost) {
  return analyzeHostText(text, {
    host,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: runtime(),
  });
}

// --- Problem 1: the heredoc hint sits right after the opener -----------------

test('a ruby heredoc records its opener end just past the opener token', () => {
  const text = 'q = <<~SQL\nSELECT *\nFROM t\nSQL\n';
  const literal = findRubyLiterals(text)[0];
  assert.equal(literal.openerEnd, text.indexOf('<<~SQL') + '<<~SQL'.length);
  assert.equal(text[literal.openerEnd - 1], 'L');
  // The opener end is on the opener line, before the body's first line.
  assert.equal(text.slice(0, literal.openerEnd).includes('\n'), false);
});

test('the quoted heredoc forms end past their closing quote', () => {
  for (const opener of ['<<"SQL"', "<<-'SQL'", '<<~`SQL`']) {
    const text = `q = ${opener}\nSELECT *\nFROM t\nSQL\n`;
    const literal = findRubyLiterals(text)[0];
    assert.equal(literal.openerEnd, text.indexOf(opener) + opener.length, opener);
    assert.equal(literal.heredoc, 'SQL', opener);
  }
});

test('a ruby heredoc hint sits right after the opener on the opener line', async () => {
  // A directive outranks the heredoc identifier, so the hint is shown; it must
  // still land right after the opener token, not at the first body line.
  const text = '# language=sql\nq = <<~SQL\nSELECT *\nFROM t\nSQL\n';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.hintOffset, text.indexOf('<<~SQL') + '<<~SQL'.length);
});

// --- Problem 2: hide the hint when the literal already names the language ----

test('a ruby <<~SQL heredoc names sql, so the hint is hidden', async () => {
  const text = 'q = <<~SQL\nSELECT *\nFROM t\nSQL\n';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.reason, 'heredoc');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
});

test('a ruby <<~sql heredoc names sql, so the hint is hidden', async () => {
  const text = 'q = <<~sql\nSELECT *\nFROM t\nsql\n';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.reason, 'heredoc');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
});

test('a ruby <<-SQL heredoc names sql, so the hint is hidden', async () => {
  const text = 'q = <<-SQL\nSELECT *\nFROM t\nSQL\n';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.reason, 'heredoc');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
});

test('a ruby heredoc that does not name its language keeps the hint', async () => {
  const text = 'User.find_by_sql(<<-not\nSELECT *\nFROM t\nnot\n)';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.reason, 'call-site');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, text.indexOf('<<-not') + '<<-not'.length);
});

test('a gql tag names graphql through its alias, so the hint is hidden', async () => {
  const text = 'const q = gql`\nquery { users { id } }\n`;';
  const result = (await analyze(text, javascriptHost)).literals[0];
  assert.equal(result.reason, 'tagged-template');
  assert.equal(result.syntax, 'graphql');
  assert.equal(result.hintOffset, undefined);
});

test('a sql tag names sql, so the hint is hidden', async () => {
  const text = 'const q = sql`\nSELECT id\nFROM users\n`;';
  const result = (await analyze(text, javascriptHost)).literals[0];
  assert.equal(result.reason, 'tagged-template');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
});

test('an elixir ~SQL sigil names sql, so the hint is hidden', async () => {
  const text = 'q = ~SQL(SELECT *\nFROM t)';
  const result = (await analyze(text, elixirHost)).literals[0];
  assert.equal(result.reason, 'tagged-template');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
});

test('an elixir ~sql sigil names sql case-insensitively, so the hint is hidden', async () => {
  const text = 'q = ~sql(SELECT *\nFROM t)';
  const result = (await analyze(text, elixirHost)).literals[0];
  assert.equal(result.reason, 'tagged-template');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, undefined);
});

test('a language directive keeps the hint: the literal does not name sql', async () => {
  const text = '# language=sql\nq = """\nSELECT *\nFROM t\n"""';
  const result = (await analyze(text, pythonHost)).literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, text.indexOf('"""') + 3);
});

test('an @Language annotation keeps the hint: the literal does not name sql', async () => {
  const text = 'void M(@Language("SQL") String q) {\n  String s = """\n  select 1\n  """;\n}';
  const result = (await analyze(text, javaHost)).literals[0];
  assert.equal(result.reason, 'annotation');
  assert.equal(result.syntax, 'sql');
  assert.notEqual(result.hintOffset, undefined);
});

test('a C# [StringSyntax] raw string keeps the hint: the literal does not name sql', async () => {
  const resolve: TargetResolver = async () => ({
    syntaxes: [{ syntax: 'sql', evidence: '[StringSyntax("sql")]' }],
  });
  const text = 'Foo = """\nSELECT a\nFROM b\n""";';
  const analysis = await analyzeText(text, {
    enabledSyntaxes: [],
    honorLangComments: false,
    interpolatedStrings: true,
    maxLiteralLength: 200000,
    resolve,
  });
  const result = analysis.literals[0];
  assert.equal(result.reason, 'attribute');
  assert.equal(result.syntax, 'sql');
  assert.equal(result.hintOffset, text.indexOf('"""') + 3);
});

// --- Each multi-line form keeps its offset ----------------------------------

test('a C# raw string hint sits right after the opening quotes', async () => {
  const resolve: TargetResolver = async () => ({
    syntaxes: [{ syntax: 'sql', evidence: '[StringSyntax("sql")]' }],
  });
  const text = 'Foo = """SELECT a\nFROM b""";';
  const analysis = await analyzeText(text, {
    enabledSyntaxes: [],
    honorLangComments: false,
    interpolatedStrings: true,
    maxLiteralLength: 200000,
    resolve,
  });
  assert.equal(analysis.literals[0].hintOffset, text.indexOf('"""') + 3);
});

test('a java text block hint sits right after its opening delimiter on the opener line', async () => {
  const text = '// language=sql\nString q = """\n  select 1\n  """;';
  const result = (await analyze(text, javaHost)).literals[0];
  assert.equal(result.hintOffset, text.indexOf('"""') + 3);
  assert.equal(text[result.hintOffset - 1], '"');
});

test('a kotlin raw string hint sits right after the quotes', async () => {
  const text = '// language=sql\nval q = """\nSELECT 1\nFROM t\n"""';
  const result = (await analyze(text, kotlinHost)).literals[0];
  assert.equal(result.hintOffset, text.indexOf('"""') + 3);
});

test('a javascript template hint sits right after the backtick', async () => {
  const text = '/* language=sql */\nconst q = `\nSELECT id\nFROM users\n`;';
  const result = (await analyze(text, javascriptHost)).literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.hintOffset, text.indexOf('`') + 1);
});

test('a typescript template hint sits right after the backtick', async () => {
  const text = '/* language=sql */\nconst q = `\nSELECT id\nFROM users\n`;';
  const result = (await analyze(text, typescriptHost)).literals[0];
  assert.equal(result.hintOffset, text.indexOf('`') + 1);
});

test('an elixir heredoc hint sits right after the opening quotes', async () => {
  const text = '# language=sql\nq = """SELECT a\nFROM b"""';
  const result = (await analyze(text, elixirHost)).literals[0];
  assert.equal(result.reason, 'comment-directive');
  assert.equal(result.hintOffset, text.indexOf('"""') + 3);
});

test('a single-line literal carries no hint', async () => {
  const text = '# language=sql\nq = "SELECT 1"';
  const result = (await analyze(text, pythonHost)).literals[0];
  assert.equal(result.hintOffset, undefined);
});

