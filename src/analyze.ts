import { AttributeHit } from './attributes';
import { buildContentLines, ContentLine, EmbeddedExtent } from './content';
import { findTarget, TargetRef } from './context';
import { lexCSharp, SourceRange, StringLiteralInfo } from './csharp';
import { readQueryFile } from './denotation';
import { isSyntaxEnabled, normalizeEnabledSyntaxes } from './enabled';
import { highlightValue, toSourceSpans } from './highlight';
import { mergeSpans, StyledRange } from './style';
import { ColorizerContext, findColorizer, SyntaxColorizer } from './syntaxes';
import { ResolvedTarget, resolveTarget } from './targets';
import type { TreeSitterRuntime } from './treesitter';
import { EmbeddedValue } from './value';

/**
 * Runs a colorizer's asynchronous preparation once for one literal. Markdown
 * needs this: its fenced code blocks name tree-sitter grammars, which load
 * asynchronously, while colorize itself is synchronous. A colorizer that has
 * no preparation gets nothing.
 */
async function prepareColorizer(
  colorizer: SyntaxColorizer,
  lines: readonly ContentLine[],
): Promise<ColorizerContext | undefined> {
  if (lines.length === 0) {
    return undefined;
  }
  return await colorizer.prepare?.(lines);
}

export interface Resolution {
  syntaxes: AttributeHit[];
  /** Human-readable definition location, for the inspect command. */
  definition?: string;
  /** Set when the language server could not answer (e.g. it is still loading). */
  error?: string;
}

export type TargetResolver = (target: TargetRef) => Promise<Resolution>;

export interface AnalyzeOptions {
  /** Canonical syntax ids to colorize; empty means every supported syntax. */
  enabledSyntaxes: readonly string[];
  honorLangComments: boolean;
  interpolatedStrings: boolean;
  maxLiteralLength: number;
  resolve: TargetResolver;
  /**
   * Tree-sitter runtime for a C# literal whose `[StringSyntax]` id names a
   * shipped target rather than a hand-written colorizer. Injected so the
   * pipeline stays free of filesystem access and remains unit-testable.
   */
  runtime?: TreeSitterRuntime;
}

export type AnalysisReason =
  | 'lang-comment'
  | 'attribute'
  | 'schema'
  | 'comment-directive'
  | 'annotation'
  | 'tagged-template'
  | 'heredoc'
  | 'call-site'
  | 'no-syntax-attribute'
  | 'no-definition'
  | 'too-long'
  | 'interpolated-disabled'
  | 'unsupported-syntax'
  | 'disabled-syntax';

/**
 * How a host-language literal is denoted. `src/denotation.ts` resolves these;
 * the C# pipeline keeps using `TargetRef`.
 */
export interface DenotationTarget {
  kind: 'comment-directive' | 'annotation' | 'tagged-template' | 'heredoc' | 'call-site';
  /** The id the source names. */
  syntax?: string;
  /** The comment, annotation, tag, heredoc identifier or callee. */
  name?: string;
  /** Offset of the denotation token, for go-to-definition. */
  nameStart?: number;
  nameEnd?: number;
  /** Enclosing symbol, for resolution caching. */
  containerHint?: string;
}

export interface LiteralAnalysis {
  literal: EmbeddedExtent;
  target: TargetRef | DenotationTarget;
  syntax?: string;
  colorizer?: string;
  definition?: string;
  reason: AnalysisReason;
  spans: StyledRange[];
  /** Offset of the native inlay hint, when this literal shows a syntax hint. */
  hintOffset?: number;
}

export interface TextAnalysis {
  literals: LiteralAnalysis[];
  /** Target names whose definition could not be resolved and may be retried. */
  unresolved: string[];
  candidateCount: number;
}

interface PendingLiteral {
  index: number;
  literal: StringLiteralInfo;
  target: TargetRef;
}

/**
 * The whole text-level pipeline: find annotated literals, resolve their target
 * symbols, pick a colorizer by StringSyntax id, and return renderable ranges.
 * Kept free of `vscode` so it can be unit tested.
 */
