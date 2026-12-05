import * as vscode from 'vscode';
import { BackgroundId, ColorId, StyleSpec, StyledRange } from './style';

// Terminal ANSI colors are defined by every theme and keep the embedded syntax
// legible even in themes that leave many symbolIcon colors at the default
// foreground (which previously made keys and identifiers look white).
const colors: Record<ColorId, vscode.ThemeColor> = {
  fg: new vscode.ThemeColor('editor.foreground'),
  muted: new vscode.ThemeColor('descriptionForeground'),
  keyword: new vscode.ThemeColor('terminal.ansiBlue'),
  code: new vscode.ThemeColor('textPreformat.foreground'),
  link: new vscode.ThemeColor('textLink.foreground'),
  string: new vscode.ThemeColor('terminal.ansiGreen'),
  number: new vscode.ThemeColor('terminal.ansiYellow'),
  comment: new vscode.ThemeColor('descriptionForeground'),
  key: new vscode.ThemeColor('terminal.ansiCyan'),
  tag: new vscode.ThemeColor('terminal.ansiBrightBlue'),
  attribute: new vscode.ThemeColor('terminal.ansiBrightYellow'),
  command: new vscode.ThemeColor('terminal.ansiBrightYellow'),
  boolean: new vscode.ThemeColor('terminal.ansiBrightBlue'),
  null: new vscode.ThemeColor('descriptionForeground'),
  type: new vscode.ThemeColor('terminal.ansiBrightCyan'),
  variable: new vscode.ThemeColor('terminal.ansiBrightMagenta'),
};

const backgrounds: Record<BackgroundId, vscode.ThemeColor> = {
  code: new vscode.ThemeColor('textCodeBlock.background'),
  highlight: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
};

/**
 * Decoration types are keyed by the resolved style. The ranges handed to a
 * type never overlap, so VS Code's decoration precedence never has to be
 * guessed at.
 */
export class DecorationRenderer {
  private readonly types = new Map<string, { style: StyleSpec; type: vscode.TextEditorDecorationType }>();

  apply(editor: vscode.TextEditor, ranges: readonly StyledRange[]): void {
    const byStyle = new Map<string, { style: StyleSpec; ranges: vscode.Range[] }>();

    for (const range of ranges) {
      const key = styleKey(range.style);
      let bucket = byStyle.get(key);
      if (!bucket) {
        bucket = { style: range.style, ranges: [] };
        byStyle.set(key, bucket);
      }
      bucket.ranges.push(
        new vscode.Range(editor.document.positionAt(range.start), editor.document.positionAt(range.end)),
      );
    }

    for (const [key, entry] of this.types) {
      if (!byStyle.has(key)) {
        editor.setDecorations(entry.type, []);
      }
    }

    for (const [key, bucket] of byStyle) {
      const type = this.getType(key, bucket.style);
      editor.setDecorations(type, bucket.ranges);
    }
  }

  clear(editor: vscode.TextEditor): void {
    for (const entry of this.types.values()) {
      editor.setDecorations(entry.type, []);
    }
  }

  dispose(): void {
    for (const entry of this.types.values()) {
      entry.type.dispose();
    }
    this.types.clear();
  }

  private getType(key: string, style: StyleSpec): vscode.TextEditorDecorationType {
    const existing = this.types.get(key);
    if (existing) {
      return existing.type;
    }

    const options: vscode.DecorationRenderOptions = {
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    };

    if (style.color) {
      options.color = colors[style.color];
    }
    if (style.background) {
      options.backgroundColor = backgrounds[style.background];
    }
    if (style.bold !== undefined) {
      options.fontWeight = style.bold ? 'bold' : 'normal';
    }
    if (style.italic) {
      options.fontStyle = 'italic';
    }

    const decorations: string[] = [];
    if (style.underline) {
      decorations.push('underline');
    }
    if (style.strike) {
      decorations.push('line-through');
    }
    if (decorations.length > 0) {
      options.textDecoration = decorations.join(' ');
    }

    const type = vscode.window.createTextEditorDecorationType(options);
    this.types.set(key, { style, type });
    return type;
  }
}

function styleKey(style: StyleSpec): string {
  return [
    style.color ?? '',
    style.background ?? '',
    style.bold === undefined ? '' : String(style.bold),
    style.italic ? 'i' : '',
    style.underline ? 'u' : '',
    style.strike ? 's' : '',
  ].join('|');
}
