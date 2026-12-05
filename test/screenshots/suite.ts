import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { extensionId } from '../headless/extensionId';
import { markSuiteComplete, requestCapture } from '../headless/protocol';
import { ScreenshotEntry, EmbeddingSource, screenshotCatalog } from './catalog';

interface ExtensionApi {
  getAppliedRangeCount(uri: vscode.Uri): number | undefined;
  getLastAnalysis(uri: vscode.Uri): {
    literals: Array<{ target: { name?: string }; reason: string; colorizer?: string; literal: { start: number } }>;
  } | undefined;
  clearCaches(): void;
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function closeCommand(command: string): Promise<void> {
  try {
    await vscode.commands.executeCommand(command);
  } catch {
    // Command availability differs between VS Code versions.
  }
}

/**
 * The analysis reason each embedding source is proven by. C# entries come from a
 * StringSyntax attribute; the YAML entry comes from the JSON schema the modeline
 * names. A host entry is proven only by a decoration the host pipeline applied:
 * its reason is the denotation mechanism and its colorizer is the entry's syntax.
 */
function expectedReason(source: EmbeddingSource): string | undefined {
  if (source === 'csharp-attribute') {
    return 'attribute';
  }
  if (source === 'markdown-fence') {
    // A fence lives inside a markdown literal, which is denoted by whatever
    // mechanism its showcase uses (an attribute, a directive, ...), so any reason proves it.
    return undefined;
  }
  if (source === 'yaml-schema' || source === 'json-schema' || source === 'toml-schema') {
    return 'schema';
  }
  if (source.endsWith('-directive')) {
    return 'comment-directive';
  }
  if (source.endsWith('-annotation')) {
    return 'annotation';
  }
  if (source.endsWith('-tagged-template')) {
    return 'tagged-template';
  }
  if (source.endsWith('-heredoc')) {
    return 'heredoc';
  }
  if (source.endsWith('-call-site')) {
    return 'call-site';
  }
  return source;
}

/**
 * True when a literal proves the catalog entry: the entry's embedding source found it and
 * its colorizer is the entry's syntax.
 */
function provesEntry(
  entry: ScreenshotEntry,
  literal: { reason: string; colorizer?: string; spans?: unknown[] },
): boolean {
  const reason = expectedReason(entry.source);
  if (reason === undefined) {
    // Fence entries: the markdown literal must be analyzed and have decorations.
    return literal.colorizer === entry.syntax && (literal.spans?.length ?? 0) > 0;
  }
  return literal.reason === reason && literal.colorizer === entry.syntax;
}

/**
 * C# Dev Kit opens its one-time migration note as a markdown preview, and the preview takes
 * over the active tab. Close those previews, so the showcase is the editor that is visible.
 */
async function closeNotePreviews(): Promise<void> {
  const notes = vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter((tab) => tab.input instanceof vscode.TabInputWebview && tab.label.startsWith('Preview '));
  if (notes.length > 0) {
    await vscode.window.tabGroups.close(notes);
  }
}

/** Makes the showcase the active editor again, without moving focus. */
async function ensureActive(document: vscode.TextDocument): Promise<void> {
  if (vscode.window.activeTextEditor?.document.uri.toString() === document.uri.toString()) {
    return;
  }
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
}

/** A literal whose line is above this one is shown from the top of the file. */
const REVEAL_FROM_START_LINES = 30;

/**
 * Reveals the line that holds the literal proving the entry, with one line of
 * context above it. The literal's opening line is the first line of the proof,
 * and the line above it is what shows the reader that the denotation is
 * applied: a `// language=` directive, a `[StringSyntax]` attribute, and so on.
 * For a literal longer than the viewport, the opening line is what matters.
 */
function revealLiteral(
  editor: vscode.TextEditor,
  document: vscode.TextDocument,
  offset: number,
): void {
  const line = document.positionAt(offset).line;
  // Near the top of the file, start at line 1: scrolling past the start would hide
  // the file's opening lines, which is where the reader looks first.
  const top = line < REVEAL_FROM_START_LINES ? 0 : line - 1;
  editor.revealRange(new vscode.Range(top, 0, top, 0), vscode.TextEditorRevealType.AtTop);
}

/** The editor's visible line count: the step between two pages. */
function visibleLineCount(editor: vscode.TextEditor): number {
  const range = editor.visibleRanges[0];
  assert.ok(range, 'The editor has no visible range; nothing can be paged.');
  // A range can stop short of the next line (a zero-height line, for example),
  // so the last visible line is inclusive.
  const lines = range.end.line - range.start.line + 1;
  assert.ok(lines > 0, `The editor shows no lines (visibleRanges: ${JSON.stringify(editor.visibleRanges)})`);
  return lines;
}

/** The showcase file's last line number. */
function lastLine(document: vscode.TextDocument): number {
  return document.lineCount - 1;
}

/**
 * Reveals the page's first line at the top of the viewport, without moving focus
 * and without keyboard input, then waits for the editor to repaint the new page.
 */
async function revealPage(editor: vscode.TextEditor, topLine: number): Promise<void> {
  editor.revealRange(
    new vscode.Range(topLine, 0, topLine, 0),
    vscode.TextEditorRevealType.AtTop,
  );
  await delay(250);
}

/**
 * The base name without extension: `cs-markdown.png` -> `cs-markdown`.
 */
function baseName(file: string): string {
  return path.parse(file).name;
}

/** Enough numbered pages to clear the tail after a run that once had more. */
const MAX_PAGE_SCAN = 50;

/**
 * The stale images of an entry, given the page count that is about to be written.
 * An entry that becomes multi-page loses its plain name; an entry that fits one
 * page loses its numbered pages; a shorter page list drops the tail pages.
 */
function stalePageImages(base: string, pageCount: number): string[] {
  const stale: string[] = [];
  if (pageCount > 1) {
    stale.push(`${base}.png`);
  }
  const firstStale = pageCount === 1 ? 1 : pageCount + 1;
  for (let page = firstStale; page <= MAX_PAGE_SCAN; page++) {
    stale.push(`${base}_${page}.png`);
  }
  return stale;
}

/** The capture request id for a page. Unique per run, as the protocol requires. */
function pageId(index: number, base: string, page: number): string {
  return `${String(index + 1).padStart(2, '0')}-${base}-p${page}`;
}

/** One page of a screenshot: the file name and the capture result. */
interface PageResult {
  file: string;
  result: Awaited<ReturnType<typeof requestCapture>>;
}

/**
 * The line each page starts at, from line 0 to the file's last line, stepping by
 * the editor's visible line count.
 */
function pageTopLines(lastLine: number, visibleLines: number): number[] {
  const tops: number[] = [];
  for (let top = 0; top <= lastLine; top += visibleLines) {
    tops.push(top);
  }
  // A short tail would leave a page of one or two lines. When there is more than
  // one page, the last one ends at the file's last line instead, so every page is
  // a full screen and the last page overlaps the one before it.
  if (tops.length > 1) {
    tops[tops.length - 1] = Math.max(0, lastLine - visibleLines + 1);
  }
  return tops;
}

/**
 * The file name of page `page` (1-based) of an entry with `pageCount` pages.
 * A file that fits on one page keeps its plain name; otherwise every page is
 * numbered from 1.
 */
function pageFileName(base: string, page: number, pageCount: number): string {
  return pageCount === 1 ? `${base}.png` : `${base}_${page}.png`;
}

/**
 * Captures the editor in pages of one visible screen each.
 *
 * Page 1 always starts at line 0, so the file's opening is the first image.
 * Each page reveals its top line at the top of the viewport and waits for the
 * repaint before the capture. `entry.file` keeps its plain name when the file
 * fits on one page, and becomes `<base>_1.png`, `<base>_2.png`, ... otherwise.
 * Returns the pages in order.
 */
async function capturePages(
  entry: ScreenshotEntry,
  index: number,
  document: vscode.TextDocument,
  editor: vscode.TextEditor,
  outputDirectory: string,
  folderName: string,
): Promise<PageResult[]> {
  const base = baseName(entry.file);
  const visibleLines = visibleLineCount(editor);
  const tops = pageTopLines(lastLine(document), visibleLines);
  assert.ok(tops.length > 0, `${entry.showcase} has no lines to capture.`);
  const pageCount = tops.length;
  const pages: PageResult[] = [];

  for (let page = 1; page <= pageCount; page++) {
    await revealPage(editor, tops[page - 1]);
    const file = pageFileName(base, page, pageCount);
    const result = await requestCapture(pageId(index, base, page), {
      title: folderName,
      out: path.join(outputDirectory, file),
      cropTop: 40,
    });
    assert.ok(
      result.ok,
      `Capture of ${file} failed: ${result.error || 'unknown error'}` +
        (result.failedImage ? ` (frame kept at ${result.failedImage})` : ''),
    );
    pages.push({ file, result });
  }

  for (const stale of stalePageImages(base, pageCount)) {
    const stalePath = path.join(outputDirectory, stale);
    if (existsSync(stalePath)) {
      rmSync(stalePath, { force: true });
    }
  }

  return pages;
}

async function waitForHighlighting(
  api: ExtensionApi,
  document: vscode.TextDocument,
  editor: vscode.TextEditor,
  entry: ScreenshotEntry,
): Promise<number> {
  const uri = document.uri;
  let refreshed = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    await closeNotePreviews();
    await ensureActive(document);
    const applied = api.getAppliedRangeCount(uri) ?? 0;
    const analysis = api.getLastAnalysis(uri);
    const proof = analysis?.literals.find((literal) => provesEntry(entry, literal));
    if (proof) {
      revealLiteral(editor, document, proof.literal.start);
    }
    if (applied > 0 && proof) {
      return applied;
    }
    if (!refreshed && attempt === 40) {
      refreshed = true;
      await vscode.commands.executeCommand('stringSyntaxColorizer.refresh');
    }
    await delay(500);
  }