export async function analyzeText(text: string, options: AnalyzeOptions): Promise<TextAnalysis> {
  const { tokens, strings } = lexCSharp(text);
  const enabled = normalizeEnabledSyntaxes(options.enabledSyntaxes);
  const restrictSyntaxes = options.enabledSyntaxes.some((value) => value.trim().length > 0);
  const pending: PendingLiteral[] = [];
  const results: Array<LiteralAnalysis | undefined> = [];

  for (const literal of strings) {
    const target = findTarget(text, tokens, literal, { honorLangComments: options.honorLangComments });
    if (!target) {
      continue;
    }

    if (target.kind === 'langComment') {
      const syntax = target.syntax ?? '';
      const colorizer = findColorizer(syntax);
      if (!colorizer) {
        const resolved = resolveTarget(syntax);
        if (resolved?.target && !isSyntaxEnabled(resolved.target.id, enabled, restrictSyntaxes)) {
          results.push(makeSkipped(literal, target, 'disabled-syntax', syntax));
        } else if (resolved?.target) {
          results.push(
            await renderTarget(text, literal, target, 'lang-comment', syntax, undefined, resolved, options.runtime),
          );
        } else {
          results.push(makeSkipped(literal, target, 'unsupported-syntax', syntax));
        }
      } else if (!isColorizerEnabled(colorizer, enabled, restrictSyntaxes)) {
        results.push(makeSkipped(literal, target, 'disabled-syntax', syntax));
      } else {
        results.push(
          render(
            text,
            literal,
            target,
            'lang-comment',
            syntax,
            undefined,
            colorizer,
            await prepareColorizer(colorizer, buildContentLines(text, literal)),
          ),
        );
      }
      continue;
    }
    if (literal.interpolated && !options.interpolatedStrings) {
      results.push(makeSkipped(literal, target, 'interpolated-disabled'));
      continue;
    }

    if (literal.contentEnd - literal.contentStart > options.maxLiteralLength) {
      results.push(makeSkipped(literal, target, 'too-long'));
      continue;
    }

    pending.push({ index: results.length, literal, target });
    results.push(undefined);
  }

  const byKey = new Map<string, TargetRef>();
  for (const item of pending) {
    const key = targetKey(item.target);
    if (!byKey.has(key)) {
      byKey.set(key, item.target);
    }
  }

  const resolutions = new Map<string, Resolution>();
  await mapLimit([...byKey.entries()], 2, async ([key, target]) => {
    try {
      resolutions.set(key, await options.resolve(target));
    } catch (error) {
      resolutions.set(key, { syntaxes: [], error: error instanceof Error ? error.message : String(error) });
    }
  });

  const unresolved = new Set<string>();

  for (const item of pending) {
    const key = targetKey(item.target);
    const name = item.target.name ?? '';
    const resolution = resolutions.get(key);
    if (!resolution || resolution.error) {
      results[item.index] = makeSkipped(item.literal, item.target, 'no-definition');
      if (resolution?.error) {
        unresolved.add(name);
      }
      continue;
    }

    if (resolution.syntaxes.length === 0) {
      results[item.index] = {
        literal: item.literal,
        target: item.target,
        definition: resolution.definition,
        reason: 'no-syntax-attribute',
        spans: [],
      };
      continue;
    }

    const hit =
      resolution.syntaxes.find((candidate) => findColorizer(candidate.syntax) || resolveTarget(candidate.syntax)?.target) ??
      resolution.syntaxes[0];
    const colorizer = findColorizer(hit.syntax);
    if (!colorizer) {
      const resolved = resolveTarget(hit.syntax);
      if (resolved?.target && !isSyntaxEnabled(resolved.target.id, enabled, restrictSyntaxes)) {
        results[item.index] = makeSkipped(item.literal, item.target, 'disabled-syntax', hit.syntax);
        continue;
      }
      if (resolved?.target) {
        results[item.index] = await renderTarget(
          text,
          item.literal,
          item.target,
          'attribute',
          hit.syntax,
          resolution.definition,
          resolved,
          options.runtime,
        );
        continue;
      }
      results[item.index] = makeSkipped(
        item.literal,
        item.target,
        'unsupported-syntax',
        hit.syntax,
        resolution.definition,
      );
      continue;
    }
    if (!isColorizerEnabled(colorizer, enabled, restrictSyntaxes)) {
      results[item.index] = makeSkipped(
        item.literal,
        item.target,
        'disabled-syntax',
        hit.syntax,
        resolution.definition,
      );
      continue;
    }

    results[item.index] = render(
      text,
      item.literal,
      item.target,
      'attribute',
      hit.syntax,
      resolution.definition,
      colorizer,
      await prepareColorizer(colorizer, buildContentLines(text, item.literal)),
    );
  }
  return {
    literals: results.filter((item): item is LiteralAnalysis => item !== undefined),
    unresolved: [...unresolved],
    candidateCount: pending.length,
  };
}

function render(
  text: string,
  literal: StringLiteralInfo,
  target: TargetRef,
  reason: AnalysisReason,
  syntax: string,
  definition: string | undefined,
  colorizer: SyntaxColorizer,
  context?: ColorizerContext,
): LiteralAnalysis {
  const lines = buildContentLines(text, literal);
  return {
    literal,
    target,
    syntax,
    colorizer: colorizer.id,
    definition,
    reason,
    spans: styleEmbedded(colorizer, lines, literal, context),
    hintOffset: literal.kind === 'raw' ? literal.contentStart : undefined,
  };
}

