# StringSyntax Colorizer

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code%20Marketplace-Rekkonnect.string--syntax--colorizer-blue)](https://marketplace.visualstudio.com/items?itemName=Rekkonnect.string-syntax-colorizer)
[![CI](https://github.com/Rekkonnect/Code.StringSyntaxHighlighting/actions/workflows/ci.yml/badge.svg)](https://github.com/Rekkonnect/Code.StringSyntaxHighlighting/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

Free, open-source embedded-language syntax highlighting for the strings you
already write — across Java, Kotlin, Python, Ruby, JavaScript, TypeScript, Go,
Rust, Elixir, C#, Markdown and schema-driven documents. No telemetry, no
account, no paid tier.

StringSyntax Colorizer started with C# `[StringSyntax("...")]` attributes and
now treats every host as a first-class source. It colors SQL and other query
strings passed to known APIs in nine host languages, fenced code blocks inside
Markdown strings, and YAML, JSON/JSONC and TOML values whose schema declares an
embedded language.

![SQL highlighting in Java](docs/screenshots/java-call-site_1.png)

*SQL highlighting in Java. The same colorizers cover the other host languages,
C#, Markdown and schema-driven documents.*

Every embedded grammar ships inside the extension, so no host language needs
another extension. C# `[StringSyntax]` resolution reuses the C# language server
you already run (for example C# Dev Kit) instead of starting a second
compilation.

## Install

From the Marketplace (once the 1.0.0 listing is live):

```powershell
code --install-extension Rekkonnect.string-syntax-colorizer
```

From a VSIX, including before the Marketplace listing is live:

```powershell
code --install-extension string-syntax-colorizer-1.0.0.vsix
```

From a checkout:

```powershell
npm ci
npm test
npm run package
code --install-extension string-syntax-colorizer-1.0.0.vsix
```

VS Code 1.85 or newer is required. The host languages (Java, Kotlin, Python,
Ruby, JavaScript, TypeScript, Go, Rust, Elixir) need nothing else: their grammars
ship inside the extension. C# `[StringSyntax]` resolution needs a C# language
server that answers **Go to Definition** and has the declaring project loaded in
the workspace. YAML schema strings need the Red Hat YAML extension
(`redhat.vscode-yaml`).

## Feature matrix

### Embedded syntaxes

A syntax can be named anywhere a string denotation is accepted. The two schema
columns say whether a JSON Schema can name that syntax, and the engine column
says whether the colors come from the small built-in colorizer or from a
tree-sitter grammar.

The extension is not C#-specific: the C# attribute is one denotation source
among several, and every row works from host languages, Markdown fences and
schema-driven documents.

| Syntax | IDs and aliases | Engine | C# attribute | Markdown fence | Host strings | Schema `contentMediaType` | Schema `format` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Markdown | `markdown`, `md`, `text/markdown` | colorizer | yes | yes | yes | `text/markdown`, `text/x-markdown` | yes |
| YAML | `yaml`, `yml` | colorizer | yes | yes | yes | `application/yaml`, `application/x-yaml`, `text/yaml`, `text/x-yaml` | yes |
| TOML | `toml` | colorizer | yes | yes | yes | `application/toml`, `text/toml` | yes |
| XML / HTML | `xml`, `html`, `xhtml` | colorizer | yes | yes | yes | `application/xml`, `text/xml`, `application/xhtml+xml`, `text/html` | yes |
| LaTeX | `latex`, `tex` | colorizer | yes | yes | yes | `application/x-latex`, `application/x-tex`, `text/x-latex`, `text/x-tex` | yes |
| TOON | `toon` | colorizer | yes | yes | yes | — | yes |
| GraphQL | `graphql`, `gql` | colorizer | yes | yes | yes | `application/graphql`, `text/x-graphql` | yes |
| CodeQL | `codeql`, `ql` | colorizer | yes | yes | yes | — | yes |
| SQL | `sql`, `postgres`, `postgresql`, `tsql` | colorizer | yes | yes | yes + call sites | `application/sql`, `text/sql`, `text/x-sql` | yes |
| JSON Pointer | `jsonpointer`, `json-pointer` | colorizer | yes | yes | yes | — | yes |
| JSONPath | `jsonpath`, `json-path` | colorizer | yes | yes | yes | — | yes |
| CSS | `css` | tree-sitter | yes | yes | yes | — | — |
| JSON / JSONC | `json`, `jsonc` | tree-sitter | yes | yes | yes | — | — |
| XPath | `xpath` | tree-sitter | yes | yes | yes | — | — |
| XQuery | `xquery` | tree-sitter | yes | yes | yes | — | — |
| XAML | `xaml` | tree-sitter | yes | yes | yes | — | — |
| SPARQL | `sparql` | tree-sitter | yes | yes | yes | — | — |
| KQL | `kql`, `kusto` | tree-sitter | yes | yes | yes | — | — |
| PromQL | `promql` | tree-sitter | yes | yes | yes | — | — |
| C# | `csharp`, `cs`, `c#`, `c-sharp` | tree-sitter | yes | yes | yes | — | — |

Footnotes:

- **Host strings** means a directive comment, a Java/Kotlin `@Language`
  annotation, or a Ruby heredoc identifier can name the syntax. JavaScript and
  TypeScript also have fixed tags for `sql`, `gql`/`graphql`, `css`, `html` and
  `xml`; Elixir has `~SQL`/`~sql`; SQL also has call-site rules in all nine
  hosts.
- **Schema `format`** currently resolves only the hand-written colorizers. `json`,
  `css`, `xpath`, `xquery`, `xaml`, `sparql`, `kql`, `promql` and `csharp` are
  tree-sitter targets and are not yet accepted as schema `format` values. This
  is the next roadmap item.
- JSON as a **document format** is analyzed; JSON as an **embedded syntax** is
  not yet available through a schema. The two uses are different.

### Host languages

| Host | VS Code ids | Directive | Annotation | Tag or sigil | Heredoc | SQL call sites |
| --- | --- | --- | --- | --- | --- | --- |
| Java | `java` | `//`, `/* */` | `@Language("...")` | — | — | `prepareStatement`, `executeQuery`, `executeUpdate`, `execute`, `createNativeQuery`, jOOQ `query`/`fetch` (argument 0) |
| Kotlin | `kotlin` | `//`, `/* */` | `@Language("...")` | — | — | the Java set plus Exposed `exec` |
| Python | `python` | `#` | — | — | — | `execute`, `executemany`, SQLAlchemy `text`, Django `raw` (argument 0) |
| Ruby | `ruby` | `#` | — | — | any supported language id, for example `<<~SQL` | `find_by_sql`, `count_by_sql`, `execute` (argument 0) |
| JavaScript | `javascript`, `javascriptreact` | `//`, `/* */` | — | `sql`, `gql`, `graphql`, `css`, `html`, `xml` | — | `query`, `execute`, `$queryRawUnsafe`, `$executeRawUnsafe` (argument 0) |
| TypeScript | `typescript`, `typescriptreact` | `//`, `/* */` | — | the JavaScript set | — | the JavaScript set |
| Go | `go` | `//` | — | — | — | `Query`, `QueryRow`, `Exec`, `Prepare` (argument 0); `*Context` variants (argument 1) |
| Rust | `rust` | `//`, `/* */` | — | — | — | sqlx `query`, `query_as`, `query_scalar` and their `!` macros; rusqlite `execute`, `prepare` |
| Elixir | `elixir` | `#` | — | `~SQL`, `~sql` | — | `Ecto.Adapters.SQL.query`, `query!`, `stream`, `query_many` (argument 1); `Repo.query` (argument 0) |

A directive is `language=<id>` or `lang=<id>`, case-insensitive, on the line
above the literal (or in a same-line block comment). Call-site rules are
assumptions: they apply only when the string passes the target's content gate,
so an interpolated string or a statement that is clearly not SQL stays plain.
Turn them off with `stringSyntaxColorizer.inferFromCallSites`.

### Schema-driven documents

| Document | Association | `contentMediaType` | `format` | Needs |
| --- | --- | --- | --- | --- |
| YAML | `# yaml-language-server: $schema=...`, `yaml.schemas`, schema store | yes | yes | Red Hat YAML extension |
| JSON / JSONC | top-level `$schema`, `json.schemas` | yes | yes | nothing beyond VS Code |
| TOML | `#:schema <url>`, `evenBetterToml.schema.associations` | yes | yes | a TOML language mode; Even Better TOML for the association setting |
| XML | not yet | — | — | roadmap |

All three current document formats use the same explicit rule: `contentMediaType`
with a standard media type, or `format` naming a hand-written colorizer. A value
declared as two languages is ambiguous and stays plain. A property name alone is
never enough.

## Current scope

**In 1.0.x**

- 20 embedded syntaxes across nine host languages, plus C# `[StringSyntax]`
  strings. A native inlay hint shows the detected language after a multi-line
  opening delimiter.
- Explicit denotations in host code: directive comments, `@Language`
  annotations, tagged templates, Elixir sigils, Ruby heredoc identifiers and
  gated SQL call sites.
- C# raw, regular, verbatim and interpolated strings, `[StringSyntax]` and
  `/*lang=...*/`, with definition resolution through the existing C# language
  server.
- Markdown fenced code blocks, including fences inside indented C# raw strings.
- Schema-driven YAML, JSON/JSONC and TOML document values.
- Four commands, twelve settings, a debug output channel, and no telemetry.

**Not yet**

- XML document values (element text and attribute values). See the roadmap.
- Schema `format` or `contentMediaType` inference for the nine tree-sitter
  targets. The hand-written colorizers work today.
- User-defined language names, a symbol-signature catalog, and a previous-line
  C# `// lang=...` override.
- Concatenated strings (`"a" + "b"`), DRL/JDrools, and nested code fences.
- Validation, completion, formatting, rename or navigation for the embedded
  language. This is a highlighter, not an LSP.

## Roadmap

| Phase | Work |
| --- | --- |
| 1.1 | Schema inference for all tree-sitter targets and their media types; XML document values |
| 1.2 | Custom language names and workspace aliases; symbol-signature catalog; previous-line C# `// lang=` |
| 1.3 | Concatenated literals, starting with Java and Kotlin |
| Research | DRL/JDrools, nested fences, more host and embedded languages |
| Not planned | Completion, validation, formatting, a second Roslyn compilation, telemetry, paid tiers |

The detailed roadmap, design notes and the criteria for adding a language are in
[`docs/Roadmap.md`](docs/Roadmap.md). In short: a new embedded syntax needs a
maintained grammar or a complete colorizer, a highlight query, a denotation
mechanism and a content gate; a new host needs a literal scanner and at least one
denotation mechanism. Every language ships with tests, a showcase and a
screenshot.

## How denotation works

The first matching rule wins.

1. **Directive comment** immediately before the literal: `// language=sql` in
   Java, Kotlin, JavaScript, TypeScript, Go and Rust; `# language=sql` in Python,
   Ruby and Elixir; `/* language=sql */` before a template literal. `lang=`
   works too. This is a convention of this extension, not a standard that an IDE
   defines.
2. **Annotation** `@Language("SQL")` in Java or Kotlin, on the parameter, field
   or local that receives the literal. It counts only when no declaration
   boundary lies between the annotation and the literal.
3. **Tag or sigil**: `sql`, `gql`, `graphql`, `css`, `html` or `xml` tags in
   JavaScript and TypeScript; `~SQL` and `~sql` sigils in Elixir.
4. **Heredoc identifier** naming a supported language, such as `<<~SQL` in Ruby.
5. **Call site** (on by default): the string argument of a known query API. It
   applies only when the string starts with a SQL keyword (`SELECT`, `WITH`,
   `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP`, `PRAGMA`, `MERGE`)
   and has no interpolation.

For C#, the order is a same-line `/*lang=...*/` comment first, then the
`[StringSyntax]` attribute of the directly assigned symbol. Positional
arguments, return values, collection elements and concatenations are not
resolved.

For schema-driven documents, the schema association is the document's own: a
modeline, `$schema`, a settings entry, or the language server's schema store.
The extension follows the key and sequence path of each scalar through the
schema and reads `contentMediaType` or `format` at that path.

For Markdown, the fence's info string selects a syntax id or alias. Unknown info
strings stay plain. A grammar that fails to load leaves that block plain and does
not stop the rest of the document.

The colorizers work on a logical value, not on raw source. Escapes decode,
interpolation holes become gaps, and folded YAML lines join with spaces. Every
logical character keeps a source offset, so a color lands on the characters that
produced it. The C# path reuses the language server's definition answer and
caches it by symbol plus enclosing initializer or type; the extension never
starts a second compilation.

## What each colorizer colors

| Syntax | What is colored |
| --- | --- |
| Markdown | the union of CommonMark, GFM, Obsidian and common Pandoc/Docusaurus/MkDocs constructs — see [`docs/markdown-coverage.md`](docs/markdown-coverage.md); fenced code blocks are colored by their info string |
| YAML | keys, comments, quoted and unquoted scalars, lists, anchors and tags, flow punctuation, block scalars |
| TOML | table headers, keys, comments, strings, multiline strings, numbers and dates, booleans, arrays, inline tables |
| XML / HTML | tags, attributes, values, comments, CDATA, processing instructions, entities |
| LaTeX | commands, environments, comments, braces, math segments, macro parameters |
| TOON | comments, keys, array headers, field lists, list markers, primitive values |
| GraphQL | operations, fragments, keywords, variables, directives, strings and block strings, numbers, punctuation |
| CodeQL | keywords, annotations, type names, strings, comments, numbers, punctuation |
| SQL | keywords, strings, quoted identifiers, types, comments, numbers, parameter placeholders (`?`, `?1`, `:name`, `@name`, `$1`, `%s`, `%(name)s`), punctuation |
| CSS | selectors, properties, values, strings, numbers, comments |
| JSON / JSONC | keys, strings, numbers, booleans, null, punctuation |
| XPath | element and attribute names, axes, functions, strings, numbers, operators; limited, see [Limitations](#limitations) |
| XQuery | keywords, variables, function and element names, types, operators, strings, numbers, comments |
| XAML | XML elements and attributes, including `x:Class` and `x:Name`; markup extensions such as `{Binding Value}`, with the extension name, member and value colored apart |
| SPARQL | keywords, variables, IRIs, prefixed names, strings, numbers, comments |
| KQL | pipe operators, keywords, strings, numbers; queries that use `take` are limited, see [Limitations](#limitations) |
| PromQL | metric and label names, functions, strings, numbers, durations, operators, `offset`; word operators such as `by` and `and` are not colored, see [Limitations](#limitations) |
| JSON Pointer | reference tokens, numeric indexes, the `~0` and `~1` escapes |
| JSONPath | root and current nodes, names, wildcards, slices, filters and functions, with their operators |
| C# | keywords, types, identifiers, strings, numbers, comments, attributes; highlighting only, see [Limitations](#limitations) |

## Examples

Screenshots are collapsed to keep this page scannable. Expand a group to see the
rendered output.

### Host language screenshots

A string is denoted by a directive comment, an annotation, a tag or sigil, a
heredoc, or a gated call site. The [feature matrix](#host-languages) lists the
mechanism for each host, and [How denotation works](#how-denotation-works) gives
the precedence.

<details>
<summary><strong>Java, Kotlin, Python, Ruby, JavaScript, TypeScript, Go, Rust and Elixir</strong></summary>

#### Java

![Java directive (page 1 of 2)](docs/screenshots/java-directive_1.png)

![Java directive (page 2 of 2)](docs/screenshots/java-directive_2.png)

![Java annotation (page 1 of 2)](docs/screenshots/java-annotation_1.png)

![Java annotation (page 2 of 2)](docs/screenshots/java-annotation_2.png)

![Java call sites (page 1 of 2)](docs/screenshots/java-call-site_1.png)

![Java call sites (page 2 of 2)](docs/screenshots/java-call-site_2.png)

#### Kotlin

![Kotlin directive (page 1 of 2)](docs/screenshots/kotlin-directive_1.png)

![Kotlin directive (page 2 of 2)](docs/screenshots/kotlin-directive_2.png)

![Kotlin annotation (page 1 of 2)](docs/screenshots/kotlin-annotation_1.png)

![Kotlin annotation (page 2 of 2)](docs/screenshots/kotlin-annotation_2.png)

![Kotlin call sites (page 1 of 2)](docs/screenshots/kotlin-call-site_1.png)

![Kotlin call sites (page 2 of 2)](docs/screenshots/kotlin-call-site_2.png)

#### Python

![Python directive](docs/screenshots/python-directive.png)

![Python call sites](docs/screenshots/python-call-sites.png)

#### Ruby

![Ruby directive](docs/screenshots/ruby-directive.png)

![Ruby heredoc](docs/screenshots/ruby-heredoc.png)

![Ruby call sites](docs/screenshots/ruby-call-sites.png)

#### JavaScript

![JavaScript tagged template](docs/screenshots/javascript-tagged-template.png)

![JavaScript comment directive](docs/screenshots/javascript-comment-directive.png)

![JavaScript call site](docs/screenshots/javascript-call-site.png)

#### TypeScript

![TypeScript tagged template](docs/screenshots/typescript-tagged-template.png)

![TypeScript comment directive](docs/screenshots/typescript-comment-directive.png)

![TypeScript call site (page 1 of 2)](docs/screenshots/typescript-call-site_1.png)

![TypeScript call site (page 2 of 2)](docs/screenshots/typescript-call-site_2.png)

#### Go and Rust

![Go database/sql (page 1 of 2)](docs/screenshots/go-embedded_1.png)

![Go database/sql (page 2 of 2)](docs/screenshots/go-embedded_2.png)

![Rust sqlx and rusqlite](docs/screenshots/rust-embedded.png)

#### Elixir

![Elixir directive](docs/screenshots/elixir-directive.png)

![Elixir sigils](docs/screenshots/elixir-tagged-template.png)

![Elixir call sites](docs/screenshots/elixir-call-site.png)

</details>

### C# `[StringSyntax]` strings

```csharp
[StringSyntax("markdown")]
public required string Instructions { get; init; }

[StringSyntax("yaml")]
public required string Deployment { get; init; }

[StringSyntax("graphql")]
public required string Query { get; init; }

// ...

Instructions = """
    # Roslyn Essentials

    Roslyn is **The .NET Compiler Platform**.

    See the [documentation](https://learn.microsoft.com/dotnet/csharp/roslyn-sdk/).
    """,
Deployment = """
    # checkout service
    kind: Deployment
    replicas: 3
    """,
Query = """
    query OrderDetails($id: ID!) {
      order(id: $id) {
        id
        total
      }
    }
    """,
```

The small inlay hint after the opening `"""` — `markdown`, `yaml`, `graphql`,
etc. — tells you which embedded language the editor is currently coloring. It is
virtual text and never changes the source. It respects VS Code's
`editor.inlayHints.enabled` setting and can be disabled independently with
`showSyntaxHint`.

<details>
<summary><strong>C# attribute screenshots</strong> — Markdown, YAML, TOML, XML, LaTeX, TOON, GraphQL, CodeQL and SQL</summary>

![Markdown highlighting](docs/screenshots/cs-markdown.png)

![YAML highlighting (page 1 of 2)](docs/screenshots/cs-yaml_1.png)

![YAML highlighting (page 2 of 2)](docs/screenshots/cs-yaml_2.png)

![TOML highlighting](docs/screenshots/cs-toml.png)

![XML highlighting](docs/screenshots/cs-xml.png)

![LaTeX highlighting](docs/screenshots/cs-latex.png)

![TOON highlighting](docs/screenshots/cs-toon.png)

![GraphQL highlighting](docs/screenshots/cs-graphql.png)

![CodeQL highlighting](docs/screenshots/cs-codeql.png)

![SQL highlighting](docs/screenshots/cs-sql.png)

</details>

### Markdown fences

A fenced code block inside a Markdown string is colored in the language its info
string names:

- a target id or alias: `css`, `json` (`jsonc`), `xpath`, `xquery`, `xaml`,
  `sparql`, `kql`, `promql`, `csharp` (`cs`, `c#`, `c-sharp`);
- a host language with a highlight query: `java`, `kotlin`, `python`, `ruby`,
  `javascript`, `typescript`, `tsx`, `go`, `rust`, `elixir`;
- a hand-written colorizer, by the same id or alias that `[StringSyntax]`
  accepts: `markdown` (`md`), `yaml` (`yml`), `toml`, `xml` (`html`, `xhtml`),
  `latex` (`tex`), `toon`, `graphql` (`gql`), `codeql` (`ql`), `sql` (`postgres`,
  `postgresql`, `tsql`), `jsonpointer` (`json-pointer`), `jsonpath` (`json-path`).

A name that is both a colorizer and a host grammar, such as `xml`, uses the
colorizer, as `[StringSyntax]` does. Fences inside an indented string literal are
colored on the characters they came from, not shifted by the indentation. Unknown
info strings stay plain. A grammar that fails to load leaves its block plain and
does not stop the rest of the document. Fences are colored by grammar only: there
is no semantic analysis.

<details>
<summary><strong>Markdown fence screenshots</strong> — targets, host grammars and hand-written colorizers</summary>

![Markdown fences (page 1 of 2)](docs/screenshots/cs-markdown-fences_1.png)

![Markdown fences (page 2 of 2)](docs/screenshots/cs-markdown-fences_2.png)

![Markdown fences: targets (page 1 of 4)](docs/screenshots/cs-markdown-fences-targets_1.png)

![Markdown fences: targets (page 2 of 4)](docs/screenshots/cs-markdown-fences-targets_2.png)

![Markdown fences: targets (page 3 of 4)](docs/screenshots/cs-markdown-fences-targets_3.png)

![Markdown fences: targets (page 4 of 4)](docs/screenshots/cs-markdown-fences-targets_4.png)

![Markdown fences: host languages (page 1 of 4)](docs/screenshots/cs-markdown-fences-hosts_1.png)

![Markdown fences: host languages (page 2 of 4)](docs/screenshots/cs-markdown-fences-hosts_2.png)

![Markdown fences: host languages (page 3 of 4)](docs/screenshots/cs-markdown-fences-hosts_3.png)

![Markdown fences: host languages (page 4 of 4)](docs/screenshots/cs-markdown-fences-hosts_4.png)

![Markdown fences: colorizers (page 1 of 4)](docs/screenshots/cs-markdown-fences-colorizers_1.png)

![Markdown fences: colorizers (page 2 of 4)](docs/screenshots/cs-markdown-fences-colorizers_2.png)

![Markdown fences: colorizers (page 3 of 4)](docs/screenshots/cs-markdown-fences-colorizers_3.png)

![Markdown fences: colorizers (page 4 of 4)](docs/screenshots/cs-markdown-fences-colorizers_4.png)

</details>

### YAML strings with a schema

A YAML string is colored when the JSON schema the YAML language server associates
with the file says what language its value is written in. Declare it explicitly
in the schema:

```json
"instructions": { "type": "string", "contentMediaType": "text/markdown" }
```

```yaml
# yaml-language-server: $schema=./quiz.schema.json
instructions: |
  # Introduction

  **Read** the [documentation](https://example.com).
```

The extension asks the YAML language server which schemas apply to the document,
then follows the key and sequence path of each scalar through those schemas
(`questions[].prompt` works the same way). Only explicit declarations count:

- `contentMediaType` with a standard media type, for example `text/markdown`,
  `application/yaml`, `application/xml`, `text/html`, `application/sql`.
- `format` naming a supported hand-written colorizer, for example `markdown` or
  `sql`.

A property name is never enough, and a value declared as two languages is left
alone. The lookup needs the Red Hat YAML extension (`redhat.vscode-yaml`) and a
schema associated with the file. Turn the feature off with
`stringSyntaxColorizer.yamlSchemaStrings`.

A field that a schema describes as markdown in prose is not markdown to the
extension: the rule needs `contentMediaType` (or a `format` naming a colorizer)
in the schema itself. The lesson fixture below declares
`contentMediaType: text/markdown` on each answer's `text` and `explanation`, and
those values are colored as markdown.

<details>
<summary><strong>YAML schema screenshots</strong> — a modeline schema and a lesson fixture</summary>

![YAML schema highlighting](docs/screenshots/yaml-schema.png)

![YAML lesson with markdown fields (page 1 of 2)](docs/screenshots/yaml-lesson-markdown_1.png)

![YAML lesson with markdown fields (page 2 of 2)](docs/screenshots/yaml-lesson-markdown_2.png)

</details>

#### Which YAML strings are colored

The highlighter styles the characters you see in the editor. YAML rebuilds some
values from the source text: folds and joined lines become spaces, and escapes
decode to one character. Each character of the value maps back to the source
character it came from, so these values are colored on the source characters that
produced them.

| YAML form | Example | Colored | Reason |
| --- | --- | --- | --- |
| Literal block | `key: \|` then indented lines | yes | The text is the value, minus the indentation. |
| Single-line plain | `key: some text` | yes | The text is the value. |
| Single-line quoted, no escapes | `key: "some text"` | yes | The text between the quotes is the value. |
| Folded block | `key: >` then lines | yes | Line breaks become spaces; each character maps back to its source. |
| Plain or quoted across lines | `key: first` then `  second` | yes | The lines join with spaces; each character maps back to its source. |
| Double-quoted with escapes | `key: "a\nb"` | yes | `\n` decodes to one character; the color lands on the two source characters. |
| Single-quoted with `''` | `key: 'it''s'` | yes | `''` decodes to one quote; the color lands on the two source characters. |
| Alias | `key: *base` | no | The value is defined at the anchor, somewhere else. |
| Flow collection | `key: [a, b]`, `key: {k: v}` | no | The items sit inside brackets and are not scanned. |
| Keys | `key: ...` | no | Only values are colored. |

### JSON and TOML documents

A string in a JSON or TOML document is colored when the document's schema
declares it as another language, under the same explicit rules as YAML:
`contentMediaType` with a standard media type, or a `format` naming a supported
hand-written colorizer.

- **JSON:** a top-level `$schema` property, or a `json.schemas` entry whose
  `fileMatch` matches the file.
- **TOML:** a `#:schema <url>` directive at the top of the file, or an
  `evenBetterToml.schema.associations` entry.

Schemas are read from `file:` and `http(s):` URIs. A relative `$schema` or
`#:schema` resolves against the document's folder; a relative `json.schemas` URL
or association resolves against the workspace folder. Escapes decode the way the
language does, so a `\n` in a JSON string colors the two source characters that
produced it. Turn each part off with `stringSyntaxColorizer.jsonSchemaStrings` and
`stringSyntaxColorizer.tomlSchemaStrings`.

<details>
<summary><strong>JSON and TOML schema screenshots</strong></summary>

![JSON schema highlighting](docs/screenshots/json-schema.png)

![TOML schema highlighting](docs/screenshots/toml-schema.png)

</details>

### Target syntaxes

The same colorizers are available as `[StringSyntax]` targets, Markdown fence
languages and host-string denotations.

<details>
<summary><strong>CSS, JSON, XPath, XQuery, XAML, SPARQL, KQL, PromQL and C#</strong></summary>

![CSS highlighting](docs/screenshots/cs-css.png)

![JSON highlighting](docs/screenshots/cs-json.png)

![XPath highlighting](docs/screenshots/cs-xpath.png)

![XQuery highlighting](docs/screenshots/cs-xquery.png)

![XAML highlighting](docs/screenshots/cs-xaml.png)

![SPARQL highlighting](docs/screenshots/cs-sparql.png)

![JSON Pointer highlighting](docs/screenshots/cs-jsonpointer.png)

![JSONPath highlighting](docs/screenshots/cs-jsonpath.png)

![KQL highlighting](docs/screenshots/cs-kql.png)

![PromQL highlighting](docs/screenshots/cs-promql.png)

![C# highlighting (page 1 of 2)](docs/screenshots/cs-csharp_1.png)

![C# highlighting (page 2 of 2)](docs/screenshots/cs-csharp_2.png)

</details>

## Requirements

- VS Code 1.85 or newer.
- Host languages (Java, Kotlin, Python, Ruby, JavaScript, TypeScript, Go, Rust,
  Elixir) need nothing else: their grammars ship inside the extension.
- C# `[StringSyntax]` resolution needs a C# language server that answers
  **Go to Definition**. **C# Dev Kit** is recommended and is what the integration
  test and showcase use.
- The project declaring the annotated C# symbol must be part of the loaded
  solution/workspace. For a quick trial, open
  `showcase/StringSyntaxShowcase.csproj`.
- `/*lang=...*/` comments work without a language server.
- YAML schema strings need the Red Hat YAML extension (`redhat.vscode-yaml`),
  which is also what provides the schema association.
- TOML documents need a TOML language mode. Even Better TOML provides one and
  reads the `evenBetterToml.schema.associations` setting.
- The showcase project targets .NET 10, but the extension itself does not need
  the .NET SDK.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `stringSyntaxColorizer.enabled` | `true` | Turn coloring on or off. |
| `stringSyntaxColorizer.enabledSyntaxes` | all supported | Syntax ids or aliases to colorize. Empty means every supported syntax. |
| `stringSyntaxColorizer.useLanguageServer` | `true` | Resolve the assigned symbol with Go to Definition. When off, only `lang=` comments are honored. |
| `stringSyntaxColorizer.honorLangComments` | `true` | Honor `/*lang=...*/` comments. |
| `stringSyntaxColorizer.interpolatedStrings` | `true` | Colorize literal text in interpolated strings; holes keep their C# highlighting. |
| `stringSyntaxColorizer.yamlSchemaStrings` | `true` | Color YAML strings whose schema declares an embedded language. Needs the Red Hat YAML extension. |
| `stringSyntaxColorizer.inferFromCallSites` | `true` | Denote SQL passed to known query calls in host languages. Off leaves only explicit denotations. |
| `stringSyntaxColorizer.jsonSchemaStrings` | `true` | Color JSON strings whose schema declares an embedded language. |
| `stringSyntaxColorizer.tomlSchemaStrings` | `true` | Color TOML strings whose schema declares an embedded language. |
| `stringSyntaxColorizer.maxLiteralLength` | `200000` | Skip individual literals longer than this. |
| `stringSyntaxColorizer.showSyntaxHint` | `true` | Show the native language inlay hint after a multi-line opening delimiter. Respects `editor.inlayHints.enabled`. |
| `stringSyntaxColorizer.debug` | `false` | Write resolution details to the **StringSyntax Colorizer** output channel. |

## Commands

- **StringSyntax Colorizer: Toggle Highlighting** — off for the current session.
- **StringSyntax Colorizer: Refresh** — clear caches and re-analyze visible files.
- **StringSyntax Colorizer: Inspect String at Cursor** — show the target,
  definition, StringSyntax value, selected colorizer and why a literal is or is
  not colored. Works for host-language files, C#, YAML and JSON/TOML documents.
- **StringSyntax Colorizer: Clear Resolution Cache**.

## Limitations

- The colorizers are small tokenizers, not parsers or validators. They do not
  report syntax errors or provide completion, formatting or navigation.
- Host literals are found by a lexical scan, not a full parse. String
  concatenation is not joined, and an apostrophe in JSX text can confuse the
  JavaScript scanner.
- C# `[StringSyntax]` resolution considers only direct assignments and named
  arguments. Positional arguments, return values, collection elements and
  concatenations are ignored.
- C# definition resolution depends on the C# language server. If the referenced
  project is not loaded, the literal stays plain; **Refresh** retries manually.
- C# attribute aliases and `nameof(...)` syntax arguments are not resolved.
- C# resolutions are cached by symbol plus the enclosing initializer/with
  expression or, for method-body assignments, the enclosing type. Two same-named
  parameters in different methods of one type can still share a cached
  resolution.
- YAML schema strings: see [Which YAML strings are colored](#which-yaml-strings-are-colored).
  JSON and TOML documents follow the same rules. XML documents are not analyzed
  for schemas yet.
- Schema lookup has no public query in the Red Hat YAML extension yet. It uses
  the language server's `yaml/get/jsonSchema` request through the extension's
  undocumented `_yamlClient` field, and prefers a public
  `getSchemasForDocument` if the extension ever provides one. If neither works,
  YAML schema coloring stops; C# coloring is unaffected.
- Schema `format` resolves only hand-written colorizers. The nine tree-sitter
  targets are not yet accepted as schema `format` values; see the roadmap.
- XPath: the grammar does not parse an axis name used as an element (for example
  `/root/child`) or spaces around `=` in a predicate (for example
  `[ @id = "1" ]`). Those parts stay plain. `//a/b` and `//a[@id="1"]` parse.
- KQL: the grammar does not parse the `take` operator, so queries that use it can
  be colored incompletely. Clean inputs are colored in full.
- PromQL: the word operators `and`, `or`, `unless`, `atan2`, `by`, `without`,
  `on`, `ignoring`, `group_left`, `group_right` and `bool` are not colored. The
  grammar gives them no node, so no highlight query can match them.
- C#: highlighting only. The grammar gives syntax, not semantics: a method is
  colored by its declaration shape, and no name is resolved across files or
  overloads.
- Decoration colors are theme-color based (terminal ANSI colors for the syntax
  categories). Font sizes cannot be changed through the decoration API.
- C# Dev Kit already colors some built-in syntaxes (for example JSON). XML is
  included for consistency; disable it with `enabledSyntaxes` if you prefer the
  built-in look.

## Privacy

StringSyntax Colorizer collects no telemetry and sends no analytics. It does not
require an account. The only network requests are the schemas a document
explicitly references (`$schema`, `#:schema`, `yaml.schemas`, the YAML schema
store, or the relevant settings), plus whatever the language server you already
use does on its own. Remote schemas are fetched directly by the extension, with a
5 second timeout, a 2 MB limit and at most three redirects. Local file schemas are
read from disk.

## Development

```powershell
npm ci
npm run compile
npm test            # unit tests, no VS Code needed
npm run package     # produces string-syntax-colorizer-1.0.0.vsix
npm run deploy      # package + install into VS Code
```

The extension has four pipelines:

- `src/engine.ts` routes a document to C#, a host language, a schema document or
  YAML.
- `src/syntaxes/` contains the hand-written tokenizers; `src/targets/` contains
  the tree-sitter targets.
- `src/hosts/` contains the lexical literal scanners and denotation tables.
- `src/value.ts` and `src/highlight.ts` map logical values back to source ranges.

### Showcase and screenshots

`showcase/` is a self-contained C# project used only for screenshots, manual QA
and the integration test. It is independent of any other repository.

```powershell
npm run screenshots
```

Screenshots and the integration test start VS Code on a separate Windows desktop
created for the run. The launcher checks that no run window appears on the active
(input) desktop, and it terminates the run if one does. In measured runs the
active desktop stayed unchanged and the foreground window did not change. This is
an operating-system check, not a guarantee about what a person would see: whether
the run window can be seen by switching to that desktop has not been tested. The
run uses a throwaway profile and extensions folder and closes the private desktop
when it finishes. The build step and the launcher are in `scripts/headless/`.

The screenshot runner opens each entry of `test/screenshots/catalog.ts` with
`preserveFocus`, waits until the extension reports applied ranges, and captures
the window with `PrintWindow`. Images are written to `docs/screenshots/`. A unit
test fails when a supported syntax or an embedding source has no catalog entry or
no image, so a new language cannot ship without its screenshot.

### Integration test

`npm run test:integration` opens the `showcase/` project and checks C# attribute
resolution, the CSS target, a plain unannotated string, the event-driven refresh
path and YAML schema highlighting. It needs C# Dev Kit and the Red Hat YAML
extension installed, plus a .NET SDK that can build the showcase project. Like
the screenshot runner, it uses a private Windows desktop and a throwaway profile.

## Contributing

Issues and pull requests are welcome. See
[`CONTRIBUTING.md`](https://github.com/Rekkonnect/Code.StringSyntaxHighlighting/blob/main/CONTRIBUTING.md)
for the build, test and language-addition checklist. Security reports should
follow
[`SECURITY.md`](https://github.com/Rekkonnect/Code.StringSyntaxHighlighting/blob/main/SECURITY.md)
instead of a public issue.

## License

MIT. See [`LICENSE`](LICENSE). Vendored grammars and the tree-sitter runtime keep
their upstream licenses; see [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)
and `grammars/manifest.json`.
