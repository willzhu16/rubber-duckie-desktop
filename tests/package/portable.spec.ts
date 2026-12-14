import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve, sep } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

async function packageDirectory() {
  expect((await stat('artifacts/package-latest.json')).size).toBeLessThan(4096);
  const { directory } = JSON.parse(await readFile('artifacts/package-latest.json', 'utf8')) as { directory: string };
  expect(resolve(directory).startsWith(resolve('artifacts/packages') + sep)).toBe(true);
  return directory;
}

function packageEnvironment() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) =>
    value !== undefined && !key.toUpperCase().startsWith('DUCKIE_')
    && !['PATH', 'NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key.toUpperCase()))) as Record<string, string>;
  env.DUCKIE_DESKTOP_TEST = '1';
  // Engine binaries and development Node are intentionally unavailable to the packaged app.
  env.PATH = join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  return env;
}

function launchPackage(directory: string) {
  const args = process.env.CI ? ['--use-angle=swiftshader'] : [];
  return electron.launch({ executablePath: join(directory, 'Rubber Duckie.exe'), args,
    cwd: directory, env: packageEnvironment() });
}

test('portable build boots its own gateway without source checkout or installed Node', async () => {
  const directory = await packageDirectory();
  expect(await readFile(join(directory, 'CHARACTER-LICENSE.txt'), 'utf8')).toBe(await readFile('CHARACTER-LICENSE.txt', 'utf8'));
  for (const excluded of ['.env', 'resources/app/node_modules', 'resources/app/tests', 'resources/app/.git']) {
    await expect(stat(join(directory, excluded))).rejects.toThrow();
  }
  const app = await launchPackage(directory);
  let origin = '';
  try {
    expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
    const page = await app.firstWindow(); await page.waitForURL('http://127.0.0.1:*/');
    origin = new URL(page.url()).origin;
    await expect(page.locator('#character canvas')).toBeVisible({ timeout: 15000 });
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#setup')).toContainText('setup needed');
    await expect(page.locator('#send')).toBeDisabled();
    expect((await page.request.get(origin + '/src/main.ts')).status()).toBe(404);
    expect(await app.evaluate(({ app }) => app.getAppPath())).toBe(join(directory, 'resources/app'));
  } finally { await app.close(); }
  await expect.poll(async () => {
    try { await fetch(origin, { signal: AbortSignal.timeout(500) }); return true; } catch { return false; }
  }).toBe(false);
});

test('portable build loads settings beside the executable and runs a configured provider', async () => {
  const directory = await packageDirectory();
  const provider = join(directory, 'package-provider.mjs'), settings = join(directory, '.env');
  let providerCreated = false, settingsCreated = false;
  let app: Awaited<ReturnType<typeof launchPackage>> | undefined;
  try {
    await copyFile('tests/fixtures/package-provider.mjs', provider, constants.COPYFILE_EXCL);
    providerCreated = true;
    await writeFile(settings, `DUCKIE_PROVIDERS_MODULE=${provider.replaceAll('\\', '/')}\n`, { flag: 'wx' });
    settingsCreated = true;
    app = await launchPackage(directory);
    const page = await app.firstWindow();
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#send')).toBeEnabled();
    await page.locator('#input').fill('A packaged conversation');
    await page.locator('#send').click();
    await expect(page.locator('.message.assistant')).toHaveText('DuckiePackaged reply.');
  } finally {
    try { await app?.close(); }
    finally {
      if (providerCreated) await rm(provider);
      if (settingsCreated) await rm(settings);
    }
  }
});

test('portable build refuses startup when its process guardian is missing', async () => {
  const directory = await packageDirectory();
  const guardian = join(directory, 'resources/app/desktop/bin/duckie-process-job.exe');
  const backup = guardian + '.' + randomUUID() + '.test-backup';
  await rename(guardian, backup);
  try {
    const child = spawn(join(directory, 'Rubber Duckie.exe'), [], {
      cwd: directory, env: packageEnvironment(), windowsHide: true, timeout: 25000, stdio: ['ignore', 'ignore', 'pipe'],
    });
    let diagnostics = '';
    child.stderr.on('data', (chunk: Buffer) => { diagnostics = (diagnostics + chunk.toString()).slice(-4000); });
    const [code, signal] = await once(child, 'close');
    expect(signal).toBeNull();
    expect(code).toBe(1);
    expect(diagnostics).toContain('Duckie could not start its protected local gateway.');
  } finally { await rename(backup, guardian); }
});