/**
 * Highlights a C# literal whose `[StringSyntax]` id names a shipped tree-sitter
 * target. The grammar is loaded from the injected runtime and the query is read
 * from `grammars/queries/` under the runtime root, exactly as the host pipeline
 * does. A grammar that fails to load, or a missing query, is reported as
 * `unsupported-syntax` rather than a crash.
 */
async function renderTarget(
  text: string,
  literal: StringLiteralInfo,
  target: TargetRef,
  reason: AnalysisReason,
  syntax: string,
  definition: string | undefined,
  resolved: ResolvedTarget,
  runtime: TreeSitterRuntime | undefined,
): Promise<LiteralAnalysis> {
  const treeTarget = resolved.target;
  if (!runtime || !treeTarget) {
    return makeSkipped(literal, target, 'unsupported-syntax', syntax, definition);
  }

  const grammar = await runtime.loadGrammar(treeTarget.grammarId);
  if (!grammar) {
    return makeSkipped(literal, target, 'unsupported-syntax', syntax, definition);
  }

  const query = readQueryFile(treeTarget, runtime.root);
  if (query === undefined) {
    return makeSkipped(literal, target, 'unsupported-syntax', syntax, definition);
  }

  const value = buildCSharpValue(text, literal);
  const highlight = highlightValue({
    runtime,
    target: treeTarget,
    value,
    query,
    augment: treeTarget.augment,
  });
  return {
    literal,
    target,
    syntax: resolved.id,
    colorizer: resolved.id,
    definition,
    reason,
    spans: toSourceSpans(value, highlight.spans),
    hintOffset: literal.kind === 'raw' ? literal.contentStart : undefined,
  };
}

/**
 * Builds the logical value of a C# literal from the same lines the hand-written
 * colorizer path uses: raw strings are dedented to the closing delimiter's
 * indentation and interpolation holes are masked to spaces. Each character keeps
 * its source offset so a tree-sitter span maps back to the source range; a masked
 * hole character has no source (`-1`), like the host value model.
 */
function buildCSharpValue(text: string, literal: StringLiteralInfo): EmbeddedValue {
  const lines = buildContentLines(text, literal);
  const chars: string[] = [];
  const offsets: number[] = [];

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    for (let column = 0; column < line.text.length; column++) {
      const source = line.sourceStart + column;
      chars.push(line.text[column]);
      offsets.push(insideHole(literal.holes, source) ? -1 : source);
    }

    if (index < lines.length - 1) {
      // The logical text joins lines with `\n`; the source offset of that
      // newline sits just past the line's last character (`\r` before `\n`).
      const end = line.sourceStart + line.text.length;
      const newline = text[end] === '\r' ? end + 1 : end;
      chars.push('\n');
      offsets.push(insideHole(literal.holes, newline) ? -1 : newline);
    }
  }

  return {
    text: chars.join(''),
    offsets,
    holes: literal.holes.map((hole) => ({ start: hole.start, end: hole.end })),
  };
}

function insideHole(holes: readonly SourceRange[], offset: number): boolean {
  return holes.some((hole) => offset >= hole.start && offset < hole.end);
}

/**
 * Styles one embedded literal: the colorizer's spans clipped to the content,
 * plus muted delimiters. C# literals and YAML scalars both go through here.
 */
export function styleEmbedded(
  colorizer: SyntaxColorizer,
  lines: readonly ContentLine[],
  literal: EmbeddedExtent,
  context?: ColorizerContext,
): StyledRange[] {
  if (lines.length === 0) {
    return [];
  }

  const spans = mergeSpans(colorizer.colorize(lines, context), literal.contentStart, literal.contentEnd, literal.holes);

  const opening = { start: literal.start, end: literal.contentStart, style: { color: 'muted' as const } };
  const closing = { start: literal.contentEnd, end: literal.end, style: { color: 'muted' as const } };
  if (opening.end > opening.start) {
    spans.unshift(opening);
  }
  if (closing.end > closing.start) {
    spans.push(closing);
  }
  return spans;
}

function makeSkipped(
  literal: StringLiteralInfo,
  target: TargetRef,
  reason: AnalysisReason,
  syntax?: string,
  definition?: string,
): LiteralAnalysis {
  return { literal, target, syntax, definition, reason, spans: [] };
}

export { normalizeEnabledSyntaxes } from './enabled';

export function isColorizerEnabled(
  colorizer: SyntaxColorizer,
  enabled: ReadonlySet<string>,
  restrict: boolean,
): boolean {
  return !restrict || enabled.has(colorizer.id);
}

function targetKey(target: TargetRef): string {
  return `${target.kind}\u0000${target.name ?? ''}\u0000${target.containerHint ?? ''}`;
}

async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = next++;
      if (index >= items.length) {
        return;
      }
      results[index] = await work(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

