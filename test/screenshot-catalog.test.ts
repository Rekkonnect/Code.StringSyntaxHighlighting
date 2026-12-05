import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { supportedSyntaxIds } from '../src/syntaxes';
import { embeddingSources, screenshotCatalog } from './screenshots/catalog';

// Compiled to out/test, so the repository root is two levels up.
const root = path.resolve(__dirname, '..', '..');

/** More pages than any showcase file can produce; the scan stops at the first gap. */
const MAX_PAGES = 50;

test('every supported syntax has a screenshot in the catalog', () => {
  for (const id of supportedSyntaxIds) {
    assert.ok(
      screenshotCatalog.some((entry) => entry.syntax === id),
      `no screenshot in test/screenshots/catalog.ts for syntax "${id}"`,
    );
  }
});

test('every embedding source has a screenshot in the catalog', () => {
  for (const source of embeddingSources) {
    assert.ok(
      screenshotCatalog.some((entry) => entry.source === source),
      `no screenshot in test/screenshots/catalog.ts for embedding source "${source}"`,
    );
  }
});

test('catalog entries name supported syntaxes and existing showcase files', () => {
  for (const entry of screenshotCatalog) {
    assert.ok(supportedSyntaxIds.includes(entry.syntax), `unknown syntax "${entry.syntax}" in ${entry.file}`);
    assert.ok(
      existsSync(path.join(root, 'showcase', entry.showcase)),
      `showcase/${entry.showcase} does not exist (needed for ${entry.file})`,
    );
  }
});

/** The numbered pages of an entry on disk, `<base>_1.png` up to the first gap. */
function numberedPagesOnDisk(base: string, directory: string): string[] {
  const pages: string[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const image = `${base}_${page}.png`;
    if (!existsSync(path.join(directory, image))) {
      break;
    }
    pages.push(image);
  }
  return pages;
}

test('every catalog screenshot is generated and shown in the README', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  const imagesDirectory = path.join(root, 'docs', 'screenshots');
  for (const entry of screenshotCatalog) {
    const base = path.parse(entry.file).name;
    // An entry that fits one page keeps its plain name; a longer one is
    // `<base>_1.png`, `<base>_2.png`, ... Numbered pages win: a plain image left
    // beside them is stale.
    const numbered = numberedPagesOnDisk(base, imagesDirectory);
    const pages = numbered.length > 0 ? numbered : [`${base}.png`];
    assert.ok(
      numbered.length === 0 || !existsSync(path.join(imagesDirectory, `${base}.png`)),
      `docs/screenshots/${base}.png is stale beside its numbered pages; regenerate the screenshots`,
    );
    const missing = pages.filter((image) => !existsSync(path.join(imagesDirectory, image)));
    assert.deepEqual(
      missing,
      [],
      `docs/screenshots/ is missing ${missing.join(', ') || '(no page at all)'} for ` +
        `${entry.file}; regenerate the screenshots with npm run screenshots`,
    );
    const unlisted = pages.filter((image) => !readme.includes(`docs/screenshots/${image}`));
    assert.deepEqual(
      unlisted,
      [],
      `README.md does not show ${unlisted.join(', ')} for ${entry.file}`,
    );
  }
});
