import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { highlightValue, HighlightResult } from '../../src/highlight';
import { xamlTarget } from '../../src/targets/xaml';
import { getRuntime } from '../../src/treesitter';
import { buildValue } from '../../src/value';

// Compiled to out/test/targets, so the repository root is three levels up.
const root = path.resolve(__dirname, '..', '..', '..');

const sample = '<Button x:Name="ok" Content="Save" />';
const window = [
  '<Window xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.MainWindow">',
  '  <!-- header -->',
  '  <StackPanel>',
  '    <TextBlock Text="{Binding Name}" />',
  '  </StackPanel>',
  '</Window>',
].join('\n');

/** Highlights a XAML value through the real grammar, query, target mapping and augment. */
async function highlightXaml(text: string): Promise<HighlightResult> {
  const runtime = await getRuntime();
  const grammar = await runtime.loadGrammar(xamlTarget.grammarId);
  assert.ok(grammar, 'the xml grammar did not load for the xaml target');
  const query = readFileSync(path.join(root, 'grammars', 'queries', xamlTarget.highlights), 'utf8');
  const value = buildValue({ content: text, contentStart: 0, dialect: 'none' });
  return highlightValue({ runtime, target: xamlTarget, value, query, augment: xamlTarget.augment });
}

/** The span that covers exactly `text` in the document, of a given capture. */
function spanAt(result: HighlightResult, start: number, end: number, capture: string) {
  return result.spans.find((span) => span.capture === capture && span.start === start && span.end === end);
}

test('xaml parses with the xml grammar and query', () => {
  assert.equal(xamlTarget.grammarId, 'xml');
  assert.equal(xamlTarget.highlights, 'xml.highlights.scm');
});

test('an element name is captured as a tag', async () => {
  const result = await highlightXaml(sample);
  const start = sample.indexOf('Button');
  const tag = result.spans.find(
    (span) => span.capture === 'tag' && span.start === start && span.end === start + 6,
  );
  assert.ok(tag, 'no tag span for the element name');
  assert.deepEqual(tag.style, { color: 'tag' });
});

test('x:Name is styled as an attribute', async () => {
  const result = await highlightXaml(sample);
  const start = sample.indexOf('x:Name');
  const attribute = result.spans.find(
    (span) => span.capture === 'property' && span.start === start && span.end === start + 6,
  );
  assert.ok(attribute, 'no attribute span for x:Name');
  assert.deepEqual(attribute.style, { color: 'attribute' });
});

test('x:Class is styled as an attribute', async () => {
  const result = await highlightXaml(window);
  const start = window.indexOf('x:Class');
  const attribute = result.spans.find(
    (span) => span.capture === 'property' && span.start === start && span.end === start + 7,
  );
  assert.ok(attribute, 'no attribute span for x:Class');
  assert.deepEqual(attribute.style, { color: 'attribute' });
});

test('an attribute value is captured as a string', async () => {
  const result = await highlightXaml(sample);
  const start = sample.indexOf('"Save"');
  const string = result.spans.find(
    (span) => span.capture === 'string' && span.start === start && span.end === start + 6,
  );
  assert.ok(string, 'no string span for the attribute value');
  assert.deepEqual(string.style, { color: 'string' });
});

test('a comment is captured as a comment', async () => {
  const result = await highlightXaml(window);
  const start = window.indexOf('<!-- header -->');
  const comment = result.spans.find(
    (span) => span.capture === 'comment' && span.start === start && span.end === start + 15,
  );
  assert.ok(comment, 'no comment span');
  assert.deepEqual(comment.style, { color: 'comment', italic: true });
});

test('unmapped punctuation stays plain', async () => {
  const result = await highlightXaml(sample);
  assert.ok(
    result.unmapped.includes('punctuation.delimiter'),
    'the query should produce an unmapped delimiter capture',
  );
  assert.equal(
    result.spans.some((span) => span.capture === 'punctuation.delimiter'),
    false,
    'the unmapped delimiter should not produce a span',
  );
});

test('inter-element whitespace is not painted', async () => {
  const result = await highlightXaml(window);
  const indent = window.indexOf('\n  <!--');
  assert.equal(
    result.spans.some((span) => span.start <= indent && indent < span.end),
    false,
    'the whitespace between elements should stay plain',
  );
});

test('a markup extension name is a command span', async () => {
  const text = '<TextBlock Text="{Binding Value}" />';
  const result = await highlightXaml(text);
  const start = text.indexOf('Binding');
  const name = spanAt(result, start, start + 'Binding'.length, 'markup.extension');
  assert.ok(name, 'no markup extension span for Binding');
  assert.deepEqual(name.style, { color: 'command' });
});

test('a markup extension path is a variable span', async () => {
  const text = '<TextBlock Text="{Binding Value}" />';
  const result = await highlightXaml(text);
  const start = text.indexOf('Value');
  const path = spanAt(result, start, start + 'Value'.length, 'markup.value');
  assert.ok(path, 'no markup value span for Value');
  assert.deepEqual(path.style, { color: 'variable' });
});

