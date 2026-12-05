# DRL/JDrools and concatenated Java strings

Design note. Neither feature is implemented in 1.0.x. This note records the
grammar and value-model questions they raise.

## (a) JDrools / DRL

**How DRL is embedded in Java strings.** DRL is normally a `.drl` resource file, but the
engine also accepts DRL text from a string. The published pattern builds the rule as a
Java string and hands it to the KIE resource API:

```java
String drl = "package drlstring;\n" +
    "dialect 'mvel'\n" +
    "rule Person_is_over_18\n" +
    "when\n" +
    "$person : Person(age > 18)\n" +
    "then\n" +
    "System.out.println(\"Person is \"+$person.getName());\n" +
    "end";
kieServices.getResources().newReaderResource(new StringReader(drl))
```

Note that the example already uses `+` concatenation to build the DRL, and the `then`
block is Java code escaped inside the DRL string. Source:
<https://stackoverflow.com/questions/34418812/drools-6-loading-and-executing-rule-from-string>.
Drools' own language reference defines DRL as a `.drl` notation with `package`, `unit`,
`import`, `declare`, `query`, `rule`, `when`, `then`, `end`:
<https://docs.drools.org/latest/drools-docs/drools/language-reference/index.html>.

**Is an explicit denotation common?** I found no convention. The string is passed to a
generic resource or file-system API (`newReaderResource`, `KieFileSystem.write`), so no
language name appears in the source at all. **Unverified:** I found no corpus study of
how often DRL-in-a-string occurs in real Java code; the evidence is one Q&A example plus
the engine's API shape. I also could not verify whether other entry points exist (for
example a `KieHelper.addContent(String, ...)` overload).

