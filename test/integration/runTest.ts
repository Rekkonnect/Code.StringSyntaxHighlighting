import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { csharpExtensions, prepareExtensions, yamlExtensions } from '../headless/extensions';
import { assertSuiteCompleted, preparePrivateDesktop } from '../headless/launch';

/**
 * Launches the installed VS Code on a private Windows desktop, so nothing appears on the
 * user's desktop. C# Dev Kit and the Red Hat YAML extension are copied into a throwaway
 * extensions directory, and a throwaway user-data directory keeps the developer's profile
 * untouched.
 *
 * The workspace is the repository's own `showcase/` project. It declares its own
 * [StringSyntax] properties and its own YAML schema, so the suite needs no private
 * companion repository.
 */
async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, '../../..');
  const extensionTestsPath = path.resolve(__dirname, 'suite');
  const workspacePath = path.join(extensionDevelopmentPath, 'showcase');
  if (!existsSync(path.join(workspacePath, 'StringSyntaxShowcase.csproj'))) {
    console.error(`The showcase project was not found: ${workspacePath}`);
    process.exit(2);
  }

  const extensionsDir = path.join(extensionDevelopmentPath, '.vscode-test', 'integration', 'extensions');
  const userDataDir = path.join(extensionDevelopmentPath, '.vscode-test', 'user-data');
  const settingsDir = path.join(userDataDir, 'User');
  prepareExtensions(extensionsDir, [...csharpExtensions, ...yamlExtensions]);
  mkdirSync(settingsDir, { recursive: true });

  // C# Dev Kit resolves project references only when the project is part of the
  // loaded solution. The showcase has no solution of its own, so make a throwaway
  // one for the test.
  const solutionDir = path.join(extensionDevelopmentPath, '.vscode-test');
  const solutionPath = path.join(solutionDir, 'StringSyntaxShowcase.sln');
  rmSync(solutionPath, { force: true });
  rmSync(path.join(solutionDir, 'StringSyntaxShowcase.slnx'), { force: true });
  execFileSync(
    'dotnet',
    ['new', 'sln', '--name', 'StringSyntaxShowcase', '--output', solutionDir, '--format', 'sln'],
    { stdio: 'ignore' },
  );
  execFileSync(
    'dotnet',
    ['sln', solutionPath, 'add', path.join(workspacePath, 'StringSyntaxShowcase.csproj')],
    { stdio: 'ignore' },
  );

  writeFileSync(
    path.join(settingsDir, 'settings.json'),
    JSON.stringify(
      {
        'dotnet.defaultSolution': solutionPath,
        'dotnet.projects.enableFileBasedPrograms': false,
        'dotnet.server.useOmnisharp': false,
        'editor.inlayHints.enabled': 'on',
        'stringSyntaxColorizer.debug': true,
      },
      null,
      2,
    ),
  );

  const headless = preparePrivateDesktop(extensionDevelopmentPath, 'integration');

  const exitCode = await runTests({
    vscodeExecutablePath: headless.vscodeExecutablePath,
    extensionTestsEnv: headless.extensionTestsEnv,
    extensionDevelopmentPath,
    extensionTestsPath,
    launchArgs: [
      workspacePath,
      `--extensions-dir=${extensionsDir}`,
      `--user-data-dir=${userDataDir}`,
      '--disable-workspace-trust',
      '--disable-extension=GitHub.copilot',
      '--disable-extension=GitHub.copilot-chat',
      '--disable-telemetry',
      '--log=info',
    ],
  });

  if (exitCode !== 0) {
    process.exit(exitCode);
  }
  assertSuiteCompleted(headless);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
