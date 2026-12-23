# Repository agent instructions

## Versioning after 1.0

StringSyntax Colorizer is publicly released (1.0.0) and follows semantic
versioning:

- a breaking change bumps the major version;
- a new user-visible capability bumps the minor version;
- a fix, documentation change or internal change bumps the patch version.

During work, add the change to `CHANGELOG.md` under `## Unreleased`. At release
time, move those entries under the new version and run the matching
`npm version <major|minor|patch> --no-git-tag-version` command.

Do not publish to either registry (VS Code Marketplace or Open VSX) as part of
a routine improvement session. Publishing is an explicit maintainer decision;
see `RELEASING.md` for the full release checklist.

## Visual changes

Screenshots and the integration test start VS Code on a separate Windows desktop
created for the run (`scripts/headless/`). The launcher checks the active desktop
and terminates the run if a run window appears there; this is an OS-level check,
not proof of what a person could see. Never launch a visible VS Code window for a
screenshot, test or probe, and do not offer one as a fallback. Keep the capture
path free of `SendKeys`, `SetForegroundWindow`, and focus changes; open files with
`showTextDocument(..., preserveFocus)` and `vscode.commands`.

Every screenshot is listed in `test/screenshots/catalog.ts`, and that list is the
coverage contract. `test/screenshot-catalog.test.ts` fails when:

- a syntax in `supportedSyntaxIds` has no catalog entry;
- an embedding source in `embeddingSources` has no catalog entry;
- a catalog entry's image is missing from `docs/screenshots/` or not shown in
  `README.md`.

When a change adds a language or an embedded-text source, do all of these in the
same session. Nothing is optional, and none of it is covered by a later task:

1. Add the colorizer (`src/syntaxes/`) or the target (`src/targets/`), or the
   source (for example a new schema format), and its unit tests.
2. Add a showcase file under `showcase/` that shows the new output.
3. Add the catalog entry, and add the source id to `embeddingSources` when the
   change introduces a new way of finding embedded text.
4. Run `npm run screenshots`, view each new image with the file tools, and
   confirm the highlighting is visible.
5. Add the image and a README row or section, and update the README limitations
   when a form is not covered.
6. Move the item on `docs/Roadmap.md` when the roadmap lists it.

Pending languages and embedded-text sources are tracked in `docs/Roadmap.md`.
Do not start them ahead of the roadmap order without an explicit request.

## Public repository hygiene

This repository is public. Do not commit secrets, personal access tokens, local
absolute paths, internal worktree or session identifiers, or notes that only
make sense inside one agent session. Keep documentation written for users and
outside contributors.
