# Releasing

StringSyntax Colorizer is free, MIT-licensed and open source. Every release is
published to **both** VS Code registries from the same VSIX, and attached to a
GitHub release. There is no automatic sync between the registries: publishing
to one does not publish to the other.

- **Publisher / namespace:** `Rekkonnect` (case-sensitive in `package.json`)
- **Extension name:** `string-syntax-colorizer`
- **Extension id:** `Rekkonnect.string-syntax-colorizer`
- **License:** MIT
- **Current release:** `1.0.0`

## Where it ships

| Channel | URL | Role |
| --- | --- | --- |
| VS Code Marketplace | <https://marketplace.visualstudio.com/items?itemName=Rekkonnect.string-syntax-colorizer> | Primary registry for VS Code |
| Open VSX | <https://open-vsx.org/extension/Rekkonnect/string-syntax-colorizer> | Eclipse registry used by VSCodium, code-server, Theia/Gitpod and many VS Code forks |
| GitHub Releases | <https://github.com/Rekkonnect/Code.StringSyntaxHighlighting/releases> | Direct/offline VSIX and release notes |
| Website | <https://rekkonnect.com> | Links to the listings; not a separate package store |

Direct management links:

- VS Code Marketplace publisher: <https://marketplace.visualstudio.com/manage/publishers/Rekkonnect>
- VS Code Marketplace extension hub: <https://marketplace.visualstudio.com/manage/publishers/Rekkonnect/extensions/string-syntax-colorizer/hub>
- VS Code Marketplace public listing: <https://marketplace.visualstudio.com/items?itemName=Rekkonnect.string-syntax-colorizer>
- Open VSX extension page: <https://open-vsx.org/extension/Rekkonnect/string-syntax-colorizer>
- Open VSX API: <https://open-vsx.org/api/Rekkonnect/string-syntax-colorizer>
- Open VSX tokens: <https://open-vsx.org/user-settings/tokens>
- Open VSX trusted publishers: <https://open-vsx.org/user-settings/trusted-publishers>
- Open VSX namespace members: <https://open-vsx.org/user-settings/namespaces>

The Marketplace manage page has no reliable publisher switcher; go directly to
the publisher or extension URL above.

## One-time setup already completed

Do not repeat these for normal updates.

- **VS Code Marketplace publisher `Rekkonnect`** exists, is verified, and has
  `Rekkonnect.string-syntax-colorizer` published. Publisher id and extension id
  cannot be changed after publishing.
- **Open VSX namespace `Rekkonnect`** was created, the Eclipse Publisher
  Agreement was signed, and ownership was granted in
  <https://github.com/EclipseFdn/open-vsx.org/issues/17640> (closed
  `granted`). Normal updates do not need a new namespace claim.
- **Open VSX extension is active** at version 1.0.0. The extension had to be
  active before Open VSX Trusted Publishing can be registered.

A new publisher id, extension name, or new extension is a different product
identity. On VS Code Marketplace, extensions cannot be transferred between
publishers; on Open VSX, namespace ownership is separate. Keep `publisher` and
`name` unchanged for updates.

## Per-release checklist

### 1. Prepare the release

1. Start from a clean `main` that includes the changes and has green CI.
2. Choose the semantic version bump:
   - breaking change: major;
   - new user-visible capability: minor;
   - fix, documentation or internal change: patch.

   From the repository root:

   ```powershell
   npm version patch --no-git-tag-version
   # or: npm version minor --no-git-tag-version
   # or: npm version major --no-git-tag-version
   ```

   `npm run version:patch` is the same as the first command. This updates
   `package.json` and `package-lock.json`; do not edit one by hand.
3. Move the entries under `## Unreleased` in `CHANGELOG.md` under the new
   version with a date. Add anything not already recorded.
4. Update version-specific docs:
   - Update the `Current release` line at the top of this file.
   - README needs the current VSIX filename only in the local-install and
     development examples; the Marketplace install command has no version.
   - Check the README install section for pre-launch or previous-version
     wording. As of 1.0.0 it still says “once the 1.0.0 listing is live” /
     “before the Marketplace listing is live” and has no Open VSX install link;
     remove the pending wording and add Open VSX at the next release. Remember
     that the VS Code Marketplace README comes from the VSIX, so README text
     changes only reach Marketplace with a new published version.
   - Update `docs/Roadmap.md` if a planned feature shipped.
