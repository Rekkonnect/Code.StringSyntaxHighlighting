import { LiteralAnalysis, TextAnalysis } from './analyze';
import { ContentLine } from './content';
import { HostAdapter, HostLiteral } from './hosts/types';
import { highlightValue, toSourceSpans } from './highlight';
import { normalizeLanguageName } from './languageAliases';
import { findColorizer, SyntaxColorizer } from './syntaxes';
import { isSyntaxEnabled, normalizeEnabledSyntaxes } from './enabled';
import { findTarget, ResolvedTarget, resolveTarget, TreeSitterTarget } from './targets';
import { mergeSpans, StyledRange } from './style';
import { buildValue, EmbeddedValue, mapValueRange } from './value';
import { TreeSitterRuntime } from './treesitter';

/** The denotation forms, in priority order. */
export type DenotationReason =
  | 'comment-directive'
  | 'annotation'
  | 'tagged-template'
  | 'heredoc'
  | 'call-site';

export interface Denotation {
  readonly reason: DenotationReason;
  /** The id the source names. Not yet resolved against the target registry. */
  readonly target: string;
  /** Human-readable evidence: the comment, annotation, tag, identifier or callee. */
  readonly evidence: string;
  /** Source offset of the denotation token, when it has one. */
  readonly offset?: number;
}

export interface DenotationOptions {
  /** Master switch for call-site rules; mirrors the `inferFromCallSites` setting. */
  readonly inferFromCallSites?: boolean;
  /**
   * Resolves a call-site rule's target, for its content gate. Defaults to the
   * shipped target registry.
   */
  readonly resolveTarget?: (name: string) => ResolvedTarget | undefined;
}

export interface ResolveDenotationInput {
  readonly text: string;
  readonly literal: HostLiteral;
  readonly host: HostAdapter;
  readonly options?: DenotationOptions;
}

/**
 * Resolves how a host literal is denoted, in the contracts' priority order:
 * directive comment, `@Language` annotation, tagged template, heredoc
 * identifier, then a call-site rule gated by the target's content gate.
 *
 * The returned `target` is the raw id from the source, so a denotation naming
 * an unsupported target can still be reported as unsupported.
 */
/**
 * True when a name is a shipped colorizer or tree-sitter target, by id or alias,
 * compared case-insensitively. An injected resolver is used when given, so tests
 * can supply their own registry.
 */
function namesKnownLanguage(
  name: string,
  resolve: ((name: string) => ResolvedTarget | undefined) | undefined,
): boolean {
  const normalized = normalizeLanguageName(name);
  if (!normalized) {
    return false;
  }
  if (findColorizer(normalized)) {
    return true;
  }
  return (resolve ?? resolveTarget)(normalized)?.target !== undefined;
}

/** True when a tag the host lists matches, by id or alias, in any case. */
function templateTagMatches(tags: readonly string[], tag: string): boolean {
  const normalized = normalizeLanguageName(tag);
  if (!normalized) {
    return false;
  }
  return tags.some((candidate) => normalizeLanguageName(candidate) === normalized);
}

