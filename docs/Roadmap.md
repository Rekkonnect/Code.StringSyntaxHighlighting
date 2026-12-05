# Roadmap

This is the public roadmap for StringSyntax Colorizer. It records what is
shipped, what comes next, and what is still being researched. There are no
dates; the order is the priority.

## Principles

- **Explicit denotation.** A string is colored only when the source names its
  language: a `[StringSyntax]` attribute, a directive comment, an annotation, a
  tag, a heredoc identifier, a known call site, or a schema declaration. A
  property or variable name is never enough.
- **Highlighting, not tooling.** The extension colors strings. It does not
  validate, complete, format, navigate, or run the embedded language.
- **Reuse, do not rebuild.** C# uses the language server you already run; the
  extension does not load a second compilation or a Roslyn package.
- **Free and quiet.** MIT, no telemetry, no account, no paid tier, and no
  background network traffic beyond the schemas a document explicitly names.
- **A language ships complete.** Every syntax gets a colorizer or grammar, unit
  tests, a showcase, a screenshot, and a README entry.

## Shipped in 1.0.x

- 9 host languages: Java, Kotlin, Python, Ruby, JavaScript, TypeScript, Go, Rust
  and Elixir. Strings are denoted by directive comments, annotations, tagged
  templates, sigils, heredoc identifiers, or gated SQL call-site rules.
- 20 embedded syntaxes: Markdown, YAML, TOML, XML/HTML, LaTeX, TOON, GraphQL,
  CodeQL, SQL, CSS, JSON/JSONC, XPath, XQuery, XAML, SPARQL, KQL, PromQL, JSON
  Pointer, JSONPath and C#.
- C# strings annotated with `[StringSyntax]`, plus `/*lang=...*/` comments,
  interpolated strings and raw strings.
- Schema-driven strings in YAML, JSON/JSONC and TOML documents.
- Markdown fenced code blocks inside highlighted Markdown strings.
- Native inlay hints, an inspect command, a debug output channel, and settings
  for every source and syntax family.

## Language support status

| Area | Status |
| --- | --- |
| 9 host languages | shipped |
| 20 embedded syntaxes | shipped |
| C# `[StringSyntax]` strings | shipped |
| YAML, JSON and TOML schema-driven documents | shipped |
| Markdown fenced code blocks | shipped |
| XML documents (element text and attribute values) | planned, 1.1 |
| Schema inference for tree-sitter targets (`json`, `css`, `xpath`, ...) | planned, 1.1 |
| Custom language names and workspace aliases | planned, 1.2 |
| Symbol-signature catalog (for example `RawSQL` properties) | planned, 1.2 |
| C# `// lang=...` override on the previous line | planned, 1.2 |
| Concatenated literals (`"a" + "b"`) | planned, 1.3 |
| DRL/JDrools | research |
| Nested code fences inside a Markdown fence | research |
| Additional host and embedded languages | by demand |

## 1.1 — Complete the document formats

### Schema inference for every supported syntax

Today JSON Schema `contentMediaType` and `format` resolve only the hand-written
colorizers. A schema can say `format: "markdown"` or `format: "sql"`, but not
`format: "json"` or `format: "css"`, because those are tree-sitter targets. The
same gap applies to media types such as `application/json` and `text/css`.

Add the tree-sitter targets to schema denotation, including the media types that
name them. The document analyzers then load the target grammar through the same
runtime the C# path uses and map its captures back to source ranges. The feature
must keep working when a grammar fails to load: the value stays plain and the
rest of the document is unaffected.

### XML documents

XML is the remaining schema-driven document format. XSD has no
`contentMediaType`, so the design note recommends a settings association by file
glob, mirroring `json.schemas`:

```json
"stringSyntaxColorizer.xmlLanguages": [
  { "pattern": "**/*.xaml", "target": "xaml" }
]
```

The XML colorizer already exists, and the `xaml` target already reuses the XML
grammar. The new work is the document branch, the path matching and the tests.
See [`docs/research/xml-document-denotation.md`](research/xml-document-denotation.md)
for the alternatives that were considered.

## 1.2 — Let projects name their own languages

### Custom language names and workspace aliases

Add a `stringSyntaxColorizer.languageAliases` setting that maps a project's name
to a supported syntax id, for example:

```json
"stringSyntaxColorizer.languageAliases": {
  "pg": "sql",
  "kql-query": "kql"
}
```

The table applies to every denotation source: directive comments, annotations,
tags, heredoc identifiers, call sites, `[StringSyntax]` and C# comments. Unknown
names keep the explicit `unsupported-syntax` result. The design note recommends
this settings table over loading user-supplied WebAssembly grammars; see
[`docs/research/custom-language-denotation.md`](research/custom-language-denotation.md).

### Symbol-signature catalog

Some teams mark a string by the symbol it is assigned to, not by an attribute:
a property called `RawSql`, a parameter named `queryText`, or a field in a
generated client. Add a small textual catalog that maps a symbol signature or a
name pattern to a syntax id. It is a manual, reviewable mapping, not an
inference from the name alone.

### C# `// lang=...` on the previous line

Host languages already accept a directive on the line above the literal. C# only
accepts the same-line form. Make C# accept both, and let the comment override a
`[StringSyntax]` attribute, as it already does when both are on one line.

## 1.3 — Join strings that are split across lines

A query is often built with concatenation:

```java
String sql = "select id, name " +
             "from catalog " +
             "where enabled = true";
```

The current value model maps one literal to one continuous source range. Joining
pieces needs a piecewise value where each character keeps its own source range and
the `+` and line breaks are explicit gaps. Start with Java and Kotlin, where the
pattern is most common, then extend to C# and the other hosts.

See [`docs/research/drl-and-concatenation.md`](research/drl-and-concatenation.md)
for the value-model questions and the prevalence evidence.

## Research and later

### DRL/JDrools

The only tree-sitter DRL grammar is a single-author 0.1.0 release under AGPL-3.0
with no prebuilt WebAssembly and no denotation convention. Start only when a
maintained, permissively licensed grammar and a real call-site or directive
convention exist. The alternative is to contribute a target with a reviewed
grammar, as SPARQL, KQL and PromQL did.

### Nested code fences

A Markdown fence is colored by the language in its info string. A fence inside a
fence, or a code span that contains a fence, is not re-parsed. Add this only if
real documents need it; it complicates the fence scanner and the source mapping.

### Additional languages

New host languages need a literal scanner, a comment syntax, and at least one
denotation mechanism. New embedded syntaxes need a maintained grammar with a
permissive license, a highlight query, a capture map, and a way to be denoted.
Likely candidates, in no promised order:

- **Hosts:** PHP, C/C++, Swift, Scala, Dart, Lua, PowerShell, Bash, R, Julia.
- **Embedded:** HCL/Terraform, Protobuf, Jsonnet, CUE, Nix, Dockerfile,
  CSV/TSV, DRL.

To request one, open an issue with a real use case, a public grammar or
colorizer plan, and an example of how the language is written in source.

## Not planned

- Completion, validation, formatting, rename, or go-to-definition for the
  embedded language.
- A Roslyn analyzer, a second compilation, or a background language server.
- Telemetry, accounts, paid tiers, or trial restrictions.
- Guessing a language from a property or variable name.
