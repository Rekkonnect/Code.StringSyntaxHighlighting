import type { ScreenshotEntry } from '../catalog';

/**
 * JSON Pointer and JSONPath: two hand-written colorizers, both denoted by a
 * C# [StringSyntax] attribute and both usable as a Markdown fence.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'cs-jsonpointer.png',
    syntax: 'jsonpointer',
    source: 'csharp-attribute',
    showcase: 'embedded/JsonPointerShowcase.cs',
  },
  {
    file: 'cs-jsonpath.png',
    syntax: 'jsonpath',
    source: 'csharp-attribute',
    showcase: 'embedded/JsonPathShowcase.cs',
  },
];
