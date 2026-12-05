import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { mergeSpans, StyleSpec, styleAt } from '../src/style';
import { findColorizer } from '../src/syntaxes';
import { codeqlColorizer } from '../src/syntaxes/codeql';
import { graphqlColorizer } from '../src/syntaxes/graphql';
import { latexColorizer } from '../src/syntaxes/latex';
import { sqlColorizer } from '../src/syntaxes/sql';
import { tomlColorizer } from '../src/syntaxes/toml';
import { toonColorizer } from '../src/syntaxes/toon';
import { SyntaxColorizer } from '../src/syntaxes/types';
import { xmlColorizer } from '../src/syntaxes/xml';
import { yamlColorizer } from '../src/syntaxes/yaml';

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

test('colorizer lookup is case-insensitive and alias-aware', () => {
  assert.equal(findColorizer('Markdown')?.id, 'markdown');
  assert.equal(findColorizer('md')?.id, 'markdown');
  assert.equal(findColorizer('YML')?.id, 'yaml');
  assert.equal(findColorizer('TeX')?.id, 'latex');
  assert.equal(findColorizer('cobol'), undefined);
});

test('yaml keys, scalars, comments, lists and block scalars', () => {
  const text = [
    '# comment',
    'name: "Ada"',
    'age: 36',
    'active: true',
    'tags:',
    '  - one',
    '  - 2',
    'flow: [1, "two"]',
    'description: |',
    '  line one',
    '  line two',
  ].join('\n');
  const style = styles(yamlColorizer, text);

  assert.equal(style('# comment')?.color, 'comment');
  assert.equal(style('name')?.color, 'key');
  assert.equal(style('"Ada"', 1)?.color, 'string');
  assert.equal(style('36')?.color, 'number');
  assert.equal(style('true')?.color, 'boolean');
  assert.equal(style('- one')?.color, 'muted');
  assert.equal(style('one')?.color, 'string');
  assert.equal(style('2')?.color, 'number');
  assert.equal(style('[1')?.color, 'muted');
  assert.equal(style('1,')?.color, 'number');
  assert.equal(style('line one')?.color, 'string');
});

test('toml tables, keys, scalars, arrays and multiline strings', () => {
  const text = [
    '# comment',
    '[server]',
    'host = "localhost"',
    'port = 8080',
    'enabled = true',
    'tags = ["a", "b"]',
    'date = 1979-05-27',
    'description = """',
    'multi',
    'line',
    '"""',
  ].join('\n');
  const style = styles(tomlColorizer, text);

  assert.equal(style('# comment')?.color, 'comment');
  assert.equal(style('server')?.color, 'tag');
  assert.equal(style('host')?.color, 'key');
  assert.equal(style('"localhost"', 1)?.color, 'string');
  assert.equal(style('8080')?.color, 'number');
  assert.equal(style('true')?.color, 'boolean');
  assert.equal(style('1979-05-27')?.color, 'number');
  assert.equal(style('multi')?.color, 'string');
  assert.equal(style('line')?.color, 'string');
});

test('xml tags, attributes, comments, entities and cdata', () => {
  const text = [
    '<root id="1">',
    '  <!-- comment -->',
    "  <child attr='v'>text &amp; more</child>",
    '  <![CDATA[<raw>]]>',
    '</root>',
  ].join('\n');
  const style = styles(xmlColorizer, text);

  assert.equal(style('<root')?.color, 'muted');
  assert.equal(style('root')?.color, 'tag');
  assert.equal(style('id')?.color, 'attribute');
  assert.equal(style('"1"', 1)?.color, 'string');
  assert.equal(style('<!-- comment -->')?.color, 'comment');
  assert.equal(style('child')?.color, 'tag');
  assert.equal(style('attr')?.color, 'attribute');
  assert.equal(style("'v'", 1)?.color, 'string');
  assert.equal(style('&amp;')?.color, 'number');
  assert.equal(style('<![CDATA[')?.color, 'string');
  assert.equal(style('<raw>')?.color, 'string');
});

test('xml handles a tag split across lines', () => {
  const text = ['<root', '  id="1">', '</root>'].join('\n');
  const style = styles(xmlColorizer, text);
  assert.equal(style('root')?.color, 'tag');
  assert.equal(style('id')?.color, 'attribute');
  assert.equal(style('"1"', 1)?.color, 'string');
});

