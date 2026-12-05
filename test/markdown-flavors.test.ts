import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContentLine } from '../src/content';
import { mergeSpans, StyleSpec, styleAt } from '../src/style';
import { parseMarkdown } from '../src/syntaxes/markdown';

function lines(text: string): ContentLine[] {
  const result: ContentLine[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    result.push({ text: line, sourceStart: offset });
    offset += line.length + 1;
  }
  return result;
}

function styles(text: string) {
  const ranges = mergeSpans(parseMarkdown(lines(text)), 0, text.length, []);
  return (needle: string, delta = 0): StyleSpec | undefined => {
    const offset = text.indexOf(needle);
    assert.notEqual(offset, -1, `missing ${needle}`);
    return styleAt(ranges, offset + delta);
  };
}

function styleAtOffset(text: string, offset: number): StyleSpec | undefined {
  const ranges = mergeSpans(parseMarkdown(lines(text)), 0, text.length, []);
  return styleAt(ranges, offset);
}

test('markdown HTML tags, attributes, comments and entities', () => {
  const text = [
    '<div class="note">',
    '  Text <kbd>Ctrl</kbd> &amp; <!-- comment -->',
    '</div>',
  ].join('\n');
  const style = styles(text);

  assert.equal(style('<div')?.color, 'muted');
  assert.equal(style('div')?.color, 'tag');
  assert.equal(style('class')?.color, 'attribute');
  assert.equal(style('"note"', 1)?.color, 'string');
  assert.equal(style('kbd')?.color, 'tag');
  assert.equal(style('&amp;')?.color, 'number');
  assert.equal(style('<!-- comment -->')?.color, 'comment');
});

test('task lists accept any single-character check', () => {
  const text = [
    '- [ ] todo',
    '- [x] done',
    '- [-] cancelled',
    '- [/] in progress',
    '- [>] forwarded',
    '- [?] question',
  ].join('\n');
  const style = styles(text);

  for (const marker of ['[ ]', '[x]', '[-]', '[/]', '[>]', '[?]']) {
    const state = style(marker);
    assert.equal(state?.color, 'link', marker);
    assert.equal(state?.bold, true, marker);
  }
  assert.equal(style('todo')?.color, 'fg');
});

test('footnote references, inline footnotes and definitions', () => {
  const text = 'Text[^1] and ^[inline note].\n\n[^1]: Footnote **body**';
  const style = styles(text);

  assert.equal(style('[^1]')?.color, 'muted');
  assert.equal(style('^1')?.color, 'key');
  assert.equal(style('inline note')?.color, 'link');
  assert.equal(style('Footnote')?.color, 'fg');
  assert.equal(style('body')?.bold, true);
});

test('front matter is YAML-colored and not treated as a rule', () => {
  const text = '---\ntitle: Hello\ncount: 2\n---\n# Heading';
  const style = styles(text);

  assert.equal(style('---')?.color, 'muted');
  assert.equal(style('title')?.color, 'key');
  assert.equal(style('Hello')?.color, 'string');
  assert.equal(style('2')?.color, 'number');
  assert.equal(style('Heading')?.color, 'keyword');
});

test('inline and block math', () => {
  const text = ['Inline $x^2$ and $$y$$.', '', '$$', 'z = 1', '$$'].join('\n');
  const style = styles(text);

  assert.equal(style('$x^2$')?.color, 'muted');
  assert.equal(style('x^2')?.color, 'string');
  assert.equal(style('z = 1')?.color, 'string');
});

test('GitHub alerts and Obsidian callouts', () => {
  const text = ['> [!NOTE]', '> Body', '> [!warning]- Title'].join('\n');
  const style = styles(text);

  assert.equal(style('[!NOTE]')?.color, 'keyword');
  assert.equal(style('Body')?.color, 'muted');
  assert.equal(style('[!warning]')?.color, 'keyword');
  assert.equal(style('Title')?.color, 'link');
});

