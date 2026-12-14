import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { connectWebview, webviewArguments } from '../fixtures/webview';

async function packageDirectory() {
  expect((await stat('artifacts/tauri-package-latest.json')).size).toBeLessThan(4096);
  const { directory } = JSON.parse(await readFile('artifacts/tauri-package-latest.json', 'utf8'));
  expect(resolve(directory).startsWith(resolve('artifacts/packages') + sep)).toBe(true);
  return directory as string;
}

async function launch(directory: string) {
  const profile = await mkdtemp(resolve('artifacts/tauri-package-profile-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) =>
    value !== undefined && !/^(DUCKIE_|WEBVIEW2_)/i.test(key)
      && !['PATH', 'NODE_OPTIONS', 'NODE_PATH'].includes(key.toUpperCase()))) as Record<string, string>;
  env.PATH = join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  env.WEBVIEW2_USER_DATA_FOLDER = profile;
  env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = webviewArguments;
  const child = spawn(join(directory, 'Rubber Duckie.exe'), [], { cwd: profile, env, windowsHide: true });
  return { ...await connectWebview(child, profile), env, profile };
}

test('release package runs without development Node or checkout-relative paths', async () => {
  const directory = await packageDirectory();
  expect(await readFile(join(directory, 'CHARACTER-LICENSE.txt'), 'utf8')).toBe(await readFile('CHARACTER-LICENSE.txt', 'utf8'));
  for (const excluded of ['.env', 'runtime/.env', 'runtime/tests', 'runtime/node_modules', '.git', 'runtime/runtime-files.json']) {
    await expect(stat(join(directory, excluded))).rejects.toThrow();
  }
  const { child, browser, page } = await launch(directory);
  const origin = new URL(page.url()).origin;
  try {
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#setup')).toContainText('setup needed');
    await expect(page.locator('#send')).toBeDisabled();
    expect((await fetch(origin + '/src/main.ts')).status).toBe(404);
    expect((await fetch(origin + '/.env')).status).toBe(404);
    for (const command of ['snapshot', 'test_control']) {
      const result = await page.evaluate(async (command) => {
        const ipc = (window as unknown as {
          __TAURI_INTERNALS__: { invoke(name: string, args: { action: string }): Promise<unknown> };
        }).__TAURI_INTERNALS__;
        try { await ipc.invoke(command, { action: 'pin' }); return 'allowed'; }
        catch (error) { return String(error); }
      }, command);
      expect(result).toMatch(/not allowed|not found/i);
    }
    await page.locator('#close-panel').click();
    await expect(page.locator('#conversation-panel')).toBeHidden();
    await page.locator('#duckie-toggle').click();
    await page.getByRole('button', { name: 'Quit Duckie' }).click();
    await expect.poll(() => child.exitCode).toBe(0);
  } finally {
    child.kill(); await browser.close();
    await expect.poll(() => fetch(origin, { signal: AbortSignal.timeout(500) }).then(() => false, () => true)).toBe(true);
  }
});

test('a second launch leaves the original session running', async () => {
  const directory = await packageDirectory();
  const { child, browser, page, env, profile } = await launch(directory);
  const second = spawn(join(directory, 'Rubber Duckie.exe'), [], { cwd: profile, env, windowsHide: true });
  try {
    await expect.poll(() => second.exitCode).toBe(0);
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#conversation-panel')).toBeVisible();
  } finally { second.kill(); child.kill(); await browser.close(); }
});

test('release package loads adjacent settings, streams a reply and exits on gateway failure', async () => {
  const directory = await packageDirectory();
  const provider = join(directory, 'package-provider.mjs'), settings = join(directory, '.env');
  let providerCreated = false, settingsCreated = false;
  try {
    await copyFile('tests/fixtures/tauri-package-provider.mjs', provider, constants.COPYFILE_EXCL); providerCreated = true;
    await writeFile(settings, `DUCKIE_PROVIDERS_MODULE=${provider.replaceAll('\\', '/')}\n`, { flag: 'wx' });
    settingsCreated = true;
    const { child, browser, page } = await launch(directory);
    try {
      await page.locator('#duckie-toggle').click();
      await expect(page.locator('#send')).toBeEnabled();
      await page.locator('#input').fill('A packaged Tauri conversation'); await page.locator('#send').click();
      await expect(page.locator('.message.assistant')).toContainText('Packaged reply.');
      await page.locator('#input').fill('Trigger the second request');
      await page.locator('#send').click();
      await expect.poll(() => child.exitCode).toBe(1);
    } finally { child.kill(); await browser.close(); }
  } finally {
    if (providerCreated) await rm(provider);
    if (settingsCreated) await rm(settings);
  }
});
