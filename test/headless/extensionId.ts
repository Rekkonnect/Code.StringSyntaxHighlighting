import { readFileSync } from 'node:fs';
import * as path from 'node:path';

interface PackageMetadata {
  publisher: string;
  name: string;
}

// Compiled to out/test/headless, so the repository root is three levels up.
const packageJsonPath = path.resolve(__dirname, '..', '..', '..', 'package.json');
const metadata = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as PackageMetadata;

/** The `publisher.name` identifier VS Code uses for this extension. */
export const extensionId = `${metadata.publisher}.${metadata.name}`;

/** The folder prefix VS Code uses for this extension under `--extensions-dir`. */
export const extensionFolderPrefix = `${extensionId}-`;