5. If the release adds a syntax or embedded-text source, follow the full
   checklist in `AGENTS.md` / `CONTRIBUTING.md`: colorizer or target, tests,
   showcase file, screenshot catalog entry, regenerated screenshot, README
   row/section and limitations.
6. If visuals changed, regenerate and review screenshots:

   ```powershell
   npm run screenshots
   ```

   This is Windows-only and uses the private desktop; review the changed images
   under `docs/screenshots/`. `npm test` fails when a catalog entry or README
   image is missing.
7. Keep `package.json` metadata unchanged unless this is a deliberate identity
   change: `publisher` must be exactly `Rekkonnect`, `name` must be
   `string-syntax-colorizer`, `license` must be `MIT`, and `repository` must
   point to this GitHub repository.

### 2. Run the gate and build the VSIX

```powershell
npm ci
npm test
npm run package
```

- `npm test` compiles and runs the unit suite; it needs no VS Code.
- If the release touches C#/YAML/JSONC/schema integration paths, also run
  `npm run test:integration`. It needs Windows, C# Dev Kit, the Red Hat YAML
  extension and a .NET SDK (the private desktop is created by the runner).
- `npm run package` runs the clean/compile prepublish and writes
  `string-syntax-colorizer-<version>.vsix`.
- Inspect the package contents before publishing:

  ```powershell
  npx @vscode/vsce ls --tree
  ```

  The VSIX should contain runtime `out/`, `grammars/`, `vendor/`, `media/`,
  `docs/screenshots/`, `README.md`, `CHANGELOG.md`, `LICENSE`,
  `THIRD-PARTY-NOTICES.md` and `package.json`; it should not contain tests,
  source TypeScript, `node_modules`, or secrets.
- Smoke-test the built VSIX once with a throwaway profile:

  ```powershell
  npm run deploy
  ```

  Or:

  ```powershell
  code --install-extension string-syntax-colorizer-<version>.vsix --force
  ```

- Keep the **exact same VSIX file** for both registries and the GitHub release.
  If any tracked file changes after this build, rebuild and repackage.

### 3. Commit, tag and wait for CI

```powershell
git add <changed paths>
git commit -m "Release <version>: <short summary>"
git tag -a v<version> -m "StringSyntax Colorizer <version>"
git push
git push origin v<version>
```

- Do not commit a PAT, Open VSX token, or other credential.
- Wait for the `CI` workflow on `main` to pass. The current workflow is test-only
  (`ci.yml`) and runs on pushes to `main`; a tag push alone does not run a
  publish workflow.
- Do not modify the tagged tree after publication. A published version is
  immutable on both registries.

## 4. Publish to the VS Code Marketplace

### Preferred: Trusted Publishing (OIDC, no stored token)

One-time setup for this repository:

1. The current `@vscode/vsce` devDependency is `^3.2.1` (installed 3.9.2), which
   does not have `--oidc`. Upgrade before using Trusted Publishing:

   ```powershell
   npm install --save-dev @vscode/vsce@^4.1.1
   ```

   Current latest at the time of writing is 4.1.1.
2. Sign in to <https://marketplace.visualstudio.com/manage/publishers/Rekkonnect>
   with an account that has the **Owner** role on `Rekkonnect`.
3. Open **Trusted Publishing**, choose **Create**, and create a policy for:
   - policy name: e.g. `Release`;
   - repository owner: `Rekkonnect`;
   - repository name: `Code.StringSyntaxHighlighting`;
   - workflow filename: the exact filename under `.github/workflows/`, for
     example `publish.yml`;
   - environment: optional; set one if the workflow job uses a protected
     environment.
4. Give the workflow `id-token: write` (and `contents: read` if it only
   publishes). A minimal step is:

   ```yaml
   permissions:
     contents: read
     id-token: write
   # after checkout, setup-node, npm ci, npm test and npm run package:
   - run: npx @vscode/vsce publish --packagePath string-syntax-colorizer-${{ inputs.version }}.vsix --oidc
   ```

5. Run the workflow from the registered repository/workflow. The OIDC policy is
   matched by repository id and workflow path; a different workflow filename
   will fail.