test('latex commands, environments, comments and math', () => {
  const text = [
    '% comment',
    '\\section{Intro}',
    'Text with $x^2$ and \\textbf{bold}.',
    '\\begin{itemize}',
    '\\item one',
    '\\end{itemize}',
  ].join('\n');
  const style = styles(latexColorizer, text);

  assert.equal(style('% comment')?.color, 'comment');
  assert.equal(style('\\section')?.color, 'command');
  assert.equal(style('Intro')?.color, 'fg');
  assert.equal(style('$x^2$')?.color, 'muted');
  assert.equal(style('x^2')?.color, 'string');
  assert.equal(style('\\textbf')?.color, 'command');
  assert.equal(style('\\begin')?.color, 'command');
  assert.equal(style('itemize')?.color, 'type');
  assert.equal(style('\\item')?.color, 'command');
});

test('toon keys, array headers, fields, rows and comments', () => {
  const text = [
    '# comment',
    'name: Ada',
    'tags[3]: admin,ops,dev',
    'items[2]{sku,qty,price}:',
    '  A1,2,9.99',
    '  B2,1,14.5',
    'users[2:]{age,city}:',
    '  alice: 30,Berlin',
  ].join('\n');
  const style = styles(toonColorizer, text);

  assert.equal(style('# comment')?.color, 'comment');
  assert.equal(style('name')?.color, 'key');
  assert.equal(style('Ada')?.color, 'string');
  assert.equal(style('tags')?.color, 'key');
  assert.equal(style('[3]')?.color, 'muted');
  assert.equal(style('3')?.color, 'number');
  assert.equal(style('sku')?.color, 'attribute');
  assert.equal(style('qty')?.color, 'attribute');
  assert.equal(style('A1')?.color, 'string');
  assert.equal(style('A1', 1)?.color, 'string');
  assert.equal(style('B2')?.color, 'string');
  assert.equal(style('B2', 1)?.color, 'string');
  assert.equal(style('9.99')?.color, 'number');
  assert.equal(style('alice')?.color, 'key');
  assert.equal(style('30')?.color, 'number');
  assert.equal(style('Berlin')?.color, 'string');
});

test('graphql keywords, variables, directives and block strings', () => {
  const text = [
    '# comment',
    'query GetUser($id: ID!) @cached {',
    '  user(id: $id) {',
    '    name',
    '    posts(first: 3) { title }',
    '  }',
    '}',
    '"""',
    '# inside a block string',
    '"""',
  ].join('\n');
  const style = styles(graphqlColorizer, text);

  assert.equal(style('# comment')?.color, 'comment');
  assert.equal(style('query')?.color, 'keyword');
  assert.equal(style('$id')?.color, 'variable');
  assert.equal(style('@cached')?.color, 'attribute');
  assert.equal(style('3')?.color, 'number');
  assert.equal(style('# inside a block string')?.color, 'string');
});

test('codeql keywords, types, annotations and comments', () => {
  const text = [
    '// comment',
    'from Method m',
    'where m.getName() = "x" and m.isPublic()',
    'select m, 1',
  ].join('\n');
  const style = styles(codeqlColorizer, text);

  assert.equal(style('// comment')?.color, 'comment');
  assert.equal(style('from')?.color, 'keyword');
  assert.equal(style('where')?.color, 'keyword');
  assert.equal(style('select')?.color, 'keyword');
  assert.equal(style('Method')?.color, 'type');
  assert.equal(style('"x"', 1)?.color, 'string');
  assert.equal(style('1')?.color, 'number');
});

test('sql keywords, strings, identifiers and comments', () => {
  const text = [
    '-- comment',
    'SELECT id, name FROM users',
    'WHERE id = 1 AND name = \'Ada\'',
    'AND role = "admin";',
  ].join('\n');
  const style = styles(sqlColorizer, text);

  assert.equal(style('-- comment')?.color, 'comment');
  assert.equal(style('SELECT')?.color, 'keyword');
  assert.equal(style('FROM')?.color, 'keyword');
  assert.equal(style('users')?.color, 'variable');
  assert.equal(style("'Ada'", 1)?.color, 'string');
  assert.equal(style('1')?.color, 'number');
  assert.equal(style('"admin"', 1)?.color, 'key');
});

test('html is an alias for the XML colorizer', () => {
  assert.equal(findColorizer('html')?.id, 'xml');
  assert.equal(findColorizer('xhtml')?.id, 'xml');
});

test('jsonpointer and jsonpath ids and aliases resolve', () => {
  assert.equal(findColorizer('jsonpointer')?.id, 'jsonpointer');
  assert.equal(findColorizer('json-pointer')?.id, 'jsonpointer');
  assert.equal(findColorizer('jsonpath')?.id, 'jsonpath');
  assert.equal(findColorizer('json-path')?.id, 'jsonpath');
});


