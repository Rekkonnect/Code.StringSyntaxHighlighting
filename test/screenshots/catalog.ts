/**
 * The screenshot catalog and the embedding mechanisms it proves. The
 * catalog test fails when a supported syntax or an embedding source has no
 * entry, so a new language cannot ship without its screenshot.
 *
 * Adding a language: a colorizer in src/syntaxes (or a target in src/targets),
 * a showcase file, one entry here, the image in docs/screenshots, and a row in
 * README.md. Adding an embedding source (a new way to find embedded text, such
 * as a new schema-driven format): add its id to `embeddingSources` and an entry
 * here.
 */

/** How the embedded text is found. Each source needs at least one screenshot. */
export const embeddingSources = [
  'csharp-attribute',
  'yaml-schema',
  'java-comment-directive',
  'java-annotation',
  'java-call-site',
  'kotlin-comment-directive',
  'kotlin-annotation',
  'kotlin-call-site',
  'python-directive',
  'python-call-site',
  'ruby-directive',
  'ruby-heredoc',
  'ruby-call-site',
  'javascript-tagged-template',
  'javascript-comment-directive',
  'javascript-call-site',
  'typescript-tagged-template',
  'typescript-comment-directive',
  'typescript-call-site',
  'go-call-site',
  'rust-call-site',
  'elixir-directive',
  'elixir-tagged-template',
  'elixir-call-site',
  'json-schema',
  'toml-schema',
  'markdown-fence',
] as const;

export type EmbeddingSource = (typeof embeddingSources)[number];

export interface ScreenshotEntry {
  /** File name under docs/screenshots. */
  file: string;
  /** Canonical syntax id (see src/syntaxes) the image demonstrates. */
  syntax: string;
  /** How the embedded text is found in the showcase. */
  source: EmbeddingSource;
  /** Showcase file, relative to showcase/, that produces the image. */
  showcase: string;
}

import { entries as csharp } from './catalog/csharp';
import { entries as javaKotlin } from './catalog/java-kotlin';
import { entries as pythonRuby } from './catalog/python-ruby';
import { entries as javascriptTypescript } from './catalog/javascript-typescript';
import { entries as goRust } from './catalog/go-rust';
import { entries as elixir } from './catalog/elixir';
import { entries as targets } from './catalog/targets';
import { entries as sparqlKqlPromql } from './catalog/sparql-kql-promql';
import { entries as markdownFences } from './catalog/markdown-fences';
import { entries as documents } from './catalog/documents';
import { entries as yamlLesson } from './catalog/yaml-lesson';
import { entries as jsonpointerJsonpath } from './catalog/jsonpointer-jsonpath';

export const screenshotCatalog: readonly ScreenshotEntry[] = [
  { file: 'cs-markdown.png', syntax: 'markdown', source: 'csharp-attribute', showcase: 'MarkdownShowcase.cs' },
  { file: 'cs-yaml.png', syntax: 'yaml', source: 'csharp-attribute', showcase: 'YamlShowcase.cs' },
  { file: 'yaml-schema.png', syntax: 'markdown', source: 'yaml-schema', showcase: 'QuizShowcase.yaml' },
  { file: 'cs-toml.png', syntax: 'toml', source: 'csharp-attribute', showcase: 'TomlShowcase.cs' },
  { file: 'cs-xml.png', syntax: 'xml', source: 'csharp-attribute', showcase: 'XmlShowcase.cs' },
  { file: 'cs-latex.png', syntax: 'latex', source: 'csharp-attribute', showcase: 'LatexShowcase.cs' },
  { file: 'cs-toon.png', syntax: 'toon', source: 'csharp-attribute', showcase: 'ToonShowcase.cs' },
  { file: 'cs-graphql.png', syntax: 'graphql', source: 'csharp-attribute', showcase: 'GraphQLShowcase.cs' },
  { file: 'cs-codeql.png', syntax: 'codeql', source: 'csharp-attribute', showcase: 'CodeQLShowcase.cs' },
  { file: 'cs-sql.png', syntax: 'sql', source: 'csharp-attribute', showcase: 'SqlShowcase.cs' },
  ...javaKotlin,
  ...pythonRuby,
  ...javascriptTypescript,
  ...goRust,
  ...elixir,
  ...targets,
  ...sparqlKqlPromql,
  ...markdownFences,
  ...documents,
  ...yamlLesson,
  ...jsonpointerJsonpath,
  ...csharp,
];
