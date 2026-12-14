import type { ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

export const webviewArguments = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=0'
  + (process.env.CI ? ' --use-angle=swiftshader' : '');

export async function connectWebview(child: ChildProcess, profile: string) {
  const portFile = join(profile, 'EBWebView', 'DevToolsActivePort');
  let diagnostics = '';
  child.stdout?.resume();
  child.stderr?.on('data', (chunk: Buffer) => { diagnostics = (diagnostics + chunk.toString()).slice(-4000); });
  try {
    let endpoint = '';
    await expect.poll(async () => {
      if (diagnostics.includes('Duckie startup failed:')) throw new Error(diagnostics.trim());
      if (child.exitCode !== null) throw new Error(`Tauri exited with ${child.exitCode}: ${diagnostics}`);
      const contents = await readFile(portFile, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT' && error.code !== 'EBUSY') throw error;
        return '';
      });
      const port = Number(contents.split('\n')[0]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
      endpoint = `http://127.0.0.1:${port}`;
      return fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(500) }).then((r) => r.ok, () => false);
    }, { timeout: 30000, message: 'Waiting for the isolated WebView2 test profile' }).toBe(true);
    const browser = await chromium.connectOverCDP(endpoint, { timeout: process.env.CI ? 60000 : 30000 });
    await expect.poll(() => browser.contexts()[0]?.pages().length ?? 0).toBeGreaterThan(0);
    const page = browser.contexts()[0].pages()[0];
    await page.locator('#character canvas').waitFor();
    return { child, browser, page };
  } catch (error) { child.kill(); throw error; }
}
