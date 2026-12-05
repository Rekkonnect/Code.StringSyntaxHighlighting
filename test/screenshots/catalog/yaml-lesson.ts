import type { ScreenshotEntry } from '../catalog';

/**
 * The YAML lesson fixture: a schema declares `contentMediaType: text/markdown`
 * on the answer `text` and `explanation` values, so the markdown spans are
 * visible in the capture.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'yaml-lesson-markdown.png',
    syntax: 'markdown',
    source: 'yaml-schema',
    showcase: 'embedded/LessonShowcase.yaml',
  },
];
