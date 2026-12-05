# Markdown coverage

This is the union highlighter used by the Markdown colorizer. It is deliberately
a **highlighter**, not a CommonMark/GFM/Obsidian renderer: it colors the union of
constructs these flavors recognize, without resolving links or validating syntax.

Legend: **yes** = colored, **part** = approximated, **no** = not colored.

| Feature | CommonMark | GFM | Obsidian | Other | Highlighter |
| --- | --- | --- | --- | --- | --- |
| ATX headings | yes | yes | yes | yes | yes |
| Setext headings | yes | yes | yes | yes | yes |
| Thematic breaks | yes | yes | yes | yes | yes |
| Blockquotes | yes | yes | yes | yes | yes |
| Ordered/unordered lists | yes | yes | yes | yes | yes (markers) |
| Task list items | no | `[ ]`/`[x]` | any single char | some | yes (any single char) |
| Fenced code blocks | yes | yes | yes | yes | yes (fence + block) |
| Indented code blocks | yes | yes | yes | yes | part |
| HTML blocks | yes | yes | yes | yes | part |
| Inline HTML tags/attributes | yes | yes | yes | yes | yes |
| HTML comments | yes | yes | yes | yes | yes (line-start blocks + same-line inline) |
| HTML entities | yes | yes | yes | yes | yes |
| Link reference definitions | yes | yes | yes | yes | yes |
| Inline links/images | yes | yes | yes | yes | yes |
| Full reference links | yes | yes | yes | yes | yes |
| Collapsed reference links | yes | yes | yes | yes | yes |
| Shortcut reference links | yes | yes | yes | yes | yes (unconditional) |
| Autolinks (URL/email) | yes | yes | yes | yes | yes |
| Bare URLs | no | yes | yes | some | yes |
| Emphasis/strong | yes | yes | yes | yes | yes |
| Triple emphasis | yes | yes | yes | yes | yes |
| Nested emphasis | yes | yes | yes | yes | part |
| Strikethrough | no | yes | yes | yes | yes |
| Highlight `==text==` | no | no | yes | some | yes |
| Superscript/subscript | no | no | yes | Pandoc | yes |
| Footnotes `[^1]` | no | yes | yes | Pandoc | yes |
| Inline footnotes `^[text]` | no | no | yes | Pandoc | yes |
| Footnote definitions `[^1]:` | no | yes | yes | Pandoc | yes |
| Wiki links `[[Note]]` | no | no | yes | some | yes |
| Wiki embeds `![[file]]` | no | no | yes | some | yes |
| Tags `#tag/subtag` | no | no | yes | some | yes |
| Block IDs `^block-id` | no | no | yes | no | yes |
| Comments `%%...%%` | no | no | yes | no | yes |
| Math `$...$`, `$$...$$` | no | yes | yes | Pandoc | yes |
| Emoji `:smile:` | no | yes | yes | some | yes |
| Mentions `@user` | no | yes | no | some | yes |
| Issue refs `#123` | no | yes | no | some | yes |
| Alerts `> [!NOTE]` | no | yes | yes (callouts) | some | yes |
| Callout fold `+`/`-` | no | no | yes | no | yes |
| Admonitions `!!! note` | no | no | no | MkDocs | yes (marker/type) |
| Fenced divs `::: note` | no | no | no | Pandoc/Docusaurus | yes (marker/type) |
| Definition lists `Term\n: def` | no | no | no | Pandoc/Markdown Extra | yes (marker) |
| Front matter | no | no | yes | Jekyll/Hugo | yes (YAML-colored) |
| Heading IDs `{#id}` | no | no | yes | Pandoc | yes |
| Tables | no | yes | yes | some | yes (pipes/colons) |
| Code spans | yes | yes | yes | yes | yes |
| Escapes | yes | yes | yes | yes | yes |
| Hard line breaks | yes | yes | yes | yes | part (trailing spaces not visible) |
| Citations `[@doe]` | no | no | no | Pandoc | no |
| MDX/JSX expressions | no | no | no | MDX | no |
| Grid tables / line blocks | no | no | no | Pandoc | no |
| Footnote backlinks | no | yes | yes | Pandoc | no |
| Language-aware code fences | no | no | yes (some) | yes | yes (info string selects the colorizer or grammar) |

## Deliberate approximations

- **HTML** is tokenized per line for tags; a tag split across lines is partially
  colored. HTML block boundaries and `<pre>`/`<script>` semantics are not
  enforced; Markdown inside an HTML block may still be colored.
- **Link references** are highlighted without checking whether a definition
  exists. Shortcut references are therefore colored unconditionally.
- **Emphasis** uses pragmatic delimiter matching rather than the full CommonMark
  left/right-flanking delimiter algorithm. Triple emphasis is supported, but
  deeply nested mixed delimiters can differ from a renderer.
- **Math** uses `$...$` / `$$...$$` boundaries. Currency-looking text with two
  dollar signs can be misread as math; this is a highlighting heuristic.
- **Tags, mentions and issue refs** are colored in prose where they match the
  common patterns; they are not validated against a workspace.
- **Front matter** is recognized only when the first line is `---` and a later
  `---`/`...` closes it.
- Block constructs such as footnote/reference definitions, admonitions and
  definition lists are recognized at line start. They are not re-parsed after a
  list or blockquote prefix (callout markers inside blockquotes are handled).
- **Fenced code** content is colored by the language its info string names,
  when that language is supported by the extension; unknown info strings stay
  plain. A fence inside a fence is not re-parsed.
- **TOON/YAML/TOML/XML/LaTeX** are separate colorizers and are not affected by
  the Markdown union.