test('a markup extension member is a key span', async () => {
  const text = '<TextBlock Text="{Binding Path=Items[0], Mode=TwoWay}" />';
  const result = await highlightXaml(text);
  const start = text.indexOf('Path=');
  const member = spanAt(result, start, start + 'Path='.length, 'markup.key');
  assert.ok(member, 'no markup key span for Path=');
  assert.deepEqual(member.style, { color: 'key' });

  const mode = text.indexOf('Mode=');
  const modeSpan = spanAt(result, mode, mode + 'Mode='.length, 'markup.key');
  assert.ok(modeSpan, 'no markup key span for Mode=');
  assert.deepEqual(modeSpan.style, { color: 'key' });
});

test('a member path after the equals sign is a variable', async () => {
  const text = '<TextBlock Text="{Binding Path=Items[0]}" />';
  const result = await highlightXaml(text);
  const start = text.indexOf('Items');
  const items = spanAt(result, start, start + 'Items'.length, 'markup.value');
  assert.ok(items, 'no markup value span for Items');
  assert.deepEqual(items.style, { color: 'variable' });
});

test('a quoted string inside a markup extension is a variable', async () => {
  const text = '<TextBlock Text="{Binding StringFormat=Two}" />';
  const result = await highlightXaml(text);
  const start = text.indexOf('Two');
  const value = spanAt(result, start, start + 'Two'.length, 'markup.value');
  assert.ok(value, 'no markup value span for the quoted string');
  assert.deepEqual(value.style, { color: 'variable' });
});

test('a static resource is a command with a variable value', async () => {
  const text = '<Border Background="{StaticResource Brush}" />';
  const result = await highlightXaml(text);
  const name = text.indexOf('StaticResource');
  assert.deepEqual(
    spanAt(result, name, name + 'StaticResource'.length, 'markup.extension')?.style,
    { color: 'command' },
  );
  const value = text.indexOf('Brush');
  assert.deepEqual(spanAt(result, value, value + 'Brush'.length, 'markup.value')?.style, { color: 'variable' });
});

test('a namespaced static extension is a command', async () => {
  const text = '<Button Content="{x:Static local:Config.Name}" />';
  const result = await highlightXaml(text);
  const start = text.indexOf('x:Static');
  const name = spanAt(result, start, start + 'x:Static'.length, 'markup.extension');
  assert.ok(name, 'no markup extension span for x:Static');
  assert.deepEqual(name.style, { color: 'command' });
});

test('a nested markup extension is colored in both levels', async () => {
  const text = '<TextBlock Text="{Binding Source={StaticResource Model}, Path=Title}" />';
  const result = await highlightXaml(text);
  const outer = text.indexOf('Binding');
  assert.deepEqual(
    spanAt(result, outer, outer + 'Binding'.length, 'markup.extension')?.style,
    { color: 'command' },
  );
  const inner = text.indexOf('StaticResource');
  assert.deepEqual(
    spanAt(result, inner, inner + 'StaticResource'.length, 'markup.extension')?.style,
    { color: 'command' },
  );
  const source = text.indexOf('Source=');
  assert.deepEqual(spanAt(result, source, source + 'Source='.length, 'markup.key')?.style, { color: 'key' });
  const title = text.indexOf('Title');
  assert.deepEqual(spanAt(result, title, title + 'Title'.length, 'markup.value')?.style, { color: 'variable' });
});

test('the markup braces are not painted', async () => {
  const text = '<TextBlock Text="{Binding Value}" />';
  const result = await highlightXaml(text);
  for (const ch of ['{', '}', '=']) {
    const at = text.indexOf(ch);
    assert.equal(
      result.spans.some((span) => span.start <= at && at < span.end && span.capture.startsWith('markup.')),
      false,
      `the markup ${ch} should stay plain`,
    );
  }
});

test('a malformed markup value is left plain', async () => {
  const text = '<TextBlock Text="{Binding Value" />';
  const result = await highlightXaml(text);
  assert.equal(
    result.spans.some((span) => span.capture.startsWith('markup.')),
    false,
    'an unclosed brace should not produce markup spans',
  );
  // The value itself still gets the plain string colour.
  const start = text.indexOf('"{Binding Value"');
  assert.ok(
    result.spans.some((span) => span.capture === 'string' && span.start === start),
    'the malformed value should keep the string colour',
  );
});

test('a non-markup value is unchanged', async () => {
  const text = '<TextBlock Text="Hello" />';
  const result = await highlightXaml(text);
  assert.equal(
    result.spans.some((span) => span.capture.startsWith('markup.')),
    false,
    'a plain string should not produce markup spans',
  );
  const start = text.indexOf('"Hello"');
  const string = result.spans.find((span) => span.capture === 'string' && span.start === start);
  assert.ok(string, 'no string span for the plain value');
  assert.deepEqual(string.style, { color: 'string' });
});

test('an empty value yields no spans', async () => {
  const result = await highlightXaml('');
  assert.deepEqual(result.spans, []);
});
