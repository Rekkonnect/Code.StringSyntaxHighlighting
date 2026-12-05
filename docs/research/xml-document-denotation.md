# XML document denotation

Design note. XML document analysis is not implemented in 1.0.x. This note
describes the options for denoting the language of an XML document or of its
element text and attribute values.

## The problem

JSON Schema has `contentMediaType`, which says what a string's media type is, and the
extension already reads it in the schema-document path (`src/schemaSource.ts`). XSD has
no equivalent. `xs:annotation`/`xs:appinfo` is the only general annotation point, and it
is defined as "information for tools, stylesheets and other applications" — a free-form
container, not a typed media-type slot. The W3C `xmime:expectedContentTypes` attribute
does exist, but it is scoped to `xs:base64Binary` / `xs:hexBinary` element content, so it
cannot express "this document's text is XAML". So a user needs a place to say which
language an XML document's content is.

## What exists today

`src/syntaxes/xml.ts` is a hand-written colorizer: tags, attribute names and values,
comments, CDATA, processing instructions, DOCTYPE and entities. It does not validate XML
and it reads no schema. `xml` is a grammar id in `grammars/manifest.json` (47 KB, MIT,
built from `tree-sitter-grammars/tree-sitter-xml`), and `xaml` is a shipped target that
reuses the `xml` grammar with its own capture map (`src/targets/xaml.ts`). The extension
has no XML document path: `AnalysisEngine.analyze` routes hosts, YAML, schema documents
and C# (`src/engine.ts`).

An XML denotation is therefore a new whole-document branch, not a `HostAdapter` and not a
string-level denotation.

## Options

| Option | What the user edits | What the extension reads | Interaction and cost |
| --- | --- | --- | --- |
| XSD `appinfo` | The XSD | Must parse the XSD itself | High. The extension has no XSD parser; the colorizer is not a validator. The XSD is normally consumed by the Red Hat XML language server, so this either adds XSD parsing or a dependency on that server. `appinfo` is a tool slot, not a highlighting hint. |
| Companion mapping file | A JSON file (e.g. `.vscode/string-syntax/xml.json`) | The mapping file | Low. A second file to maintain, and a private format; no standard to point at. |
| `xsi:schemaLocation` / `xsi:noNamespaceSchemaLocation` | The XML root element | The attribute, then the XSD | Medium-high. Two-step resolution, and it still needs the XSD's `appinfo` to learn the target. These attributes are validation hints only; processors may ignore them. |
| Settings association by file glob | `.vscode/settings.json` | Settings + the document's path | Low. Mirrors `json.schemas` and `xml.fileAssociations`; no document or XSD edit; works without the Red Hat XML extension. File-path scope only. |
| Document-level processing instruction | The XML prolog | The PI text | Low. The existing colorizer already has a `pi` mode (`src/syntaxes/xml.ts`). Travels with the document, so a shared file carries its own denotation. Non-standard, and other tools will ignore it. |

## Recommendation

Ship the **settings association by file glob**: a
`stringSyntaxColorizer.xmlLanguages` array of `{ "pattern": "**/*.xaml", "target":
"xaml" }`, resolved in a new XML branch of `AnalysisEngine` alongside the YAML branch.
It is per-project, needs no document or XSD edit, keeps `src/syntaxes/xml.ts` untouched,
uses only public settings, and is the same shape the JSON and TOML document path already
uses.
The glob is evaluated against the document path with `json.schemas` semantics (last
matching pattern wins, `!` excludes). A document-level PI is a reasonable second tier
resolved *after* the glob if per-document control is later wanted, but it should not be
the primary mechanism: it puts a private artifact in files that are often shared, and a
PI must sit in the prolog.

The XAML target needs no change: it already reuses the `xml` grammar, so an association
to `target: "xaml"` is a target lookup, not a new grammar.

## Open questions

- Should the pattern match the file path only, or also the root element / namespace? A
  path glob is simpler and matches `json.schemas`; a namespace is more precise and the
  `xml` grammar is cheap enough to parse for it. Path only, to start.
- Should the target be a `TreeSitterTarget` only, or also a hand-written colorizer?
- Is per-element denotation in scope (an embedded language inside one element's text)?
  This note covers the document level only.

## Sources

- `src/syntaxes/xml.ts`, `src/engine.ts`, `src/targets/xaml.ts`, `grammars/manifest.json`.
- XSD annotations and `appinfo`: <https://www.datypic.com/books/defxmlschema1/chapter06.html>
  and the W3C primer on annotations: <http://stylusstudio.com/w3c/schema0/CommVers.htm>
- `xmime` is binary-only: <https://www.w3.org/TR/xml-media-types/>
- JSON `contentMediaType` in the VS Code JSON language service:
  <https://github.com/microsoft/vscode-json-languageservice/blob/main/src/services/configuration.ts>
- VS Code `json.schemas` (glob `fileMatch`, `!` exclusion):
  <https://code.visualstudio.com/docs/languages/json>
- Red Hat XML schema association methods and `xml.fileAssociations`:
  <https://github.com/redhat-developer/vscode-xml/blob/main/docs/Validation.md>
  and <https://deepwiki.com/redhat-developer/vscode-xml/5.4-schema-association>
- `xsi:schemaLocation` is a hint: <https://stackoverflow.com/questions/740751/how-do-you-link-xml-to-a-xsd>