Global Azure DevOps PATs were retired on **December 1, 2026**. Do not build new
automation around a PAT.

### Fallback: manual upload

If OIDC is not configured yet, publish the already-built VSIX manually:

1. Open the direct extension hub:
   <https://marketplace.visualstudio.com/manage/publishers/Rekkonnect/extensions/string-syntax-colorizer/hub>
   (or the publisher page and select the extension).
2. Upload `string-syntax-colorizer-<version>.vsix` as the new version.
3. Verify the version appears in the listing. No PAT is needed for manual
   upload.

### Legacy PAT (not recommended)

An existing old token may still work, but global PATs are retired and this path
should not be used for new setup:

```powershell
$env:VSCE_PAT = '<token>'
npx @vscode/vsce publish --packagePath string-syntax-colorizer-<version>.vsix
Remove-Item Env:VSCE_PAT
```

Never commit the token, write it into `.vscodeignore`-included files, or leave
it in shell history. This path is only a temporary fallback.

### Verify VS Code Marketplace

```powershell
npx @vscode/vsce show Rekkonnect.string-syntax-colorizer --json
```

Confirm the latest `version` is the new version, `flags` marks it public, and
the Marketplace listing returns 200 (the page can lag a few minutes after
publishing):

<https://marketplace.visualstudio.com/items?itemName=Rekkonnect.string-syntax-colorizer>

Install from the Marketplace in a throwaway profile to prove the listing works:

```powershell
$ext = Join-Path $env:TEMP 'ssc-marketplace-ext'
$user = Join-Path $env:TEMP 'ssc-marketplace-user'
code --install-extension Rekkonnect.string-syntax-colorizer --force `
  --extensions-dir $ext --user-data-dir $user
```

## 5. Publish to Open VSX

The `Rekkonnect` namespace is owned and the extension is already active, so no
new namespace creation or claim is needed for updates. The same VSIX is used.

### Preferred: Trusted Publishing (OIDC, no stored token)

One-time setup:

1. Sign in to <https://open-vsx.org/user-settings/trusted-publishers>.
2. Choose the **Rekkonnect** namespace and provider **GitHub**.
3. Register:
   - repository owner: `Rekkonnect`;
   - repository: `Code.StringSyntaxHighlighting`;
   - workflow filename: the exact `.github/workflows/` filename, e.g.
     `publish.yml`;
   - environment: optional.
4. Requirements already satisfied for this extension: namespace ownership, a
   signed Eclipse Publisher Agreement, and an active published version. The
   `publisher` field in `package.json` must match the namespace case exactly:
   `Rekkonnect`.
5. The workflow needs `id-token: write`, then runs:

   ```yaml
   permissions:
     contents: read
     id-token: write
   # after checkout, setup-node, npm ci, npm test and npm run package:
   - run: npx ovsx publish string-syntax-colorizer-${{ inputs.version }}.vsix --trusted-publishing
   ```

   `ovsx` 1.5.0 supports `--trusted-publishing`. Do not also set `OVSX_PAT` or
   `--pat` in the same job; an access token takes precedence over OIDC. The
   namespace must be owned (not merely contributed to) and the extension must
   remain active.

### Fallback: Open VSX access token

1. Create or rotate a token at
   <https://open-vsx.org/user-settings/tokens>.
2. Publish the VSIX:

   ```powershell
   $env:OVSX_PAT = '<token>'
   npx ovsx publish string-syntax-colorizer-<version>.vsix -p $env:OVSX_PAT
   Remove-Item Env:OVSX_PAT
   ```

3. For CI, store the token only as a repository secret (for example
   `OVSX_PAT`) and pass it through the environment; never commit it. Prefer
   Trusted Publishing once configured.

### Open VSX scanning

Publishing runs the registry's checks: secret detection, blocklist matching and
namespace similarity. A rejection message names the failed check. Keep test
fixtures and credentials out of the VSIX; `.vscodeignore` already excludes
`test/`, `src/`, `node_modules/` and local task artifacts. If a rejection is a
false positive, add the registry's suppression comment or contact the registry
operator.

### Verify Open VSX

Check the API:

<https://open-vsx.org/api/Rekkonnect/string-syntax-colorizer>

Confirm `allVersions.latest` points to the new version and `downloadable` is
true. Also open:

<https://open-vsx.org/extension/Rekkonnect/string-syntax-colorizer>

For a real install test, download the version's `file/...vsix` URL from the
Open VSX API and install that file with
`code --install-extension <downloaded>.vsix --force`. Open VSX has its own
upload/signing path, so compare the version and contents rather than assuming
the served file's bytes are identical to the GitHub asset. For a registry-level
test, install it in VSCodium or code-server, which use Open VSX by default.

## 6. Create the GitHub release

Create the GitHub release only after both registries have accepted the new
version (or create it as a draft first). Attach the exact VSIX that was
published; do not rebuild it.

```powershell
gh release create v<version> string-syntax-colorizer-<version>.vsix `
  --repo Rekkonnect/Code.StringSyntaxHighlighting `
  --title "StringSyntax Colorizer <version>" `
  --notes-file <release-notes.md>
```

