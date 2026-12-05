import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { styleAt } from '../../src/style';
import { LiteralAnalysis, TextAnalysis } from '../../src/analyze';
import { extensionId } from '../headless/extensionId';
import { markSuiteComplete } from '../headless/protocol';

interface ExtensionApi {
  analyzeDocument(document: vscode.TextDocument): Promise<TextAnalysis>;
  getLastAnalysis(uri: vscode.Uri): TextAnalysis | undefined;
  getAppliedRangeCount(uri: vscode.Uri): number | undefined;
  clearCaches(): void;
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function summary(analysis: TextAnalysis): string {
  return analysis.literals
    .map((literal) => `${literal.target.name}:${literal.reason}:${literal.spans.length}`)
    .join(', ');
}

function highlighted(analysis: TextAnalysis, name: string): boolean {
  return analysis.literals.some((literal) => literal.target.name === name && literal.reason === 'attribute');
}

function schemaLiteral(analysis: TextAnalysis, name: string): LiteralAnalysis | undefined {
  return analysis.literals.find((literal) => literal.target.name === name && literal.reason === 'schema');
}

/**
 * showcase/QuizShowcase.yaml names its schema in a modeline. The Red Hat YAML language
 * server resolves that schema, and its `instructions` value declares text/markdown, so the
 * colorizer must highlight it as markdown. This does not depend on the C# workspace.
 */
async function verifyYamlSchemaHighlighting(api: ExtensionApi): Promise<void> {
  const file = vscode.Uri.file(path.resolve(__dirname, '../../../showcase/QuizShowcase.yaml'));
  const document = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });

  let analysis = await api.analyzeDocument(document);
  let instructions = schemaLiteral(analysis, 'instructions');
  for (let attempt = 0; attempt < 30 && !instructions; attempt++) {
    await delay(2000);
    analysis = await api.analyzeDocument(document);
    instructions = schemaLiteral(analysis, 'instructions');
  }
  console.log(`[integration] yaml: ${summary(analysis)}`);
  assert.ok(instructions, `instructions was not highlighted through the YAML schema: ${summary(analysis)}`);
  assert.equal(instructions.reason, 'schema');
  assert.equal(instructions.colorizer, 'markdown', 'instructions was not colorized as markdown');

  const text = document.getText();
  const headingOffset = text.indexOf('# Roslyn Essentials');
  assert.notEqual(headingOffset, -1, 'The YAML markdown heading was not found');
  assert.equal(
    styleAt(instructions.spans, headingOffset + 2)?.color,
    'keyword',
    'The heading inside the schema-declared markdown was not styled',
  );

  const boldOffset = text.indexOf('The .NET Compiler Platform');
  assert.notEqual(boldOffset, -1, 'The YAML bold text was not found');
  assert.equal(
    styleAt(instructions.spans, boldOffset)?.bold,
    true,
    'The strong text inside the schema-declared markdown was not styled bold',
  );
  console.log('[integration] yaml schema highlighting verified');
}

/**
 * showcase/embedded/JsonSchemaShowcase.jsonc names the quiz schema and uses
 * comments. The JSONC language id must route through the JSON schema path, and
 * the schema-declared instructions value must be colored as markdown.
 */
async function verifyJsoncSchemaHighlighting(api: ExtensionApi): Promise<void> {
  const file = vscode.Uri.file(
    path.resolve(__dirname, '../../../showcase/embedded/JsonSchemaShowcase.jsonc'),
  );
  const document = await vscode.workspace.openTextDocument(file);
  assert.equal(document.languageId, 'jsonc', 'the fixture did not open as a JSONC document');
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });

  let analysis = await api.analyzeDocument(document);
  let instructions = schemaLiteral(analysis, 'instructions');
  for (let attempt = 0; attempt < 10 && !instructions; attempt++) {
    await delay(1000);
    analysis = await api.analyzeDocument(document);
    instructions = schemaLiteral(analysis, 'instructions');
  }
  console.log(`[integration] jsonc: ${summary(analysis)}`);
  assert.ok(instructions, `instructions was not highlighted through the JSONC schema: ${summary(analysis)}`);
  assert.equal(instructions.colorizer, 'markdown', 'instructions was not colorized as markdown');

  const headingOffset = document.getText().indexOf('# JSONC fixture');
  assert.notEqual(headingOffset, -1, 'The JSONC markdown heading was not found');
  assert.equal(
    styleAt(instructions.spans, headingOffset + 2)?.color,
    'keyword',
    'The heading inside the JSONC markdown was not styled',
  );
  console.log('[integration] jsonc schema highlighting verified');
}

async function waitForAttribute(
  api: ExtensionApi,
  document: vscode.TextDocument,
  name: string,
): Promise<TextAnalysis> {  let analysis = await api.analyzeDocument(document);
  for (let attempt = 0; attempt < 25 && !highlighted(analysis, name); attempt++) {
    await delay(2000);
    analysis = await api.analyzeDocument(document);
    console.log(`[integration] attempt ${attempt + 1}: ${summary(analysis)}`);
  }
  return analysis;
}