export function resolveDenotation(input: ResolveDenotationInput): Denotation | undefined {
  const { text, literal, host } = input;

  const directive = directiveComment(text, literal.start, host.commentStyles);
  if (directive) {
    return directive;
  }

  const annotation = findAnnotation(text, literal.start, host.annotations);
  if (annotation) {
    return annotation;
  }

  if (literal.tag && templateTagMatches(host.templateTags, literal.tag)) {
    return {
      reason: 'tagged-template',
      target: literal.tag,
      evidence: literal.tag,
      offset: literal.start,
    };
  }

  // A heredoc identifier denotes its language when it names one, by id or
  // alias, in any case. Any other identifier leaves the binding to the call
  // site, so `<<-NOT` in find_by_sql still resolves to sql.
  if (literal.heredoc && namesKnownLanguage(literal.heredoc, input.options?.resolveTarget)) {
    return {
      reason: 'heredoc',
      target: literal.heredoc,
      evidence: literal.heredoc,
      offset: literal.start,
    };
  }

  const infer = input.options?.inferFromCallSites ?? true;
  if (infer && literal.callee !== undefined) {
    const argument = literal.argument ?? 0;
    const rule = host.callSites.find(
      (candidate) => candidate.callee === literal.callee && candidate.argument === argument,
    );
    if (rule) {
      const lookup = input.options?.resolveTarget ?? resolveTarget;
      const resolved = lookup(rule.target);
      if (resolved && (!resolved.contentGate || resolved.contentGate(literal.content, literal.holes.length > 0))) {
        return {
          reason: 'call-site',
          target: rule.target,
          evidence: `${literal.callee}(${argument})`,
          offset: literal.start,
        };
      }
    }
  }

  // An identifier that names no language and binds to no call site is still
  // reported, as unsupported, so the inspect command can say why it is plain.
  if (literal.heredoc) {
    return {
      reason: 'heredoc',
      target: literal.heredoc,
      evidence: literal.heredoc,
      offset: literal.start,
    };
  }

  return undefined;
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === undefined || ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

interface DirectiveComment extends Denotation {
  readonly reason: 'comment-directive';
}

/**
 * A `language=<id>` / `lang=<id>` comment immediately before the literal, with
 * only whitespace between. The host's own comment syntax decides which comment
 * forms are read; `prefix=` and `suffix=` parameters are ignored.
 */
export function directiveComment(
  text: string,
  literalStart: number,
  styles: readonly string[],
): DirectiveComment | undefined {
  const sameLine = sameLineDirective(text, literalStart, styles);
  if (sameLine) {
    return sameLine;
  }
  return previousLineDirective(text, literalStart, styles);
}

function sameLineDirective(
  text: string,
  literalStart: number,
  styles: readonly string[],
): DirectiveComment | undefined {
  if (!styles.includes('slash-star')) {
    return undefined;
  }
  let i = literalStart - 1;
  while (i >= 0 && isWhitespace(text[i])) {
    i--;
  }
  if (i < 1 || text[i] !== '/' || text[i - 1] !== '*') {
    return undefined;
  }
  const close = i - 1;
  const open = text.lastIndexOf('/*', close - 1);
  if (open < 0) {
    return undefined;
  }
  const id = parseDirective(text.slice(open + 2, close));
  if (!id) {
    return undefined;
  }
  return {
    reason: 'comment-directive',
    target: id,
    evidence: text.slice(open, close + 1),
    offset: open,
  };
}

function previousLineDirective(
  text: string,
  literalStart: number,
  styles: readonly string[],
): DirectiveComment | undefined {
  const previous = previousNonBlankLine(text, literalStart);
  if (!previous) {
    return undefined;
  }
  const line = text.slice(previous.start, previous.end);
  const trimmed = line.trimStart();
  const offset = previous.start + line.indexOf(trimmed);

  if (styles.includes('slash-star') && trimmed.startsWith('/*') && trimmed.endsWith('*/')) {
    const id = parseDirective(trimmed.slice(2, -2));
    if (id) {
      return { reason: 'comment-directive', target: id, evidence: trimmed, offset };
    }
  }

  if (styles.includes('slash-slash') && trimmed.startsWith('//')) {
    const id = parseDirective(trimmed.slice(2));
    if (id) {
      return { reason: 'comment-directive', target: id, evidence: trimmed, offset };
    }
  }

  if (styles.includes('hash') && trimmed.startsWith('#')) {
    const id = parseDirective(trimmed.slice(1));
    if (id) {
      return { reason: 'comment-directive', target: id, evidence: trimmed, offset };
    }
  }

  return undefined;
}

/** The line above `literalStart`, skipping blank lines. */
function previousNonBlankLine(
  text: string,
  literalStart: number,
): { start: number; end: number } | undefined {
  let cursor = text.lastIndexOf('\n', literalStart - 1) + 1;
  while (cursor > 0) {
    const lineEnd = cursor - 1;
    const lineStart = text.lastIndexOf('\n', lineEnd - 1) + 1;
    if (text.slice(lineStart, lineEnd).trim().length > 0) {
      return { start: lineStart, end: lineEnd };
    }
    cursor = lineStart;
  }
  return undefined;
}

/** Reads a directive from a comment body, ignoring `prefix=` and `suffix=`. */
export function parseDirective(body: string): string | undefined {
  const match = /^\s*(?:language|lang)\s*=\s*([^\s,;*/]+)/i.exec(body);
  return match?.[1];
}

/** How far before a literal an annotation may sit. */
const ANNOTATION_WINDOW = 2000;

/** Characters after which a line break continues the same expression. */
const LINE_CONTINUATIONS = new Set([
  '=', '+', '-', '*', '/', '%', ',', '(', '[', '{', '.', '?', ':', '&', '|', '<', '>', '!', '~', '^', '@', '\\',
]);

/** One `@Name("<id>")` found outside comments and string literals. */
interface AnnotationCandidate {
  readonly target: string;
  readonly start: number;
  readonly end: number;
  readonly evidence: string;
  /** Bracket depth the annotation sits at, relative to the scan start. */
  readonly depth: number;
}

/** A declaration boundary and the bracket depth it sits at. */
interface DeclarationBoundary {
  readonly position: number;
  readonly depth: number;
}

interface DeclarationScan {
  readonly candidates: readonly AnnotationCandidate[];
  readonly boundaries: readonly DeclarationBoundary[];
}

/**
 * Finds an `@Name("<id>")` annotation that applies to the literal: the nearest
 * one before it that sits on the declaration holding the literal. JVM hosts
 * only.
 *
 * A declaration boundary stops the search. A boundary is a statement end
 * (`;`), an opening or closing brace at the annotation's nesting level, a comma
 * that starts another parameter or argument at that level, or a line break that
 * ends a complete line (Kotlin does not need semicolons). Comments and string
 * or character literals are skipped, so their punctuation is never a boundary.
 * When a boundary separates the nearest annotation from the literal, that
 * annotation does not apply: a false negative is preferred to a literal
 * inheriting the annotation of another declaration.
 */
export function findAnnotation(
  text: string,
  literalStart: number,
  annotations: readonly string[],
): Denotation | undefined {
  if (annotations.length === 0) {
    return undefined;
  }

  const windowStart = Math.max(0, literalStart - ANNOTATION_WINDOW);
  const lineStart = text.lastIndexOf('\n', windowStart);
  const scan = scanDeclaration(text, lineStart < 0 ? 0 : lineStart + 1, literalStart, annotations);

  for (let index = scan.candidates.length - 1; index >= 0; index--) {
    const candidate = scan.candidates[index];
    if (hasBoundaryBetween(scan.boundaries, candidate, literalStart)) {
      continue;
    }
    return {
      reason: 'annotation',
      target: candidate.target,
      evidence: candidate.evidence,
      offset: candidate.start,
    };
  }
  return undefined;
}

/** True when a boundary at the annotation's level sits between it and the literal. */
function hasBoundaryBetween(
  boundaries: readonly DeclarationBoundary[],
  candidate: AnnotationCandidate,
  literalStart: number,
): boolean {
  return boundaries.some(
    (boundary) =>
      boundary.depth === candidate.depth &&
      boundary.position > candidate.end &&
      boundary.position < literalStart,
  );
}

/**
 * Scans the text before a literal, collecting the annotations it holds and the
 * declaration boundaries between them. Depth is relative to the scan start;
 * only boundaries at an annotation's own depth separate it from the literal.
 */
function scanDeclaration(
  text: string,
  from: number,
  to: number,
  annotations: readonly string[],
): DeclarationScan {
  const candidates: AnnotationCandidate[] = [];
  const boundaries: DeclarationBoundary[] = [];
  const pattern = /@(\w+)\s*\(\s*"([^"]*)"\s*\)/y;

  let depth = 0;
  let i = from;
  /** True once the current line holds something other than an annotation. */
  let lineHasContent = false;
  let lastSignificant = '';

  while (i < to) {
    const ch = text[i];

    if (ch === '/' && text[i + 1] === '/') {
      const newline = text.indexOf('\n', i + 2);
      i = newline < 0 || newline > to ? to : newline;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 || close + 2 > to ? to : close + 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      i = skipStringLiteral(text, i, to);
      lineHasContent = true;
      lastSignificant = ch;
      continue;
    }

    if (ch === '@') {
      pattern.lastIndex = i;
      const match = pattern.exec(text);
      if (match && i + match[0].length <= to) {
        if (annotations.includes(match[1])) {
          candidates.push({
            target: match[2],
            start: i,
            end: i + match[0].length,
            evidence: match[0],
            depth,
          });
        }
        i += match[0].length;
        // An annotation alone on a line still belongs to the declaration on the
        // next line, so it does not count as line content.
        continue;
      }
    }

    if (ch === '\n') {
      if (lineHasContent && !LINE_CONTINUATIONS.has(lastSignificant)) {
        boundaries.push({ position: i, depth });
      }
      lineHasContent = false;
      lastSignificant = '';
      i++;
      continue;
    }

    if (ch === '{') {
      boundaries.push({ position: i, depth });
      depth++;
      lineHasContent = true;
      lastSignificant = ch;
      i++;
      continue;
    }

    if (ch === '}') {
      if (depth > 0) {
        depth--;
      } else {
        boundaries.push({ position: i, depth: 0 });
      }
      lineHasContent = true;
      lastSignificant = ch;
      i++;
      continue;
    }

    if (ch === '(' || ch === '[') {
      depth++;
      lineHasContent = true;
      lastSignificant = ch;
      i++;
      continue;
    }

    if (ch === ')' || ch === ']') {
      if (depth > 0) {
        depth--;
      } else {
        boundaries.push({ position: i, depth: 0 });
      }
      lineHasContent = true;
      lastSignificant = ch;
      i++;
      continue;
    }

    if (ch === ';' || ch === ',') {
      boundaries.push({ position: i, depth });
      lineHasContent = true;
      lastSignificant = ch;
      i++;
      continue;
    }

    if (isWhitespace(ch)) {
      i++;
      continue;
    }

    lineHasContent = true;
    lastSignificant = ch;
    i++;
  }

  return { candidates, boundaries };
}

