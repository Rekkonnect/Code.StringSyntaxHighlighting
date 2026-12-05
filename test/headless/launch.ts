import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import * as path from 'node:path';

/**
 * Runner side of the private-desktop pipeline. `vscodeExecutablePath` points at
 * scripts/headless/PrivateDesktop.exe instead of Code.exe: @vscode/test-electron starts
 * it as if it were VS Code, and it starts the real Code.exe on a private desktop
 * (see its header for the isolation guarantees and evidence files).
 */

export interface PrivateDesktopRun {
  /** Use as runTests({ vscodeExecutablePath }). */
  vscodeExecutablePath: string;
  /** Use as runTests({ extensionTestsEnv }); tells the launcher which Code.exe to run. */
  extensionTestsEnv: Record<string, string>;
  /** Run folder: evidence/ (isolation records, summary) and captures/ (capture protocol). */
  runDir: string;
}

/** Builds the launcher, clears the previous run for this label, and returns the settings. */
export function preparePrivateDesktop(root: string, label: string): PrivateDesktopRun {
  const launcher = buildLauncher(root);
  const codeExe =
    process.env.VSCODE_EXECUTABLE ??
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe');
  if (!existsSync(codeExe)) {
    throw new Error(`VS Code was not found at ${codeExe}. Set VSCODE_EXECUTABLE to the Code.exe to test.`);
  }

  const runDir = path.join(root, '.vscode-test', 'headless', 'runs', label);
  rmSync(runDir, { recursive: true, force: true });
  mkdirSync(path.join(runDir, 'evidence'), { recursive: true });
  mkdirSync(path.join(runDir, 'captures'), { recursive: true });

  return {
    vscodeExecutablePath: launcher,
    extensionTestsEnv: {
      SSC_HEADLESS_CODE_EXE: codeExe,
      SSC_HEADLESS_RUN_DIR: runDir,
    },
    runDir,
  };
}

/**
 * VS Code exiting with 0 is not enough: when the extension tests cannot start (for
 * example, when a running instance already owns the profile), VS Code can exit cleanly
 * without running the suite. The suite writes a marker only after it finishes.
 */
export function assertSuiteCompleted(run: PrivateDesktopRun): void {
  const marker = path.join(run.runDir, 'evidence', 'suite-complete.txt');
  if (!existsSync(marker)) {
    throw new Error(
      `The VS Code test suite did not finish (no ${marker}). See ${path.join(run.runDir, 'evidence')}.`,
    );
  }
}

function buildLauncher(root: string): string {
  const outDir = path.join(root, '.vscode-test', 'headless', 'bin');
  const script = path.join(root, 'scripts', 'headless', 'build-launcher.ps1');
  execFileSync('pwsh', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutDir', outDir], {
    stdio: 'inherit',
    windowsHide: true,
  });
  return path.join(outDir, 'PrivateDesktop.exe');
}
