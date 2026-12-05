import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { genericCaptureStyle, resolveFenceGrammar } from '../src/fences';
import { shippedTargets } from '../src/targets/registry';
import { getRuntime } from '../src/treesitter';

/**
 * Capture coverage for every fence query.
 *
 * A capture name must be styled by the rule that applies to its query (the
 * generic rule for a host grammar, the target's captures map for a target) or
 * be listed in `plainCaptures` with a reason. This is what caught the rust
 * number, TypeScript and key gaps: without it, an unmapped capture is silent.
 */

/**
 * Extracts capture names with `@([A-Za-z_][A-Za-z0-9_.]*)`, ignoring `;`
 * comments and the string literals a query uses for its predicates (`"@media"`,
 * `"const"`, ...), which also begin with `@`.
 */
function captureNames(source: string): Set<string> {
  const stripped = source
    .split('\n')
    .map((line) => {
      const noComment = line.split(';')[0];
      return noComment
        .replace(/"(?:[^"\\]|\\.)*"/g, '""')
        .replace(/'(?:[^'\\]|\\.)*'/g, "''");
    })
    .join('\n');
  const names = new Set<string>();
  for (const match of stripped.matchAll(/@([A-Za-z_][A-Za-z0-9_.]*)/g)) {
    names.add(match[1]);
  }
  return names;
}

/** name -> the reason it is intentionally plain. */
const plainCaptures = new Map<string, string>();
function plain(names: readonly string[], reason: string): void {
  for (const name of names) {
    plainCaptures.set(name, reason);
  }
}

// Punctuation is intentionally plain in every query.
plain(
  [
    'punctuation',
    'punctuation.bracket',
    'punctuation.delimiter',
    'punctuation.special',
    'punctuation.bracket.arg_list',
    'punctuation.bracket.enclosed_expr',
    'punctuation.bracket.params',
    'punctuation.bracket.paren_expr',
    'punctuation.bracket.predicate',
    'punctuation.bracket.string',
    'punctuation.delimiter.QName',
    'punctuation.delimiter.map',
  ],
  'punctuation is intentionally plain',
);

// Container captures: their children carry the colour.
plain(['embedded'], 'container capture around an interpolation; its children are styled separately');

// Captures that only exist to anchor a predicate or suppress styling.
plain(
  ['_class', '_function', '__name__'],
  'capture that only exists to anchor a predicate or suppress styling',
);

// Error and occurrence captures.
plain(['error'], 'ERROR node capture; no style for syntax errors');
plain(['symbol.occurrence_indicator'], 'occurrence indicator punctuation');

// Target-specific captures the target intentionally leaves plain.
plain(['escape'], 'escape sequence; the enclosing string capture already covers it');
plain(
  ['constant', 'constant.builtin', 'string.special.symbol'],
  'DTD/entity capture the XAML target does not use',
);
plain(
  ['markup', 'markup.heading', 'markup.link', 'markup.raw'],
  'CharData/CData capture; also covers inter-element whitespace',
);
plain(['tag'], 'tag capture; only the xaml target maps it');

interface QueryUse {
  readonly label: string;
  readonly source: string;
  readonly styled: (name: string) => boolean;
}

test('every fence query capture is styled or explicitly plain', async () => {
  const runtime = await getRuntime();
  const qdir = join(runtime.root, 'grammars', 'queries');
  const files = readdirSync(qdir)
    .filter((file) => file.endsWith('.highlights.scm'))
    .sort();
  const targetByFile = new Map(shippedTargets.map((target) => [target.highlights, target]));
  const targetGrammarIds = new Set(shippedTargets.map((target) => target.grammarId));

  const uses: QueryUse[] = [];
  for (const file of files) {
    const source = readFileSync(join(qdir, file), 'utf8');
    const id = file.replace(/\.highlights\.scm$/, '');
    const rules: Array<(name: string) => boolean> = [];
    // A grammar is a host grammar when its info string resolves to a query
    // file rather than a target. xml is both: the xml fence uses the generic
    // rule, the xaml target uses its own map.
    const isHost = !targetGrammarIds.has(id) || resolveFenceGrammar(runtime, id)?.target === undefined;
    if (isHost) {
      rules.push((name) => genericCaptureStyle(name) !== undefined);
    }
    const target = targetByFile.get(file);
    if (target) {
      rules.push((name) => target.captures[name] !== undefined);
    }
    if (rules.length > 0) {
      uses.push({ label: file, source, styled: (name) => rules.some((rule) => rule(name)) });
    }
  }

  // The composed typescript/tsx query: the JavaScript query plus the
  // TypeScript query, used by both grammar ids.
  const javascript = readFileSync(join(qdir, 'javascript.highlights.scm'), 'utf8');
  const typescript = readFileSync(join(qdir, 'typescript.highlights.scm'), 'utf8');
  uses.push({
    label: 'typescript+tsx (composed)',
    source: javascript + '\n' + typescript,
    styled: (name) => genericCaptureStyle(name) !== undefined,
  });

  for (const use of uses) {
    const names = captureNames(use.source);
    const plainNames: string[] = [];
    for (const name of names) {
      if (use.styled(name)) {
        continue;
      }
      const reason = plainCaptures.get(name);
      assert.ok(
        reason,
        `${use.label}: capture ${name} is neither styled nor listed in plainCaptures`,
      );
      plainNames.push(name);
    }
    console.log(
      `${use.label}: total=${names.size} styled=${names.size - plainNames.length} plain=${plainNames.length}`,
    );
    for (const name of [...names].sort()) {
      if (plainNames.includes(name)) {
        console.log(`  plain ${name}: ${plainCaptures.get(name)}`);
      }
    }
  }
});
