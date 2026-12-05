import type { ScreenshotEntry } from '../catalog';

/**
 * Elixir: a hash directive comment, a `~SQL` / `~sql` sigil, and a gated Ecto
 * or Repo call site.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'elixir-directive.png',
    syntax: 'sql',
    source: 'elixir-directive',
    showcase: 'embedded/ElixirDirectiveShowcase.ex',
  },
  {
    file: 'elixir-tagged-template.png',
    syntax: 'sql',
    source: 'elixir-tagged-template',
    showcase: 'embedded/ElixirSigilShowcase.ex',
  },
  {
    file: 'elixir-call-site.png',
    syntax: 'sql',
    source: 'elixir-call-site',
    showcase: 'embedded/ElixirCallSites.ex',
  },
];
