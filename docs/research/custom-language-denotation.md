# Custom language denotation

Design note. User-defined language names are not implemented in 1.0.x. This note
describes the current denotation model and the options for adding names that the
extension does not ship.

## What exists today

A host literal is denoted by one of four explicit forms, in this priority order: a
directive comment, a JVM annotation, a tagged template, a heredoc identifier, then
a gated call-site rule. `src/denotation.ts` implements that order in
`resolveDenotation` and returns the *raw* name; resolution against the shipped
registry happens later, in `analyzeHostText`. `src/targets/index.ts`
`resolveTarget` accepts a shipped target id/alias or a hand-written colorizer id,
and nothing else.

C# has a second, separate path. `src/context.ts` `langCommentSyntax` reads
`/*lang=...*/` or `//lang=...` and `src/analyze.ts` then resolves the name through
`findColorizer` or `resolveTarget`. The C# symbol catalog is `src/resolver.ts`
`DefinitionResolver`: it resolves an assigned name to its declaration with the
language server and reads the `[StringSyntax]` attributes on it.

## What a user writes, per host

| Host | Directive comment | Annotation | Tagged template | Heredoc | Call sites |
| --- | --- | --- | --- | --- | --- |
| Java | `// language=sql`, `/* language=sql */`, same-line `/*sql*/` | `@Language("SQL")` | — | — | yes |
| Kotlin | same as Java | `@Language("SQL")` | — | — | yes |
| Python | `# language=sql` | — | — | — | yes |
| Ruby | `# language=sql` | — | — | `<<~SQL` | yes |
| JavaScript / TypeScript | `// language=sql`, `/*sql*/` | — | `sql`, `gql`, `graphql`, `css`, `html`, `xml` | — | yes |
| Go | `// language=sql` | — | — | — | yes |
| Rust | `// language=sql` | — | — | — | yes |
| Elixir | `# language=sql` | — | — | `~SQL` sigil | yes |
| C# | `/*lang=sql*/` or `//lang=sql`, **same line only** | `[StringSyntax("SQL")]` on a symbol | — | — | — |

Comment syntaxes come from `HostAdapter.commentStyles` (`src/hosts/types.ts`);
`directiveComment` accepts both a same-line `/*...*/` and a previous-line comment in
any of those styles (`src/denotation.ts`).

## Scope

- **Per literal**: the directive comment, annotation, tag and heredoc. This is the only
  scope every host has.
- **Per symbol**: C# only. `TargetRef` kind `assignment` / `namedArgument`
  (`src/context.ts`), resolved through the language server.
- **Per file**: no mechanism for strings. `files.associations` maps a file extension to
  a VS Code language id (whole file); `json.schemas` and `xml.fileAssociations` map
  file patterns to schemas. No equivalent exists for an embedded-language name.
- **Per project**: workspace settings. No string denotation setting exists.

## Precedence, and one asymmetry

The order is fixed. For C#, `findTarget` tries `langCommentSyntax` *before* symbol
resolution, so `/*lang=*/` outranks `[StringSyntax]`. Two asymmetries are worth
recording: host directive comments may sit on the line above the literal, while C#
`//lang=` must be on the same line (`src/context.ts`); and `parseDirective` ignores
`prefix=` and `suffix=`, which the C# reader also ignores.

## Naming an unknown language

`resolveTarget` returns undefined for an unknown name, and the pipeline reports
`unsupported-syntax` (`src/denotation.ts`, `src/analyze.ts`). The inspect command
surfaces it as "The StringSyntax value has no supported colorizer"
(`src/extension.ts`).

Three designs were considered.

**A. No support (status quo).** The failure mode is explicit and cheap. It does not
answer the request.

**B. A settings alias table.** `stringSyntaxColorizer.languageAliases`, an object
mapping a user's name to a shipped target id or colorizer id, read in `src/config.ts`
and applied inside `resolveTarget`/`findTargetId`. Scope: user or workspace settings,
workspace wins. Cost: one setting and one resolver hook. It covers the common case — a
name that is a synonym for something already shipped — and keeps the fixed precedence
and the single target-id space.

**C. A user-supplied `.wasm` grammar.** `stringSyntaxColorizer.customLanguages`, each
entry naming a grammar file and a highlight query, loaded through the same runtime.
`loadGrammar` already catches load failures and logs them (`src/treesitter/runtime.ts`),
so a bad file degrades to `unsupported-syntax` instead of crashing. The costs are real:

- **Security.** The grammar is a WebAssembly module executed in the extension host.
  web-tree-sitter instantiates it with `WebAssembly.instantiate`; it is compiled C and
  cannot call Node APIs directly, but it is arbitrary machine code in the sandbox — a
  malicious or buggy grammar can loop (denial of service), exhaust memory, or exploit a
  binding bug. I found no documented sandbox escape in web-tree-sitter, but the
  boundary is a risk, not a proof.
- **ABI.** web-tree-sitter 0.27.1 supports parser ABI 13-15; some prebuilt `.wasm`
  files use an older dynamic-linking format that newer web-tree-sitter cannot load
  even when the ABI is supported. A user grammar must be rebuilt with a matching CLI.
- **Size.** Grammars are megabyte-scale: kotlin 6.0 MB, typescript 1.4 MB, ruby 2.1 MB
  (`grammars/manifest.json`). A user grammar adds runtime memory and parse time, not
  VSIX size.
- **Highlight value.** `highlightValue` maps each capture through the target's
  `captures` map (`src/highlight.ts`). A custom grammar has no
  `TreeSitterTarget`, so every capture stays plain: the user gets a parse tree with no
  colors. A capture-mapping format for user grammars is a larger design than "load a
  wasm", and `readQueryFile` reads only from the extension folder.

## Recommendation

Ship **B only**: a workspace/user `languageAliases` table applied to every denotation
source (directive comment, annotation, tag, heredoc, call site, C# `[StringSyntax]`,
C# `// lang=`). Reject C for now. Without a reviewed-grammar story and a user-facing
capture mapping, a custom grammar yields almost no highlighting, and it opens the
extension to arbitrary wasm. When a genuinely new language is needed, the supported
path is to contribute a target — grammar, `highlights.scm` and a `captures` map — to
the extension, as the program already does for SPARQL, KQL and PromQL. An unknown name
that is not aliased keeps the explicit `unsupported-syntax` failure.

## Open questions

- Should the alias table also accept a call-site glob (a settings "symbol catalog")?
  The symbol-catalog idea is tracked in `docs/Roadmap.md`; this note treats it as the
  C# language-server resolution.
- Should C# `// lang=` accept the previous-line form to match the hosts?
- Should an alias be allowed to shadow a shipped id? I assume no.

## Sources

- `src/denotation.ts`, `src/context.ts`, `src/analyze.ts`, `src/resolver.ts`,
  `src/targets/index.ts`, `src/targets/types.ts`, `src/treesitter/runtime.ts`,
  `src/value.ts`, `src/highlight.ts`, `src/config.ts`, `grammars/manifest.json`.
- web-tree-sitter WASM compatibility: <https://github.com/tree-sitter/tree-sitter/blob/master/lib/binding_web/README.md>
- tree-sitter ABI versions: <https://tree-sitter.github.io/tree-sitter/using-parsers/7-abi-versions.html>
- tree-sitter language injection (`injections.scm`): <https://tree-sitter.github.io/tree-sitter/3-syntax-highlighting.html>
- `language={id}` comment injection precedent: <https://marketplace.visualstudio.com/items?itemName=FireDragon91245.comment-language-injection>
