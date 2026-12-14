import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

/** Launches a configured local executable without shell interpretation or a visible console window. */
export function launch(binary: string, args: string[]): ChildProcess {
  return spawn(binary, args, { windowsHide: true, shell: false, stdio: 'ignore' });
}

/** Runs a short local job and ensures cancellation terminates its owned process. */
export async function run(binary: string, args: string[], signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const child = launch(binary, args);
  await new Promise<void>((resolve, reject) => {
    const abort = () => { child.kill(); };
    signal.addEventListener('abort', abort, { once: true });
    child.once('error', reject);
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else reject(new Error('Local speech engine failed. Check the configured binary and model.'));
    });
  });
}
