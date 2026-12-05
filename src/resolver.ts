import * as vscode from 'vscode';
import { Resolution } from './analyze';
import { AttributeHit, syntaxAttributesNearDefinition } from './attributes';
import { TargetRef } from './context';

interface CacheEntry {
  value: Resolution;
  expires: number;
  sources: string[];
}

/**
 * Resolves an assigned name to its declaration with the C# language server,
 * then reads the [StringSyntax] attributes on that declaration.
 */
export class DefinitionResolver {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly log: (message: string) => void) {}

  clear(): void {
    this.cache.clear();
  }

  invalidate(uri: vscode.Uri): void {
    const value = uri.toString();
    for (const [key, entry] of this.cache) {
      if (entry.sources.includes(value)) {
        this.cache.delete(key);
      }
    }
  }

  async resolve(document: vscode.TextDocument, target: TargetRef): Promise<Resolution> {
    const name = target.name;
    if (!name || target.nameStart === undefined) {
      return { syntaxes: [], error: 'no-name' };
    }

    const key = `${document.uri.toString()}|${target.kind}|${name}|${target.containerHint ?? ''}`;
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) {
      return cached.value;
    }

    const position = document.positionAt(target.nameStart);
    let definitions: unknown;
    try {
      definitions = await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider',
        document.uri,
        position,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(`definition failed for ${name}: ${message}`);
      return { syntaxes: [], error: message };
    }

    const locations = normalizeLocations(definitions);
    if (locations.length === 0) {
      const value: Resolution = { syntaxes: [], error: 'no-definition' };
      this.cache.set(key, { value, expires: now + 2000, sources: [] });
      this.log(`no definition for ${name} at ${position.line + 1}:${position.character + 1}`);
      return value;
    }

    const syntaxes: AttributeHit[] = [];
    const sources: string[] = [];
    let definition: string | undefined;

    for (const location of locations) {
      sources.push(location.uri.toString());
      if (!definition) {
        const relative = location.uri.scheme === 'file'
          ? vscode.workspace.asRelativePath(location.uri, false)
          : location.uri.toString();
        definition = `${relative}:${location.range.start.line + 1}`;
      }

      try {
        const targetDocument = await vscode.workspace.openTextDocument(location.uri);
        const offset = targetDocument.offsetAt(location.range.start);
        syntaxes.push(...syntaxAttributesNearDefinition(targetDocument.getText(), offset));
      } catch (error) {
        this.log(`could not read definition of ${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const value: Resolution = { syntaxes, definition };
    this.cache.set(key, {
      value,
      expires: now + (syntaxes.length > 0 ? 30000 : 10000),
      sources,
    });
    this.log(
      `resolved ${name}${target.containerHint ? ` (${target.containerHint})` : ''} -> ${definition} ` +
        `[${syntaxes.map((hit) => `${hit.syntax}`).join(', ') || 'no StringSyntax'}]`,
    );
    return value;
  }
}

interface SimpleLocation {
  uri: vscode.Uri;
  range: vscode.Range;
}

function normalizeLocations(value: unknown): SimpleLocation[] {
  if (!value) {
    return [];
  }
  const items = Array.isArray(value) ? value : [value];
  const result: SimpleLocation[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const candidate = item as {
      uri?: vscode.Uri;
      range?: vscode.Range;
      targetUri?: vscode.Uri;
      targetSelectionRange?: vscode.Range;
      targetRange?: vscode.Range;
    };
    if (candidate.targetUri) {
      result.push({
        uri: candidate.targetUri,
        range: candidate.targetSelectionRange ?? candidate.targetRange ?? new vscode.Range(0, 0, 0, 0),
      });
    } else if (candidate.uri && candidate.range) {
      result.push({ uri: candidate.uri, range: candidate.range });
    }
  }

  return result;
}