/** Skips a string, character or triple-quoted literal and returns the offset after it. */
function skipStringLiteral(text: string, start: number, limit: number): number {
  if (text.startsWith('"""', start)) {
    const close = text.indexOf('"""', start + 3);
    return close < 0 || close + 3 > limit ? limit : close + 3;
  }
  const quote = text[start];
  let i = start + 1;
  while (i < limit) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    if (ch === '\n') {
      return i;
    }
    i++;
  }
  return limit;
}

export interface AnalyzeHostOptions {
  readonly host: HostAdapter;
  /** Canonical syntax ids to colorize; empty means every supported syntax. */
  readonly enabledSyntaxes: readonly string[];
  /** Master switch for call-site rules. */
  readonly inferFromCallSites: boolean;
  /** Skip literals whose content is longer than this. */
  readonly maxLiteralLength: number;
  readonly runtime: TreeSitterRuntime;
  /**
   * Resolves a denotation target. Defaults to the shipped target registry;
   * injectable so the pipeline can be exercised without shipping a target.
   */
  readonly resolveTarget?: (name: string) => ResolvedTarget | undefined;
  /**
   * Reads the highlight query for a target. Defaults to
   * `grammars/queries/<highlights>` under the runtime root.
   */
  readonly readQuery?: (target: TreeSitterTarget, root: string) => string | undefined;
}

