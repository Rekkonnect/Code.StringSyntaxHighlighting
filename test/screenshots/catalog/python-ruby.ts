import type { ScreenshotEntry } from '../catalog';

/**
 * Python and Ruby: a hash directive comment, a gated SQL call site, and (Ruby)
 * a heredoc identifier.
 */
export const entries: ScreenshotEntry[] = [
  {
    file: 'python-directive.png',
    syntax: 'sql',
    source: 'python-directive',
    showcase: 'embedded/PythonShowcase.py',
  },
  {
    file: 'python-call-sites.png',
    syntax: 'sql',
    source: 'python-call-site',
    showcase: 'embedded/PythonCallSites.py',
  },
  {
    file: 'ruby-directive.png',
    syntax: 'sql',
    source: 'ruby-directive',
    showcase: 'embedded/RubyShowcase.rb',
  },
  {
    file: 'ruby-heredoc.png',
    syntax: 'sql',
    source: 'ruby-heredoc',
    showcase: 'embedded/RubyHeredoc.rb',
  },
  {
    file: 'ruby-call-sites.png',
    syntax: 'sql',
    source: 'ruby-call-site',
    showcase: 'embedded/RubyCallSites.rb',
  },
];
