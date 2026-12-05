// Runs every compiled unit test under out/test, including nested folders such as
// out/test/hosts and out/test/targets. A shell glob only reaches the top level, so
// the list is built here. Integration and screenshot hosts are not *.test.js and
// are never picked up.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import * as path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', 'out', 'test');

function collect(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collect(full));
    } else if (entry.endsWith('.test.js')) {
      files.push(full);
    }
  }
  return files.sort();
}

const files = collect(root);
if (files.length === 0) {
  console.error(`No compiled tests found under ${root}. Run npm run compile first.`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status ?? 1);