async function openShowcaseFile(workspace: vscode.WorkspaceFolder, relative: string): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(workspace.uri.fsPath, relative)));
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
  return document;
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<ExtensionApi>(extensionId);
  assert.ok(extension, 'StringSyntax Colorizer extension was not found');
  const api = await extension.activate();
  await verifyYamlSchemaHighlighting(api);
  await verifyJsoncSchemaHighlighting(api);

  const csharp = vscode.extensions.getExtension('ms-dotnettools.csharp');
  assert.ok(csharp, 'The C# extension is not installed in the test extensions directory');
  console.log('[integration] activating C# extension');
  await csharp.activate();

  const workspace = vscode.workspace.workspaceFolders?.[0];
  assert.ok(workspace, 'The showcase workspace was not opened');

  const markdownDocument = await openShowcaseFile(workspace, 'MarkdownShowcase.cs');
  await delay(5000);
  const markdownAnalysis = await waitForAttribute(api, markdownDocument, 'Instructions');
  console.log(`[integration] markdown: ${summary(markdownAnalysis)}`);

  const instructions = markdownAnalysis.literals.filter((literal) => literal.target.name === 'Instructions');
  assert.ok(instructions.length > 0, 'Instructions literals were not found');
  assert.ok(
    instructions.every((literal) => literal.reason === 'attribute'),
    `Instructions was not resolved as markdown: ${instructions.map((literal) => literal.reason).join(', ')}`,
  );
  assert.ok(
    instructions.every((literal) => literal.colorizer === 'markdown'),
    `Instructions was not colorized as markdown: ${instructions.map((literal) => literal.colorizer).join(', ')}`,
  );

  const markdownText = markdownDocument.getText();
  const headingOffset = markdownText.indexOf('# Roslyn Essentials');
  assert.notEqual(headingOffset, -1, 'The expected markdown heading was not found');
  assert.equal(
    styleAt(instructions[0].spans, headingOffset + 2)?.color,
    'keyword',
    'The heading was not styled as a markdown heading',
  );

  const boldOffset = markdownText.indexOf('The .NET Compiler Platform');
  assert.notEqual(boldOffset, -1, 'The expected bold text was not found');
  assert.equal(
    styleAt(instructions[0].spans, boldOffset)?.bold,
    true,
    'The strong text was not styled bold',
  );

  const plainDocument = await openShowcaseFile(workspace, 'PlainShowcase.cs');
  const plainAnalysis = await api.analyzeDocument(plainDocument);
  const plainTexts = plainAnalysis.literals.filter((literal) => literal.target.name === 'Text');
  assert.ok(plainTexts.length > 0, 'Plain string literals were not found');
  assert.ok(
    plainTexts.every((literal) => literal.reason === 'no-syntax-attribute'),
    `Text was incorrectly treated as an embedded language: ${plainTexts.map((literal) => literal.reason).join(', ')}`,
  );

  const cssDocument = await openShowcaseFile(workspace, path.join('embedded', 'CssShowcase.cs'));
  const cssAnalysis = await waitForAttribute(api, cssDocument, 'Stylesheet');
  const stylesheets = cssAnalysis.literals.filter((literal) => literal.target.name === 'Stylesheet');
  assert.ok(stylesheets.length > 0, 'Stylesheet literals were not found');
  assert.ok(
    stylesheets.every((literal) => literal.reason === 'attribute' && literal.colorizer === 'css'),
    `Stylesheet was not colorized as CSS: ${stylesheets.map((literal) => `${literal.reason}:${literal.colorizer}`).join(', ')}`,
  );
  assert.ok(stylesheets[0].spans.length > 0, 'The CSS literal produced no styled ranges');

  // Make the markdown document the visible editor again: refresh re-analyzes
  // visible documents only, and the CSS check opened another tab.
  await vscode.window.showTextDocument(markdownDocument, { preview: false, preserveFocus: true });
  await delay(1000);

  // Exercise the event-driven path: refresh should analyze the visible document,
  // render its decorations and expose the applied range count.
  await vscode.commands.executeCommand('stringSyntaxColorizer.refresh');
  let lastAnalysis: TextAnalysis | undefined;
  let applied = 0;
  for (let attempt = 0; attempt < 15; attempt++) {
    lastAnalysis = api.getLastAnalysis(markdownDocument.uri);
    applied = api.getAppliedRangeCount(markdownDocument.uri) ?? 0;
    if (lastAnalysis && highlighted(lastAnalysis, 'Instructions') && applied > 0) {
      break;
    }
    await delay(1000);
  }

  assert.ok(lastAnalysis, 'The event-driven analysis did not run');
  assert.ok(highlighted(lastAnalysis, 'Instructions'), 'The event-driven analysis did not resolve Instructions');
  assert.ok(applied > 0, 'No decorations were applied');

  console.log(`[integration] applied ${applied} ranges; success`);
  markSuiteComplete('integration');
}