**The grammar gap.** A tree-sitter grammar does exist:
<https://github.com/iByteABit256/tree-sitter-drools> — version 0.1.0, AGPL-3.0, 0 stars,
12 commits, last commit 2026-02-22 in the tree-sitter parser list
(<https://github.com/tree-sitter/tree-sitter/wiki/List-of-parsers>), ABI 15, with a
`queries/highlights.scm`
(<https://raw.githubusercontent.com/iByteABit256/tree-sitter-drools/main/queries/highlights.scm>)
and `injection-regex: "^drools$"`
(<https://raw.githubusercontent.com/iByteABit256/tree-sitter-drools/main/tree-sitter.json>).
There is no npm package: <https://registry.npmjs.org/tree-sitter-drools> returns 404. The
official DRL parser is ANTLR4 inside Apache's repo, not tree-sitter:
<https://github.com/apache/incubator-kie-drools/issues/5678> and
<https://github.com/kiegroup/drools-lsp>.

So the gap is not "no grammar"; it is that the only tree-sitter grammar is a
single-author 0.1.0 with no adoption, an AGPL-3.0 license that is copyleft and would need
a licensing decision before vendoring into a VSIX, and no prebuilt wasm. **Cost of
vendoring it:** an ABI-15 grammar loads in web-tree-sitter 0.27.1 (supported range 13-15,
<https://tree-sitter.github.io/tree-sitter/using-parsers/7-abi-versions.html>), so it
would need a rebuild and a load test; plus a `src/targets/drools.ts` with a `captures`
map for the query's standard capture names, a `grammars/manifest.json` entry, and the
license review. The harder problem is denotation: with no convention, a DRL target needs
either a call-site rule (the resource/file-system entry points above) or a directive, and
a content gate is awkward because DRL can start with `package`, `rule` or `unit`.

## (b) Concatenated Java strings

**How often it occurs.** A crawl of 4.76 million files in 944,316 GitHub projects
classified 42% of Java files as constructing SQL statements via concatenation (540k
non-identifier concatenations in Java, plus interpolation), and 11.3% of Java files
concatenate into an identifier position. Source:
<https://cse.usf.edu/~ligatti/papers/SQL_SECRYPT24.pdf>. That study counts
interpolation and builder functions as concatenation, so it is an upper bound for the
`+` form. Before Java 15 text blocks, multi-line `+` concatenation was the only way to
write a long string (<https://stackoverflow.com/questions/878573/does-java-have-support-for-multiline-strings>,
<https://blog.jooq.org/please-java-do-finally-support-multiline-strings/>), and
`StringBuilder` chains are the other idiom.

**What the value model would need.** Today one `HostLiteral` has one `contentStart`, and
`buildValue` emits one source offset per logical character (`src/value.ts`). A
concatenation needs:

- a group of literals joined by operators, each with its own source range;
- a joined logical value whose characters map to *discontinuous* source ranges — the
  `+`, the whitespace and the line breaks between pieces have no source character in the
  value;
- a mapping that does not smear a span across a join. `mapValueRange` anchors `-1`
  characters to the nearest source character (`src/value.ts`), and
  `toSourceSpans` drops spans that collapse (`src/highlight.ts`), so a span
  crossing a `+` would collapse or stretch incorrectly;
- a decision about byte vs UTF-16 offsets, which matters more here because the
  logical text is assembled from several pieces.

A `StringBuilder` chain is harder still: the pieces are separate statements, so joining
them needs a statement-level scan with an ordering rule, not a single-expression scan.

**What I could verify:** the current single-literal model and its one-offset-per-character
contract (`src/value.ts`, `src/denotation.ts` `extentOf`); the value mapping; the
Java concatenation prevalence above. **What I could not:** the fraction of SQL-in-Java
that is multi-line `+` concatenation versus text blocks versus `StringBuilder` in a real
corpus — no corpus was available for this note, and the study above is a security
crawl, not a corpus of Java string styles.

## Recommendation

Implement **concatenation first**, for the JVM hosts (Java and Kotlin) as a bounded
slice: a piecewise value model where each piece keeps its own source range and the joins
are explicit gaps. It is a general improvement that benefits every host and every target,
and the prevalence evidence is strong. Defer **DRL**: there is no maintained grammar, the
only candidate is AGPL-3.0 with no adoption, there is no denotation convention, and the
audience is small. If DRL is later wanted, it should arrive as a contributed target with a
reviewed grammar and a call-site rule, not as a special case.

Order: (1) concatenation value model and Java/Kotlin literal grouping, with tests for the
joined value and the join gaps; (2) then reassess DRL.

## Open questions

- Should the join gap be a `-1` offset (as today) or a first-class "gap" so a span that
  crosses it is split into two source ranges rather than anchored to one side?
- Should concatenation apply only to literals in one expression, or also to
  `StringBuilder`/`append` chains across statements?
- Should the joined value require all pieces to be literals, or allow one interpolated
  piece (a hole) inside an otherwise constant concatenation?
- Is there a maintained, non-copyleft tree-sitter DRL grammar I missed? I searched npm
  (404) and the tree-sitter parser list, and found only the one repo above.

## Sources

- `src/value.ts`, `src/highlight.ts`, `src/denotation.ts`, `src/hosts/types.ts`,
  `src/hosts/java.ts`.
- DRL in a Java string: <https://stackoverflow.com/questions/34418812/drools-6-loading-and-executing-rule-from-string>
- Drools language reference: <https://docs.drools.org/latest/drools-docs/drools/language-reference/index.html>
- tree-sitter DRL grammar: <https://github.com/iByteABit256/tree-sitter-drools>
- npm `tree-sitter-drools` (404): <https://registry.npmjs.org/tree-sitter-drools>
- tree-sitter parser list (last commit, ABI): <https://github.com/tree-sitter/tree-sitter/wiki/List-of-parsers>
- tree-sitter ABI versions: <https://tree-sitter.github.io/tree-sitter/using-parsers/7-abi-versions.html>
- Apache DRL parser migration: <https://github.com/apache/incubator-kie-drools/issues/5678>
- KIE Drools LSP (ANTLR, not tree-sitter): <https://github.com/kiegroup/drools-lsp>
- SQL concatenation prevalence in Java: <https://cse.usf.edu/~ligatti/papers/SQL_SECRYPT24.pdf>
- Java multi-line string history: <https://stackoverflow.com/questions/878573/does-java-have-support-for-multiline-strings>
- jOOQ on Java multi-line strings: <https://blog.jooq.org/please-java-do-finally-support-multiline-strings/>
