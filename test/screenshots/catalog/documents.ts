import type { ScreenshotEntry } from '../catalog';

/**
 * JSON and TOML documents: a string value whose associated schema denotes
 * markdown is highlighted by the document pipeline.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'json-schema.png',
    syntax: 'markdown',
    source: 'json-schema',
    showcase: 'embedded/JsonSchemaShowcase.json',
  },
  {
    file: 'toml-schema.png',
    syntax: 'markdown',
    source: 'toml-schema',
    showcase: 'embedded/TomlSchemaShowcase.toml',
  },
];