test('Obsidian wiki links and embeds', () => {
  const text = 'See [[Note]] and [[Note|Alias]] and ![[image.png]].';
  const style = styles(text);

  assert.equal(style('Note')?.color, 'link');
  assert.equal(style('Alias')?.color, 'link');
  assert.equal(style('image.png')?.color, 'link');
  assert.equal(style('[[')?.color, 'muted');
});

test('Obsidian tags, block IDs, GitHub issues and mentions', () => {
  const text = 'Tag #project/sub, issue #123, mention @user. Block ^block-id';
  const style = styles(text);

  assert.equal(style('#project/sub')?.color, 'keyword');
  assert.equal(style('#123')?.color, 'link');
  assert.equal(style('@user')?.color, 'link');
  assert.equal(style('^block-id')?.color, 'muted');
});

test('highlights, superscript and subscript', () => {
  const text = '==marked== H^2^O and ~sub~';
  const style = styles(text);

  const marked = style('marked');
  assert.equal(marked?.background, 'highlight');
  assert.equal(marked?.bold, true);
  assert.equal(style('2')?.color, 'type');
  assert.equal(style('sub')?.color, 'type');
});

test('emoji shortcodes', () => {
  const style = styles('Hello :smile: world');
  assert.equal(style(':smile:')?.color, 'type');
});

test('reference definitions and shortcut references', () => {
  const text = '[one]: https://example.com "Title"\n\nSee [two][one] and [three].';
  const style = styles(text);

  assert.equal(style('one')?.color, 'link');
  assert.equal(style('https://example.com')?.color, 'muted');
  assert.equal(style('Title')?.color, 'string');
  assert.equal(style('two')?.color, 'link');
  assert.equal(style('three')?.color, 'link');
});

test('heading IDs are not part of the heading text', () => {
  const text = '# Title {#custom-id}';
  const style = styles(text);

  assert.equal(style('Title')?.color, 'keyword');
  assert.equal(style('custom-id')?.color, 'muted');
});

test('admonitions and definition lists', () => {
  const text = [':::note Title', 'Body', ':::', '', 'Term', ': definition'].join('\n');
  const style = styles(text);

  assert.equal(style(':::')?.color, 'muted');
  assert.equal(style('note')?.color, 'keyword');
  assert.equal(style('definition')?.color, 'fg');
  assert.equal(style(':', 0)?.color, 'muted');
});

test('triple emphasis and email autolinks', () => {
  const text = '***both*** and **bold** and <user@example.com>';
  const style = styles(text);

  const both = style('both');
  assert.equal(both?.bold, true);
  assert.equal(both?.italic, true);
  assert.equal(style('bold')?.bold, true);
  assert.equal(style('user@example.com')?.color, 'link');
});

test('table alignment colons are muted', () => {
  const text = '| A | B |\n| :--- | ---: |\n| c | d |';
  const style = styles(text);
  assert.equal(style(':')?.color, 'muted');
});

test('styleAtOffset is available for unique later matches', () => {
  const text = 'x [ref] y';
  assert.equal(styleAtOffset(text, text.indexOf('[ref]') + 1)?.color, 'link');
});

test('multi-line HTML and Obsidian comments', () => {
  const html = '<!--\ncomment\n-->\n**bold**';
  const htmlStyle = styles(html);
  assert.equal(htmlStyle('comment')?.color, 'comment');
  assert.equal(htmlStyle('bold')?.bold, true);

  const obsidian = '%%\nhidden\n%%\n**bold**';
  const obsidianStyle = styles(obsidian);
  assert.equal(obsidianStyle('hidden')?.color, 'comment');
  assert.equal(obsidianStyle('bold')?.bold, true);
});

test('time-like colons are not emoji shortcodes', () => {
  const text = 'At 12:30:45 and :100:.';
  const ranges = mergeSpans(parseMarkdown(lines(text)), 0, text.length, []);
  assert.notEqual(styleAt(ranges, text.indexOf('30'))?.color, 'type');
  assert.equal(styleAt(ranges, text.indexOf(':100:'))?.color, 'type');
});