Link both marketplace listings in the release notes. The tag `v<version>`
must point to the release commit.

## 7. Final checks and failure handling

- [ ] VS Code Marketplace shows the new version and installs from a clean profile.
- [ ] Open VSX API `allVersions.latest` and page show the new version.
- [ ] GitHub release exists with `v<version>` and the same VSIX.
- [ ] `CHANGELOG.md`, `package.json`, `package-lock.json` and the tag agree on
      the version.
- [ ] CI is green.
- [ ] Any README/roadmap items for the next release are recorded under
      `## Unreleased`.

If one registry rejects the release while the other has already accepted it:

1. Do not rename or reuse the version on the registry that accepted it.
2. Fix the cause; if the VSIX changes, bump the patch version and publish the
   new version to **both** registries so versions match.
3. Do not delete the extension to “reset” it. VS Code Marketplace removal is
   irreversible, removes statistics, and permanently reserves the extension
   name. Prefer a fixed patch release. Specific non-latest Marketplace versions
   can only be removed through the Reports/Manage UI and the version number
   cannot be reused.

## Versioning

- Breaking change: major.
- New user-visible capability: minor.
- Fix, documentation or internal change: patch.
- Both registries and GitHub Releases must carry the same version and the same
  published VSIX. The extension id and publisher id never change for an update.

`npm run version:patch` is a shortcut for a patch bump only.

## Local deployment and screenshots

```powershell
npm run deploy
```

This packages the current version and installs
`string-syntax-colorizer-<version>.vsix --force` into VS Code. Reload existing
windows to pick up the change.

```powershell
npm run screenshots
```

The runner uses the `showcase/` project, opens each file with `preserveFocus`,
waits for applied decorations, and captures on a private Windows desktop. Do
not launch a visible VS Code window for captures. Review `docs/screenshots/`
before publishing. The screenshot catalog test is the coverage contract.

## Other distribution channels

The two registries plus a GitHub release already cover the useful audiences.
Do not add channels unless there is demand:

| Channel | Worth it? | Notes |
| --- | --- | --- |
| Open VSX | **Yes — already done** | Covers VSCodium, code-server, Theia/Gitpod and many VS Code forks. Cursor/Windsurf consume Open VSX through their own catalogs/proxies, which can lag; do not maintain a separate fork build unless a vendor documents its own submission process. |
| GitHub Releases | **Yes — already done** | Keep every VSIX attached for offline, air-gapped, enterprise and direct installs. Cheap and canonical. |
| Your website | Optional | Link both registries and the GitHub release; do not host separate stale copies. |
| Nixpkgs | Only on demand | `nix-community/nix-vscode-extensions` already tracks Open VSX and Marketplace; packaging in nixpkgs means ongoing PRs and updates for a small share of users. Wait for a Nix user request. |
| Homebrew / Winget / Chocolatey / AUR | No | Not standard VS Code extension channels; versions go stale and add maintenance with little reach. |
| JetBrains, Visual Studio (non-Code), Neovim, Sublime | No | Different plugin APIs and products; a port is a separate project, not a distribution step. |
| Awesome lists / directories | Optional discoverability | Not a registry; submit only if already maintained and relevant. Never rely on an unofficial mirror. |

If a user reports that the extension is missing from a specific VS Code fork,
check that fork’s registry setting first: if it uses Open VSX, the published
version should appear after its catalog refresh. Only open a separate vendor
submission if the fork requires one.
