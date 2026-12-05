import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { highlightFence, prepareFences } from '../src/fences';
import { mergeSpans, StyleSpec, styleAt } from '../src/style';
import { fenceColorizers } from '../src/syntaxes/markdown';
import { sqlColorizer } from '../src/syntaxes/sql';
import { SyntaxColorizer } from '../src/syntaxes/types';
import { getRuntime } from '../src/treesitter';

/**
 * Parameter placeholders in SQL. Every form takes the `number` colour, whatever
 * host language the SQL sits in, and the look-alikes that are not placeholders
 * keep their own colours. The colorizer's own rules are in src/syntaxes/sql.ts.
 */

function lines(text: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    result.push({ text: line, sourceStart: offset });
    offset += line.length + 1;
  }
  return result;
}

function styles(colorizer: SyntaxColorizer, text: string) {
  const ranges = mergeSpans(colorizer.colorize(lines(text)), 0, text.length, []);
  return (needle: string, delta = 0): StyleSpec | undefined => {
    const offset = text.indexOf(needle);
    assert.notEqual(offset, -1, `missing ${needle}`);
    return styleAt(ranges, offset + delta);
  };
}

const placeholderForms = [
  'SELECT * FROM users WHERE id = ?',
  'AND tenant = ?1',
  'AND email = :name',
  'AND role = @role',
  'AND created > $1',
  'AND score > $2',
  'AND label = %s',
  'AND key = %(name)s',
].join('\n');

test('colors every parameter placeholder form as a value', () => {
  const style = styles(sqlColorizer, placeholderForms);

  assert.equal(style('?\nAND tenant')?.color, 'number', '?');
  assert.equal(style('?1')?.color, 'number', '?N');
  assert.equal(style(':name')?.color, 'number', ':name');
  assert.equal(style('@role')?.color, 'number', '@name');
  assert.equal(style('$1')?.color, 'number', '$N');
  assert.equal(style('$2')?.color, 'number', '$N (second)');
  assert.equal(style('%s')?.color, 'number', '%s');
  assert.equal(style('%(name)s')?.color, 'number', '%(name)s');
  assert.equal(style('SELECT')?.color, 'keyword', 'keywords are unchanged');
});

test('colors the anonymous placeholder inside a value list, the python-call-sites case', () => {
  const style = styles(sqlColorizer, 'INSERT INTO events (kind) VALUES (?)');
  assert.equal(style('?)')?.color, 'number');
});

const lookAlikes = [
  "SELECT 'a ? b', \"col ?\" FROM t",
  '-- a ? :name @role $1 %s',
  '/* ? :name @role $1 %s */',
  'SELECT x::int, y::text FROM t',
  'SELECT @@ROWCOUNT, @@IDENTITY',
  'SELECT a?b, email@host FROM t',
  'SELECT $$body ? here$$ FROM t',
  "SELECT '10:30', '100%%' FROM t",
].join('\n');

test('leaves strings, quoted identifiers, comments, casts and system variables alone', () => {
  const style = styles(sqlColorizer, lookAlikes);
  const notPlaceholder = (needle: string, delta = 0) =>
    assert.notEqual(style(needle, delta)?.color, 'number', `${needle} (+${delta}) is a placeholder`);

  notPlaceholder('? b');
  notPlaceholder('col ?', 4);
  notPlaceholder('? :name @role $1 %s\n');
  notPlaceholder('? :name @role $1 %s */');
  notPlaceholder('::int');
  notPlaceholder('::int', 1);
  notPlaceholder('@@ROWCOUNT');
  notPlaceholder('@@ROWCOUNT', 1);
  notPlaceholder('?b');
  notPlaceholder('@host');
  notPlaceholder('? here');
  notPlaceholder(':30');
  notPlaceholder('%%');

  assert.equal(style('$$body')?.color, 'string', 'dollar-quoted text is a string');
});

test('colors a placeholder in a fenced sql block', async () => {
  const text = '```sql\nSELECT id FROM users WHERE name = ?\n```';
  const runtime = await getRuntime();
  const context = await prepareFences(lines(text), runtime, fenceColorizers());
  const prepared = context.get(0);
  assert.ok(prepared, 'the sql fence was not prepared');
  assert.equal(prepared.grammar?.colorizer, 'sql');

  const spans = highlightFence(lines(text), prepared, runtime, fenceColorizers());
  const ranges = mergeSpans(spans, 0, text.length, []);
  assert.equal(styleAt(ranges, text.indexOf('?'))?.color, 'number');
});
