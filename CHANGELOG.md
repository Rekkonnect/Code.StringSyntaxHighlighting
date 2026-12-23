# Changelog

All notable changes to StringSyntax Colorizer are recorded here. The project
follows semantic versioning after 1.0.0.

## Unreleased

- Documented the full per-release procedure for updating both registries
  (VS Code Marketplace and Open VSX), including Trusted Publishing setup,
  manual/token fallbacks, verification and optional distribution channels.

## 1.0.0 - first public release

The first public, MIT-licensed release. Free, no telemetry, no account.

### Highlighting

- C# strings annotated with `[StringSyntax("...")]`, resolved through the C#
  language server's **Go to Definition** without a second compilation. Regular,
  verbatim, raw and interpolated strings are supported; interpolation holes keep
  their normal C# colors.
- `/*lang=...*/` comments, which work without a language server.
- 20 embedded syntaxes: Markdown, YAML, TOML, XML/HTML, LaTeX, TOON, GraphQL,
  CodeQL, SQL, CSS, JSON/JSONC, XPath, XQuery, XAML, SPARQL, KQL, PromQL, JSON
  Pointer, JSONPath and C#.
- 9 host languages: Java, Kotlin, Python, Ruby, JavaScript, TypeScript, Go, Rust
  and Elixir. Strings are denoted by directive comments, Java/Kotlin `@Language`
  annotations, JavaScript/TypeScript tagged templates, Elixir sigils, Ruby
  heredoc identifiers, or gated SQL call-site rules.
- Markdown fenced code blocks are colored by the language in their info string,
  using a target, a host grammar or a hand-written colorizer. Fences inside
  indented C# raw strings are mapped to the correct source characters.
- Schema-driven strings in YAML, JSON/JSONC and TOML documents. A value is
  colored only when its JSON Schema declares `contentMediaType` or a `format`
  naming a supported hand-written colorizer; property names are never used as a
  guess.
- JSONC documents (`.jsonc`, or a VS Code language id of `jsonc`) use the same
  schema path as JSON. The tree-sitter JSON grammar tolerates comments, and the
  `$schema` reader has a lexical fallback for commented documents.
- JSON Pointer (RFC 6901) and JSONPath (RFC 9535) colorizers.
- SQL parameter placeholders (`?`, `?1`, `:name`, `@name`, `$1`, `%s`,
  `%(name)s`) in every SQL context, with look-alikes excluded.
- Language names are case-insensitive and alias-aware everywhere: directive
  comments, annotations, tags, heredoc identifiers, `[StringSyntax]`, fence info
  strings and `enabledSyntaxes`. A central alias table holds short names such as
  `js`, `ts`, `py`, `rb`, `kt`, `rs`, `golang`, `ex`, `yml`, `md`, `tex`, `gql`,
  `ql`, `postgres`, `html` and `jsonc`.
- A native inlay hint after the opening delimiter of multi-line literals shows
  the detected language. It is virtual text, respects `editor.inlayHints.enabled`
  and can be disabled with `showSyntaxHint`.
- XAML markup extensions are colored token by token, including nested forms such
  as `{Binding Source={StaticResource Model}, Path=Title}`.
- YAML values are colored across folded blocks, multi-line scalars and decoded
  escapes, with every logical character mapped back to its source.

### Editor integration

- Four commands: Toggle Highlighting, Refresh, Inspect String at Cursor, and
  Clear Resolution Cache.
- Twelve settings covering the master switch, syntax selection, language-server
  resolution, language comments, interpolated strings, YAML/JSON/TOML schema
  strings, call-site inference, literal length, inlay hints and debug logging.
- A **StringSyntax Colorizer** output channel for analysis and resolution
  details, off by default.
- No telemetry, no analytics, no account and no background service. The only
  network requests are schemas a document explicitly references, with a
  5 second timeout, a 2 MB limit and at most three redirects.

### Packaging

- The web-tree-sitter runtime and every grammar are vendored in the VSIX, with
  their licenses recorded in `THIRD-PARTY-NOTICES.md` and
  `grammars/manifest.json`.
- The screenshot catalog covers every supported syntax and every embedding
  source. The catalog test fails when an image or its README entry is missing.
- The integration suite and the screenshot runner use a private Windows
  desktop and a throwaway profile, and never touch the user's desktop or
  extensions.

### Documentation

- The README leads with the nine host languages and presents C# as one
  first-class source among several.
- Screenshot galleries are collapsed in `<details>` sections, so the feature
  matrix, current scope and roadmap remain scannable.
- The feature matrix covers every embedded syntax, every host mechanism and the
  three schema-driven document formats.
- The Marketplace description names the host languages first.
