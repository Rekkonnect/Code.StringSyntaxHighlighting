import type { ScreenshotEntry } from '../catalog';

/**
 * The tree-sitter targets used from a C# [StringSyntax] attribute: CSS, JSON,
 * XPath, XQuery and XAML.
 */
export const entries: ScreenshotEntry[] = [
  { file: 'cs-css.png', syntax: 'css', source: 'csharp-attribute', showcase: 'embedded/CssShowcase.cs' },
  { file: 'cs-json.png', syntax: 'json', source: 'csharp-attribute', showcase: 'embedded/JsonShowcase.cs' },
  { file: 'cs-xpath.png', syntax: 'xpath', source: 'csharp-attribute', showcase: 'embedded/XPathShowcase.cs' },
  { file: 'cs-xquery.png', syntax: 'xquery', source: 'csharp-attribute', showcase: 'embedded/XQueryShowcase.cs' },
  { file: 'cs-xaml.png', syntax: 'xaml', source: 'csharp-attribute', showcase: 'embedded/XamlShowcase.cs' },
];