/**
 * The host-language pipeline: find the host's literals, resolve each one's
 * denotation, build its value, and highlight it.
 *
 * A denotation naming a `TreeSitterTarget` runs its highlight query; a
 * denotation naming a hand-written colorizer runs that colorizer on the
 * logical value. Both map their spans back to source ranges. A literal with no
 * denotation is not a candidate; a candidate whose target is unknown, whose
 * grammar failed to load, or whose query is missing is reported with
 * `unsupported-syntax` rather than skipped silently.
 */
export async function analyzeHostText(text: string, options: AnalyzeHostOptions): Promise<TextAnalysis> {
  const literals = options.host.findLiterals(text);
  const results: LiteralAnalysis[] = [];
  let candidateCount = 0;
  const lookup = options.resolveTarget ?? resolveTarget;
  const enabled = normalizeEnabledSyntaxes(options.enabledSyntaxes);
  const restrict = options.enabledSyntaxes.some((value) => value.trim().length > 0);

  for (const literal of literals) {
    const denotation = resolveDenotation({
      text,
      literal,
      host: options.host,
      options: { inferFromCallSites: options.inferFromCallSites, resolveTarget: lookup },
    });
    if (!denotation) {
      continue;
    }
    candidateCount++;

    if (literal.contentEnd - literal.contentStart > options.maxLiteralLength) {
      results.push(skipped(literal, denotation, 'too-long', denotation.target));
      continue;
    }

    const resolved = lookup(denotation.target);
    if (!resolved) {
      results.push(skipped(literal, denotation, 'unsupported-syntax', denotation.target));
      continue;
    }

    const value = buildValue({
      content: literal.content,
      contentStart: literal.contentStart,
      dialect: literal.dialect,
      holes: literal.holes,
    });

    const canonical = resolved.target?.id ?? findColorizer(resolved.id)?.id ?? resolved.id;
    if (!isSyntaxEnabled(canonical, enabled, restrict)) {
      results.push(skipped(literal, denotation, 'disabled-syntax', resolved.id));
      continue;
    }

    if (resolved.target) {
      const grammar = await options.runtime.loadGrammar(resolved.target.grammarId);
      if (!grammar) {
        results.push(skipped(literal, denotation, 'unsupported-syntax', resolved.id));
        continue;
      }

      const query = options.readQuery
        ? options.readQuery(resolved.target, options.runtime.root)
        : readQueryFile(resolved.target, options.runtime.root);
      if (query === undefined) {
        results.push(skipped(literal, denotation, 'unsupported-syntax', resolved.id));
        continue;
      }

      const highlight = highlightValue({
        runtime: options.runtime,
        target: resolved.target,
        value,
        query,
        augment: resolved.target.augment,
      });
      results.push({
        literal: extentOf(literal),
        target: denotationTargetOf(denotation),
        syntax: resolved.id,
        colorizer: resolved.id,
        reason: denotation.reason,
        spans: toSourceSpans(value, highlight.spans),
        hintOffset: hintOffsetFor(literal, denotation, resolved.id),
      });
      continue;
    }

    // A hand-written colorizer: run it on the logical value, then map the spans
    // it reports in logical coordinates back to source ranges.
    const colorizer = findColorizer(resolved.id);
    if (!colorizer) {
      results.push(skipped(literal, denotation, 'unsupported-syntax', resolved.id));
      continue;
    }

    results.push({
      literal: extentOf(literal),
      target: denotationTargetOf(denotation),
      syntax: resolved.id,
      colorizer: resolved.id,
      reason: denotation.reason,
      spans: await colorizeValue(value, colorizer),
      hintOffset: hintOffsetFor(literal, denotation, resolved.id),
    });
  }

  return { literals: results, unresolved: [], candidateCount };
}

