import { cpSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { assertSuiteCompleted, preparePrivateDesktop } from '../headless/launch';
import { csharpExtensions, prepareExtensions, yamlExtensions } from '../headless/extensions';

const root = path.resolve(__dirname, '../../..');
const showcase = path.join(root, 'showcase');
const profileRoot = path.join(root, '.vscode-test', 'screenshot');
const workspaceName = 'StringSyntaxScreenshots';
const workspace = path.join(profileRoot, 'workspace', workspaceName);
const userDataDir = path.join(profileRoot, 'user-data');
const extensionsDir = path.join(profileRoot, 'extensions');

function copyShowcase(): void {
  rmSync(workspace, { recursive: true, force: true });
  mkdirSync(workspace, { recursive: true });
  for (const entry of readdirSync(showcase)) {
    if (entry === 'bin' || entry === 'obj') {
      continue;
    }
    cpSync(path.join(showcase, entry), path.join(workspace, entry), { recursive: true });
  }
}

function prepareProfile(): void {
  mkdirSync(userDataDir, { recursive: true });
  const settingsDir = path.join(userDataDir, 'User');
  mkdirSync(settingsDir, { recursive: true });
  writeFileSync(
    path.join(settingsDir, 'settings.json'),
    JSON.stringify(
      {
        'workbench.colorTheme': 'Default Dark Modern',
        'workbench.activityBar.location': 'hidden',
        'workbench.statusBar.visible': false,
        'workbench.editor.showTabs': 'single',
        'workbench.startupEditor': 'none',
        'workbench.tips.enabled': false,
        'window.zoomLevel': 0.5,
        'editor.fontSize': 10,
        'editor.lineHeight': 24,
        'editor.fontFamily': 'Cascadia Code, Consolas, monospace',
        'editor.minimap.enabled': false,
        'editor.stickyScroll.enabled': false,
        'editor.renderWhitespace': 'none',
        'editor.cursorBlinking': 'solid',
        'editor.cursorSmoothCaretAnimation': 'off',
        'editor.lightbulb.enabled': 'off',
        'editor.hover.enabled': false,
        'editor.occurrencesHighlight': 'off',
        'editor.selectionHighlight': false,
        'editor.codeLens': false,
        'editor.inlayHints.enabled': 'on',
        'editor.inlayHints.padding': true,
        'editor.inlayHints.fontSize': 11,
        'breadcrumbs.enabled': false,
        'git.decorations.enabled': false,
        'git.enabled': false,
        'stringSyntaxColorizer.debug': true,
        'stringSyntaxColorizer.showSyntaxHint': true,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  if (!statSync(showcase).isDirectory()) {
    throw new Error(`Showcase folder not found: ${showcase}`);
  }

  copyShowcase();
  prepareExtensions(extensionsDir, [...csharpExtensions, ...yamlExtensions]);
  prepareProfile();

  // VS Code runs on a private Windows desktop; nothing is shown on the user's desktop.
  const headless = preparePrivateDesktop(root, 'screenshots');

  const exitCode = await runTests({
    vscodeExecutablePath: headless.vscodeExecutablePath,
    extensionTestsEnv: headless.extensionTestsEnv,
    extensionDevelopmentPath: root,
    extensionTestsPath: path.resolve(__dirname, 'suite'),
    launchArgs: [
      workspace,
      `--extensions-dir=${extensionsDir}`,
      `--user-data-dir=${userDataDir}`,
      '--disable-workspace-trust',
      '--disable-extension=vscode.git',
      '--disable-extension=vscode.git-base',
      '--disable-extension=vscode.github',
      '--disable-extension=vscode.github-authentication',
      '--disable-telemetry',
      '--log=info',
    ],
  });

  if (exitCode !== 0) {
    process.exit(exitCode);
  }
  assertSuiteCompleted(headless);
  console.log(`[screenshots] evidence and capture results: ${path.join(headless.runDir, 'evidence')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
