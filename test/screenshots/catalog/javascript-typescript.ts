import type { ScreenshotEntry } from '../catalog';

/**
 * JavaScript and TypeScript: a tagged template, a comment directive, and a
 * gated SQL call site for each language.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'javascript-tagged-template.png',
    syntax: 'sql',
    source: 'javascript-tagged-template',
    showcase: 'embedded/JsTaggedShowcase.js',
  },
  {
    file: 'javascript-comment-directive.png',
    syntax: 'sql',
    source: 'javascript-comment-directive',
    showcase: 'embedded/JsCommentShowcase.js',
  },
  {
    file: 'javascript-call-site.png',
    syntax: 'sql',
    source: 'javascript-call-site',
    showcase: 'embedded/JsCallSiteShowcase.js',
  },
  {
    file: 'typescript-tagged-template.png',
    syntax: 'graphql',
    source: 'typescript-tagged-template',
    showcase: 'embedded/TsTaggedShowcase.ts',
  },
  {
    file: 'typescript-comment-directive.png',
    syntax: 'xml',
    source: 'typescript-comment-directive',
    showcase: 'embedded/TsCommentShowcase.ts',
  },
  {
    file: 'typescript-call-site.png',
    syntax: 'sql',
    source: 'typescript-call-site',
    showcase: 'embedded/TsCallSiteShowcase.tsx',
  },
];
