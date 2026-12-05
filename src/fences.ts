import { normalizeLanguageName } from './languageAliases';
import { ContentLine } from './content';
import { StyleSpec, SyntaxSpan } from './style';
import { shippedTargets } from './targets/registry';
import { TreeSitterTarget } from './targets/types';
import { TreeSitterRuntime } from './treesitter';
import { capturePriority } from './highlight';
import { buildValue, EmbeddedValue, mapValueRange } from './value';
import { Capture } from './treesitter/types';

/**
 * Fenced code blocks in markdown: the fence's info string picks the grammar.
 *
 * Grammar and parser only. Nothing here resolves a semantic model, a language
 * server or a schema; it reads a fence's info string, loads the grammar that
 * names, and highlights the block with that grammar's highlight query.
 *
 * The info string names one of three kinds of grammar, as the shared contracts
 * list them:
 *
 * - a target in `src/targets/`, by id or alias (`css`, `json`, `xpath`,
 *   `xquery`, `xaml`, and the SPARQL, KQL and PromQL targets);
 * - a hand-written colorizer in `src/syntaxes/`, by its own id or alias
 *   (`yaml`, `sql`, `toml`, ...), because that is the spelling users expect in
 *   a fence. The accepted names are supplied by the markdown module, which owns
 *   the colorizers, so the fence list cannot drift from them;
 * - a grammar in `grammars/queries/` with a highlight query (`java`, `python`,
 *   `go`, ...).
 *
 * An unknown info string, a grammar that fails to load and a query that cannot
 * be compiled all leave the block plain. Nothing here throws.
 */

const fenceOpen = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const fenceClose = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/** One fence found in a document, in document order. */
export interface Fence {
  /** Zero-based line index of the opening fence. */
  readonly startLine: number;
  /** Zero-based line index of the closing fence, or the last line. */
  readonly endLine: number;
  /** The info string's first word, lower-cased; undefined for a plain fence. */
  readonly info?: string;
}

/** The grammar one fence can highlight with. */
export interface FenceGrammar {
  /** The grammar's manifest id. */
  readonly id: string;
  /** The tree-sitter target, when the info string names one. */
  readonly target?: TreeSitterTarget;
  /** The hand-written colorizer id, when the info string names one. */
  readonly colorizer?: string;
}

/** One prepared fence: its grammar and the query source, when there is one. */
export interface PreparedFence {
  readonly fence: Fence;
  readonly grammar?: FenceGrammar;
  readonly query?: string;
}

/**
 * The per-call context a colorizer receives: the prepared fence of each line.
 * A line with no entry belongs to no fence and is styled as plain markdown.
 */
export type FenceContext = ReadonlyMap<number, PreparedFence>;

/** Reads a fence's info string: its first word, lower-cased. */
export function fenceInfo(text: string): string | undefined {
  const open = fenceOpen.exec(text);
  if (!open) {
    return undefined;
  }
  const info = (open[2].trim().split(/\s+/)[0] ?? '').toLowerCase();
  return info.length > 0 ? info : undefined;
}

/**
 * Finds every fenced block in a document. A fence with no matching close ends
 * at the last line, so an unterminated block is still a block.
 */
export function scanFences(lines: readonly ContentLine[]): Fence[] {
  const result: Fence[] = [];
  let open: { char: string; length: number; line: number; info?: string } | undefined;

  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].text;

    if (open) {
      if (isFenceClose(text, open.char, open.length)) {
        result.push({ startLine: open.line, endLine: index, info: open.info });
        open = undefined;
      }
      continue;
    }

    const opening = fenceOpen.exec(text);
    if (!opening) {
      continue;
    }
    open = {
      char: opening[1][0],
      length: opening[1].length,
      line: index,
      info: fenceInfo(text),
    };
  }

  if (open) {
    result.push({ startLine: open.line, endLine: lines.length - 1, info: open.info });
  }

  return result;
}

/** True when the line closes the fence opened by `char` and `length`. */
export function isFenceClose(text: string, char: string, length: number): boolean {
  const close = fenceClose.exec(text);
  return !!close && close[1][0] === char && close[1].length >= length;
}

