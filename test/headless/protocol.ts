import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

/**
 * The file protocol between a suite running inside VS Code's extension host and
 * scripts/headless/PrivateDesktop.exe, which owns the private desktop and the window.
 * Nothing here sends keystrokes or changes focus. See the header of PrivateDesktop.cs.
 *
 * This module runs inside the extension host, so it must not import 'vscode'.
 */

export interface CaptureRequest {
  /** Text that must appear in the window title, e.g. the showcase workspace name. */
  title: string;
  /** Absolute PNG path. Written only when the frame passes the launcher's checks. */
  out: string;
  cropTop?: number;
  cropBottom?: number;
  cropLeft?: number;
  cropRight?: number;
}

export interface CaptureResult {
  ok: boolean;
  out: string;
  /** Size of the saved image, after cropping. */
  width: number;
  height: number;
  /** Distinct colors in a 64x48 sample of the frame. */
  distinct: number;
  meanLuma: number;
  blackFraction: number;
  error: string;
  /** Set when the frame failed the checks; the image is kept here for inspection. */
  failedImage: string;
}

const suiteMarker = 'suite-complete.txt';

/** The run folder the runner created for this session (SSC_HEADLESS_RUN_DIR). */
export function runDirectory(): string {
  const runDir = process.env.SSC_HEADLESS_RUN_DIR;
  if (!runDir) {
    throw new Error(
      'SSC_HEADLESS_RUN_DIR is not set. Run the suite through test/headless/launch.ts so VS Code starts on the private desktop.',
    );
  }
  return runDir;
}

/**
 * Asks the launcher to capture the VS Code window now and waits for its result.
 * `id` names the request files (<id>.request, <id>.result) and must be unique per run.
 */
export async function requestCapture(
  id: string,
  request: CaptureRequest,
  timeoutMs = 120_000,
): Promise<CaptureResult> {
  const captures = path.join(runDirectory(), 'captures');
  const base = path.join(captures, id);
  const lines = [
    `title=${request.title}`,
    `out=${request.out}`,
    `cropTop=${request.cropTop ?? 0}`,
    `cropBottom=${request.cropBottom ?? 0}`,
    `cropLeft=${request.cropLeft ?? 0}`,
    `cropRight=${request.cropRight ?? 0}`,
  ];
  writeFileSync(`${base}.request.tmp`, `${lines.join('\n')}\n`, 'utf8');
  renameSync(`${base}.request.tmp`, `${base}.request`);

  const resultPath = `${base}.result`;
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(resultPath)) {
    if (Date.now() > deadline) {
      throw new Error(`The launcher did not answer capture ${id} within ${timeoutMs} ms.`);
    }
    await delay(250);
  }
  return parseResult(readFileSync(resultPath, 'utf8'));
}

/** Records that the suite ran to the end. The runner fails without this marker. */
export function markSuiteComplete(detail: string): void {
  writeFileSync(path.join(runDirectory(), 'evidence', suiteMarker), `${new Date().toISOString()} ${detail}\n`, 'utf8');
}

function parseResult(text: string): CaptureResult {
  const values = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const equals = line.indexOf('=');
    if (equals > 0) {
      values.set(line.slice(0, equals), line.slice(equals + 1));
    }
  }
  const number = (key: string): number => Number(values.get(key) ?? 'NaN');
  return {
    ok: values.get('ok') === 'true',
    out: values.get('out') ?? '',
    width: number('width'),
    height: number('height'),
    distinct: number('distinct'),
    meanLuma: number('meanLuma'),
    blackFraction: number('blackFraction'),
    error: values.get('error') ?? '',
    failedImage: values.get('failedImage') ?? '',
  };
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));
