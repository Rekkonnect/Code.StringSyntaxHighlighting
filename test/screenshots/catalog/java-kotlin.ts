import type { ScreenshotEntry } from '../catalog';

/**
 * Java and Kotlin: one entry per denotation mechanism — a `language=` directive
 * comment, an `@Language` annotation, and a gated SQL call site.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'java-directive.png',
    syntax: 'sql',
    source: 'java-comment-directive',
    showcase: 'embedded/JavaDirectiveShowcase.java',
  },
  {
    file: 'java-annotation.png',
    syntax: 'sql',
    source: 'java-annotation',
    showcase: 'embedded/JavaAnnotationShowcase.java',
  },
  {
    file: 'java-call-site.png',
    syntax: 'sql',
    source: 'java-call-site',
    showcase: 'embedded/JavaCallSiteShowcase.java',
  },
  {
    file: 'kotlin-directive.png',
    syntax: 'sql',
    source: 'kotlin-comment-directive',
    showcase: 'embedded/KotlinDirectiveShowcase.kt',
  },
  {
    file: 'kotlin-annotation.png',
    syntax: 'sql',
    source: 'kotlin-annotation',
    showcase: 'embedded/KotlinAnnotationShowcase.kt',
  },
  {
    file: 'kotlin-call-site.png',
    syntax: 'sql',
    source: 'kotlin-call-site',
    showcase: 'embedded/KotlinCallSiteShowcase.kt',
  },
];