/** The fence that owns the line `index`, if any. */
export function fenceAt(fences: readonly Fence[], index: number): Fence | undefined {
  return fences.find((fence) => index > fence.startLine && index <= fence.endLine);
}

/** The hand-written colorizers a fence can name, supplied by the markdown module. */
export type FenceColorizers = ReadonlyMap<
  string,
  (block: readonly ContentLine[]) => SyntaxSpan[]
>;

/**
 * Resolves an info string to a target, by id or alias. `src/targets/index.ts`
 * cannot be imported here: it imports `src/syntaxes`, which imports this module
 * through the markdown colorizer.
 */
function findFenceTarget(id: string): TreeSitterTarget | undefined {
  const normalized = normalizeLanguageName(id);
  if (!normalized) {
    return undefined;
  }
  return shippedTargets.find(
    (target) =>
      target.id.toLowerCase() === normalized ||
      target.aliases.some((alias) => alias.toLowerCase() === normalized),
  );
}

/**
 * Fence queries composed from more than one file. The TypeScript grammar covers
 * JavaScript syntax, so its fence query is the JavaScript query followed by the
 * TypeScript-specific query. The tsx grammar ships no query of its own and uses
 * the same composition, so `tsx` fences are no longer plain.
 */
const composedQueries: Readonly<Record<string, readonly string[]>> = {
  typescript: ['javascript.highlights.scm', 'typescript.highlights.scm'],
  tsx: ['javascript.highlights.scm', 'typescript.highlights.scm'],
};

export function resolveFenceGrammar(
  runtime: TreeSitterRuntime,
  info: string,
  colorizers?: FenceColorizers,
): FenceGrammar | undefined {
  const normalized = normalizeLanguageName(info);
  if (!normalized) {
    return undefined;
  }
  // The colorizer map is keyed by the colorizer's own id and aliases, all
  // lowercase, so the info string's lowercased spelling is the map key.
  const lower = info.trim().toLowerCase();
  if (!lower) {
    return undefined;
  }

  const target = findFenceTarget(normalized);
  if (target) {
    return { id: target.grammarId, target };
  }

  // A hand-written colorizer, by id or alias. The map is supplied by the
  // markdown module, which owns the colorizers, so this list cannot drift.
  if (colorizers?.has(lower)) {
    return { id: lower, colorizer: lower };
  }

  // A grammar whose fence query is composed from several files.
  if (composedQueries[normalized]) {
    return { id: normalized };
  }

  // A grammar with a shipped highlight query.
  if (readQueryFile(`${normalized}.highlights.scm`, runtime.root) !== undefined) {
    return { id: normalized };
  }

  return undefined;
}

/**
 * Prepares a document: scans its fences, loads every grammar the info strings
 * name, and returns the per-line context. This is the one place that may await;
 * the colorizer that consumes the context stays synchronous.
 */
export async function prepareFences(
  lines: readonly ContentLine[],
  runtime: TreeSitterRuntime,
  colorizers?: FenceColorizers,
): Promise<FenceContext> {
  const fences = scanFences(lines);
  const infos = new Set(fences.map((fence) => fence.info).filter((info): info is string => !!info));

  const grammarIds = new Set<string>();
  for (const info of infos) {
    const normalized = normalizeLanguageName(info);
    if (!normalized) {
      continue;
    }
    grammarIds.add(findFenceTarget(normalized)?.grammarId ?? normalized);
  }
  await Promise.all([...grammarIds].map((id) => runtime.loadGrammar(id)));

  const context: Map<number, PreparedFence> = new Map();
  for (const fence of fences) {
    if (!fence.info) {
      continue;
    }
    const grammar = resolveFenceGrammar(runtime, fence.info, colorizers);
    if (!grammar) {
      continue;
    }
    if (grammar.colorizer) {
      // A hand-written colorizer needs no grammar and no query.
      context.set(fence.startLine, { fence, grammar });
      continue;
    }
    const grammarId = grammar.target?.grammarId ?? grammar.id;
    const query = grammar.target
      ? readQueryFile(grammar.target.highlights, runtime.root)
      : readFenceQuery(grammar.id, runtime.root);
    if (query === undefined || !runtime.grammar(grammarId)) {
      continue;
    }
    context.set(fence.startLine, { fence, grammar, query });
  }

  return context;
}