/**
 * Runs a hand-written colorizer over the logical value.
 *
 * The colorizers compute spans as `line.sourceStart + column`, so the lines are
 * given `sourceStart` offsets in *logical* coordinates and the result is mapped
 * back to source ranges afterwards. `mergeSpans` clips to the value length, so
 * a colorizer that miscounts cannot produce an out-of-range span.
 */
async function colorizeValue(
  value: EmbeddedValue,
  colorizer: SyntaxColorizer,
): Promise<StyledRange[]> {
  const lines = logicalLines(value);
  // Markdown's fenced blocks name tree-sitter grammars, which load
  // asynchronously; the colorizer's own `prepare` hands them back to the
  // synchronous `colorize`.
  const context = lines.length === 0 ? undefined : await colorizer.prepare?.(lines);
  const spans = mergeSpans(colorizer.colorize(lines, context), 0, value.text.length, logicalHoles(value));
  return toSourceRanges(value, spans);
}

/** One `ContentLine` per logical line, positioned in logical coordinates. */
function logicalLines(value: EmbeddedValue): ContentLine[] {
  const lines: ContentLine[] = [];
  let start = 0;
  while (start <= value.text.length) {
    const newline = value.text.indexOf('\n', start);
    const lineEnd = newline === -1 ? value.text.length : newline;
    let textEnd = lineEnd;
    if (textEnd > start && value.text[textEnd - 1] === '\r') {
      textEnd--;
    }
    lines.push({ text: value.text.slice(start, textEnd), sourceStart: start });
    if (newline === -1) {
      break;
    }
    start = newline + 1;
  }
  return lines;
}

/**
 * The interpolation holes in logical coordinates: the runs of characters whose
 * source offset is `-1`. Excluded from the styled ranges, so a hole never
 * receives a highlight of its own.
 */
function logicalHoles(value: EmbeddedValue): { start: number; end: number }[] {
  const holes: { start: number; end: number }[] = [];
  let index = 0;
  while (index < value.offsets.length) {
    if (value.offsets[index] < 0) {
      let end = index;
      while (end < value.offsets.length && value.offsets[end] < 0) {
        end++;
      }
      holes.push({ start: index, end });
      index = end;
    } else {
      index++;
    }
  }
  return holes;
}

