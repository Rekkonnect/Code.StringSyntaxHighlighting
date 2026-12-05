import type { ScreenshotEntry } from '../catalog';

/**
 * Fenced code blocks inside a Markdown literal. The info string names the
 * grammar, and the fence content is colored in the language it names.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'cs-markdown-fences.png',
    syntax: 'markdown',
    source: 'markdown-fence',
    showcase: 'embedded/MarkdownFencesShowcase.cs',
  },
  {
    file: 'cs-markdown-fences-targets.png',
    syntax: 'markdown',
    source: 'markdown-fence',
    showcase: 'embedded/MarkdownFencesTargetsShowcase.cs',
  },
  {
    file: 'cs-markdown-fences-hosts.png',
    syntax: 'markdown',
    source: 'markdown-fence',
    showcase: 'embedded/MarkdownFencesHostsShowcase.cs',
  },
  {
    file: 'cs-markdown-fences-colorizers.png',
    syntax: 'markdown',
    source: 'markdown-fence',
    showcase: 'embedded/MarkdownFencesColorizersShowcase.cs',
  },
];