/**
 * Reads a fence query. A composed grammar joins its files with newlines; every
 * other grammar reads its single file.
 */
function readFenceQuery(id: string, root: string): string | undefined {
  const composed = composedQueries[id];
  if (composed) {
    const parts = composed.map((file) => readQueryFile(file, root));
    if (parts.some((part) => part === undefined)) {
      return undefined;
    }
    return parts.join('\n');
  }
  return readQueryFile(`${id}.highlights.scm`, root);
}

/**
 * The value of one fence block, in document coordinates: the block's own text
 * and a per-character map back to the document.
 *
 * A block is not contiguous in the source when it is dedented: the `indent`
 * characters each content line loses are not part of the block's text, so
 * character `i` of line `k` maps to `lines[k].sourceStart + i` rather than to a
 * running offset. The newline that joins two lines is inserted, so it maps to
 * `-1`, the same convention `src/value.ts` uses for a character with no source
 * position; `mapValueRange` then anchors a range over it safely.
 */
export function fenceValue(lines: readonly ContentLine[], fence: Fence): EmbeddedValue {
  const block = lines.slice(fence.startLine + 1, fence.endLine);
  let text = '';
  let offsets: number[] = [];
  for (let k = 0; k < block.length; k++) {
    if (k > 0) {
      text += '\n';
      offsets.push(-1);
    }
    const line = buildValue({
      content: block[k].text,
      contentStart: block[k].sourceStart,
      dialect: 'none',
    });
    text += line.text;
    offsets = offsets.concat(line.offsets);
  }
  return { text, offsets, holes: [] };
}

/** The block's text, without the opening and closing fences. */
export function blockText(lines: readonly ContentLine[], fence: Fence): string {
  return lines.slice(fence.startLine + 1, fence.endLine).map((line) => line.text).join('\n');
}

/** Offset of the first character after the opening fence. */
export function blockStart(lines: readonly ContentLine[], fence: Fence): number {
  const opening = lines[fence.startLine];
  return opening.sourceStart + opening.text.length + 1;
}

/**
 * Highlights one prepared fence block in document coordinates. The returned
 * spans carry a priority above the plain block style, so the grammar's colours
 * win over the code background.
 */
export function highlightFence(
  lines: readonly ContentLine[],
  prepared: PreparedFence,
  runtime: TreeSitterRuntime,
  colorizers?: ReadonlyMap<string, (block: readonly ContentLine[]) => SyntaxSpan[]>,
): SyntaxSpan[] {
  const { fence, grammar, query } = prepared;
  if (!grammar) {
    return [];
  }

  if (grammar.colorizer) {
    const block = lines.slice(fence.startLine + 1, fence.endLine);
    const colorizer = colorizers?.get(grammar.colorizer);
    if (!colorizer) {
      return [];
    }
    // The block lines carry document offsets, so the colorizer's spans are
    // already in document coordinates; only the priority needs raising.
    return colorizer(block).map((span) => ({
      ...span,
      priority: Math.max(span.priority, 30),
    }));
  }

  const target = grammar.target;
  const grammarId = target?.grammarId ?? grammar.id;
  const grammarEntry = runtime.grammar(grammarId);
  if (!grammarEntry || query === undefined) {
    return [];
  }

  const value = fenceValue(lines, fence);
  const root = runtime.parse(grammarEntry, value.text);
  if (!root) {
    return [];
  }

  const compiled = runtime.compileQuery(grammarEntry, query);
  if (!compiled) {
    return [];
  }

  // The query's indices are block-local; map them through the value so a
  // dedented block still lands on the right source characters.
  const spans: SyntaxSpan[] = [];
  for (const capture of runtime.runQuery(compiled, root)) {
    const style = captureStyle(grammar, capture);
    if (!style) {
      continue;
    }
    if (capture.node.endIndex <= capture.node.startIndex) {
      continue;
    }
    const range = mapValueRange(value, capture.node.startIndex, capture.node.endIndex);
    if (range.end <= range.start) {
      continue;
    }
    spans.push({
      start: range.start,
      end: range.end,
      style,
      priority: capturePriority(capture.name),
    });
  }
  return spans;
}

