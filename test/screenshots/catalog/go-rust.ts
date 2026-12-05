import type { ScreenshotEntry } from '../catalog';

/** Go and Rust: a query call site inside a real source file denotes SQL. */
export const entries: ScreenshotEntry[] = [
  {
    file: 'go-embedded.png',
    syntax: 'sql',
    source: 'go-call-site',
    showcase: 'embedded/GoShowcase.go',
  },
  {
    file: 'rust-embedded.png',
    syntax: 'sql',
    source: 'rust-call-site',
    showcase: 'embedded/RustShowcase.rs',
  },
];