/** Maps logical-coordinate ranges back to source ranges. */
function toSourceRanges(value: EmbeddedValue, ranges: readonly StyledRange[]): StyledRange[] {
  const result: StyledRange[] = [];
  for (const range of ranges) {
    const mapped = mapValueRange(value, range.start, range.end);
    if (mapped.end <= mapped.start) {
      continue;
    }
    result.push({ start: mapped.start, end: mapped.end, style: range.style });
  }
  return result;
}

function skipped(
  literal: HostLiteral,
  denotation: Denotation,
  reason: LiteralAnalysis['reason'],
  syntax: string,
): LiteralAnalysis {
  return {
    literal: extentOf(literal),
    target: denotationTargetOf(denotation),
    syntax,
    reason,
    spans: [],
  };
}

/**
 * The names a resolved language answers to: its canonical id plus the aliases of
 * the shipped target or hand-written colorizer that provides it. Resolved
 * through the registries (`src/syntaxes` and `src/targets`), so no second alias
 * list is kept here: `gql` maps to `graphql` and `tsql` to `sql` because the
 * colorizers declare them.
 */
function languageNames(id: string): ReadonlySet<string> {
  const names = new Set<string>([id.toLowerCase()]);
  const target = findTarget(id);
  for (const alias of target?.aliases ?? []) {
    names.add(alias.toLowerCase());
  }
  const colorizer = findColorizer(id);
  for (const alias of colorizer?.aliases ?? []) {
    names.add(alias.toLowerCase());
  }
  return names;
}

/**
 * True when the literal itself names the language it is denoted to: a heredoc
 * identifier, a tagged-template tag or a sigil name equal to the language's id
 * or one of its aliases, compared case-insensitively. Only those denotation
 * reasons carry the name in the literal; a directive comment, an annotation or
 * a call site never does, so the hint stays.
 */
function literalNamesLanguage(
  literal: HostLiteral,
  reason: DenotationReason,
  languageId: string,
): boolean {
  const own =
    reason === 'heredoc' ? literal.heredoc : reason === 'tagged-template' ? literal.tag : undefined;
  if (!own) {
    return false;
  }
  // The central alias table, and the id or declared aliases of the resolved
  // language, both hide the hint.
  return normalizeLanguageName(own) === languageId || languageNames(languageId).has(own.toLowerCase());
}

/**
 * The native inlay hint offset for one literal: just past the opening delimiter
 * token when the literal carries one (a heredoc, whose opener is on its own
 * line), otherwise the first content character. Undefined for a single-line
 * literal, and for a multi-line literal whose own name already says the language
 * the hint would be redundant and is hidden. The extension reads this value only.
 */
function hintOffsetFor(
  literal: HostLiteral,
  denotation: Denotation,
  languageId: string,
): number | undefined {
  if (!literal.multiLine) {
    return undefined;
  }
  if (literalNamesLanguage(literal, denotation.reason, languageId)) {
    return undefined;
  }
  return literal.openerEnd ?? literal.contentStart;
}

function extentOf(literal: HostLiteral) {
  return {
    start: literal.start,
    end: literal.end,
    contentStart: literal.contentStart,
    contentEnd: literal.contentEnd,
    holes: literal.holes,
  };
}

/** The `LiteralAnalysis.target` for a host denotation. */
export function denotationTargetOf(denotation: Denotation): LiteralAnalysis['target'] {
  return {
    kind: denotation.reason,
    name: denotation.evidence,
    syntax: denotation.target,
    nameStart: denotation.offset,
    nameEnd: denotation.offset === undefined ? undefined : denotation.offset + denotation.evidence.length,
  };
}

/**
 * Reads a target's highlight query from `grammars/queries/<highlights>` under
 * `root`. Exported so the C# pipeline can share it without a second copy of the
 * filesystem access. Returns undefined when the file is missing.
 */
export function readQueryFile(target: TreeSitterTarget, root: string): string | undefined {
  try {
    // Imported lazily so this module stays free of `node:fs` at the type level.
    const { readFileSync } = require('node:fs') as typeof import('node:fs');
    const { join } = require('node:path') as typeof import('node:path');
    return readFileSync(join(root, 'grammars', 'queries', target.highlights), 'utf8');
  } catch {
    return undefined;
  }
}

export type { EmbeddedValue };
export type { ResolvedTarget };