/** The style for one capture, from the target's mapping or a generic rule. */
function captureStyle(grammar: FenceGrammar, capture: Capture): StyleSpec | undefined {
  const name = capture.name;
  const base = name.split('.')[0];
  // A numeric constant is a number, not a boolean. Some grammars (rust) map
  // integer_literal and float_literal to constant.builtin, so the node text
  // decides when the capture name is ambiguous.
  if (base === 'constant' && isNumericText(capture.node.text)) {
    return { color: 'number' };
  }
  const target = grammar.target;
  if (target) {
    return target.captures[name];
  }
  return genericCaptureStyle(name);
}

/**
 * True when a node's text is a numeric literal: decimal, hex `0x`, octal `0o`,
 * binary `0b` or a float, with an optional sign and underscores.
 */
function isNumericText(text: string): boolean {
  return /^[+-]?(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:[0-9][0-9_]*\.?[0-9_]*|\.[0-9_]+)(?:[eE][+-]?[0-9_]+)?)$/.test(
    text.trim(),
  );
}

/**
 * A generic capture-to-style rule for a host grammar: the capture names the
 * upstream query ships, and the categories are the ones every grammar uses.
 * A capture the rule does not know stays plain.
 */
export function genericCaptureStyle(name: string): StyleSpec | undefined {
  const base = name.split('.')[0];
  // A dotted name with a `key` segment is a key before the base-name rules:
  // `string.special.key` must be a key, not a string.
  if (name.split('.').includes('key')) {
    return { color: 'key' };
  }
  if (base === 'comment') {
    return { color: 'comment', italic: true };
  }
  if (base === 'string' || base === 'character') {
    return { color: 'string' };
  }
  if (base === 'escape') {
    return { color: 'string' };
  }
  if (base === 'number' || base === 'float' || base === 'int') {
    return { color: 'number' };
  }
  if (base === 'constant' || base === 'boolean' || base === 'null' || base === 'atom') {
    return { color: 'boolean' };
  }
  if (
    base === 'type' ||
    base === 'constructor' ||
    base === 'lifetime' ||
    base === 'module' ||
    base === 'predefined' ||
    base === 'namespace'
  ) {
    return { color: 'type' };
  }
  if (base === 'function' || base === 'method') {
    return { color: 'command' };
  }
  if (base === 'property' || base === 'field' || base === 'attribute') {
    return { color: 'key' };
  }
  // A label names a loop or lambda, so the generic rule treats it as a name.
  if (base === 'variable' || base === 'parameter' || base === 'instance' || base === 'label') {
    return { color: 'variable' };
  }
  if (
    base === 'keyword' ||
    base === 'operator' ||
    base === 'delimiter' ||
    base === 'include' ||
    base === 'conditional' ||
    base === 'repeat' ||
    base === 'exception'
  ) {
    return { color: 'keyword', bold: base === 'keyword' };
  }
  // The kotlin query suppresses an interpolation hole with `@none`; in a fence
  // the hole is code (a C# interpolated literal keeps its holes as C#), so the
  // fence paints it as code.
  if (base === 'none') {
    return { color: 'code' };
  }
  return undefined;
}

/** Reads `grammars/queries/<file>` from the runtime root. Never throws. */
export function readQueryFile(file: string, root: string): string | undefined {
  try {
    // Imported lazily so this module stays free of `node:fs` at the type level.
    const { readFileSync } = require('node:fs') as typeof import('node:fs');
    const { join } = require('node:path') as typeof import('node:path');
    return readFileSync(join(root, 'grammars', 'queries', file), 'utf8');
  } catch {
    return undefined;
  }
}

export type { Capture };
