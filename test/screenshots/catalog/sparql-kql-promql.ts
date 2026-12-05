import type { ScreenshotEntry } from '../catalog';

/** SPARQL, KQL and PromQL targets used from a C# [StringSyntax] attribute. */
export const entries: ScreenshotEntry[] = [
  { file: 'cs-sparql.png', syntax: 'sparql', source: 'csharp-attribute', showcase: 'embedded/SparqlShowcase.cs' },
  { file: 'cs-kql.png', syntax: 'kql', source: 'csharp-attribute', showcase: 'embedded/KqlShowcase.cs' },
  { file: 'cs-promql.png', syntax: 'promql', source: 'csharp-attribute', showcase: 'embedded/PromqlShowcase.cs' },
];
