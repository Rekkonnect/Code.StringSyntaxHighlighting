# Releasing

StringSyntax Colorizer is free, MIT-licensed and open source. There is no paid
tier, no trial and no account requirement. The Marketplace publisher is
`Rekkonnect` and the extension id is
`Rekkonnect.string-syntax-colorizer`.

## First public release

1. Confirm that `package.json` has the publisher, repository URL, version and
   license that this release should use.
2. Run the full gate:

   ```powershell
   npm ci
   npm test
   npm run screenshots   # only when visuals changed; review docs/screenshots/
   npm run package
   ```

3. Install the produced VSIX once and smoke-test it:

   ```powershell
   code --install-extension string-syntax-colorizer-<version>.vsix --force
   ```

4. Create the Marketplace publisher and a Personal Access Token in Azure DevOps
   with **Marketplace (Manage)** scope. The token is never committed.
5. Publish the reviewed package:

   ```powershell
   npx vsce login Rekkonnect
   npx vsce publish --packagePath string-syntax-colorizer-<version>.vsix
   ```

6. Create the GitHub release for the `v<version>` tag and attach the VSIX.

## Later releases

Use semantic versioning (`npm version major|minor|patch`), move the
`## Unreleased` entries in `CHANGELOG.md` under the new version, run the gate
above, commit, tag, and publish the VSIX. Do not rebuild a VSIX after publishing
it: the reviewed artifact is the one that ships.

## Versioning

- Breaking change: major.
- New user-visible capability: minor.
- Fix, documentation or internal change: patch.

`npm run version:patch` is a shortcut for a patch bump only.

## Local deployment

```powershell
npm run deploy
```

This packages the current version and runs:

```powershell
code --install-extension string-syntax-colorizer-<version>.vsix --force
```

Reload existing VS Code windows to pick up the update.

## Screenshots

```powershell
npm run screenshots
```

The runner uses the `showcase/` project, opens each file with `preserveFocus`,
waits for applied decorations, and captures the window on a private Windows
desktop. It never sends keyboard events and never activates the window during
capture. Review `docs/screenshots/` before publishing. The screenshot catalog
test is the coverage contract; every supported syntax and embedding source must
have an image shown in `README.md`.
