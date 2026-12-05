import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import * as path from 'node:path';
import { extensionFolderPrefix } from './extensionId';

/** Folder prefixes (name up to the version) of the installed extensions the C# suites need. */
export const csharpExtensions: readonly string[] = [
  'ms-dotnettools.csharp-',
  'ms-dotnettools.csdevkit-',
  'ms-dotnettools.vscode-dotnet-runtime-',
];

/** The Red Hat YAML language server; the YAML schema source needs it. */
export const yamlExtensions: readonly string[] = ['redhat.vscode-yaml-'];

/**
 * Copies the newest installed version of each prefix from the user's extensions folder
 * into a throwaway extensions directory, so VS Code never reads or writes the user's own
 * extensions state. Any other copy of these prefixes (and the colorizer itself, which the
 * test host loads from extensionDevelopmentPath) is removed first.
 */
export function prepareExtensions(extensionsDir: string, prefixes: readonly string[]): void {
  const source = path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.vscode', 'extensions');
  mkdirSync(extensionsDir, { recursive: true });
  for (const existing of readdirSync(extensionsDir).filter((name) => name.startsWith(extensionFolderPrefix))) {
    rmSync(path.join(extensionsDir, existing), { recursive: true, force: true });
  }
  rmSync(path.join(extensionsDir, 'extensions.json'), { force: true });

  for (const prefix of prefixes) {
    const latest = readdirSync(source)
      .filter((name) => name.startsWith(prefix))
      .sort()
      .reverse()[0];
    if (!latest) {
      throw new Error(`${prefix}* is not installed in ${source}, so the test host cannot load it.`);
    }
    for (const existing of readdirSync(extensionsDir).filter((name) => name.startsWith(prefix))) {
      if (existing !== latest) {
        rmSync(path.join(extensionsDir, existing), { recursive: true, force: true });
      }
    }
    const destination = path.join(extensionsDir, latest);
    if (!existsSync(destination)) {
      cpSync(path.join(source, latest), destination, { recursive: true });
    }
  }
}