  const analysis = api.getLastAnalysis(uri);
  const found = analysis?.literals.map((literal) => `${literal.target.name}:${literal.reason}:${literal.colorizer}`);
  throw new Error(
    `${entry.file}: no ${entry.source} literal for ${entry.syntax} was highlighted in ${entry.showcase}. ` +
      `Analysis: ${found?.join(', ') || 'none'}`,
  );
}
export async function run(): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.[0];
  assert.ok(workspace, 'The showcase workspace was not opened.');

  await closeCommand('workbench.action.closeSidebar');
  await closeCommand('workbench.action.closeAuxiliaryBar');
  await closeCommand('workbench.action.closePanel');

  const activityBar = vscode.workspace.getConfiguration('workbench').get<string>('activityBar.location');
  if (activityBar !== 'hidden') {
    await closeCommand('workbench.action.toggleActivityBarVisibility');
  }

  const extension = vscode.extensions.getExtension<ExtensionApi>(extensionId);
  assert.ok(extension, 'StringSyntax Colorizer development extension was not found.');
  const api = await extension.activate();

  const outputDirectory = path.resolve(__dirname, '../../../docs/screenshots');
  mkdirSync(outputDirectory, { recursive: true });
  const folderName = path.basename(workspace.uri.fsPath);

  for (const [index, entry] of screenshotCatalog.entries()) {
    const uri = vscode.Uri.file(path.join(workspace.uri.fsPath, entry.showcase));
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document, {
      preview: false,
      preserveFocus: true,
    });

    // Every entry is proven by a literal the pipeline found; reveal that
    // literal with one line of context above it.
    const applied = await waitForHighlighting(api, document, editor, entry);

    await delay(500);
    await closeCommand('notifications.clearAll');
    await closeNotePreviews();
    await ensureActive(document);
    await delay(250);

    const pages = await capturePages(entry, index, document, editor, outputDirectory, folderName);
    const listed = pages
      .map(({ file, result }) => `${file} ${result.width}x${result.height}`)
      .join(', ');
    console.log(
      `[screenshots] ${entry.showcase} -> docs/screenshots/ (${pages.length} page(s): ${listed}) ` +
        `(${applied} ranges, ${pages[0].result.distinct} colors, ` +
        `black ${pages[0].result.blackFraction.toFixed(4)})`,
    );
  }

  markSuiteComplete(`screenshots ${screenshotCatalog.length}`);
}
