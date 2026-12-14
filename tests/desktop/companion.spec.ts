import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { _electron as electron, test, expect } from '@playwright/test';
import { verifyPushToTalk } from '../fixtures/push-to-talk';

async function launchDesktop() {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  delete env.ELECTRON_RUN_AS_NODE;
  env.DUCKIE_DESKTOP_TEST = '1';
  const args = ['desktop/main.cjs', '--use-fake-device-for-media-stream'];
  if (process.env.CI) args.push('--use-angle=swiftshader');
  return electron.launch({ args, env });
}

test('Electron push to talk sends a collapsed voice turn and preserves the draft', async () => {
  test.slow();
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow();
    const native = await app.browserWindow(page);
    await verifyPushToTalk(page, (action) => native.evaluate((win, name) => {
      win.webContents.send('duckie:shortcut', name);
    }, action));
  } finally { await app.close(); }
});

test('wheel resizing changes the pet without zooming chat or turning a held resize into a click', async () => {
  test.slow();
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow(); await page.locator('#character canvas').waitFor();
    const native = await app.browserWindow(page);
    await page.locator('#duckie-toggle').hover(); await page.mouse.down();
    await page.mouse.wheel(0, -100); await page.mouse.up();
    await expect(page.locator('#conversation-panel')).toBeHidden();
    await expect.poll(() => native.evaluate((win) => win.getBounds().width)).toBe(222);
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#conversation-panel')).toBeVisible();
    const font = await page.locator('#input').evaluate((node) => getComputedStyle(node).fontSize);
    const bounds = await native.evaluate((win) => win.getBounds());
    const workHeight = await app.evaluate(({ screen }, rect) => screen.getDisplayMatching(rect).workArea.height, bounds);
    await page.locator('#duckie-toggle').hover(); await page.mouse.wheel(0, -100);
    await expect.poll(() => native.evaluate((win) => win.getBounds().height)).toBe(Math.min(722, workHeight));
    expect(await page.locator('#input').evaluate((node) => getComputedStyle(node).fontSize)).toBe(font);
    await page.locator('#close-panel').click();
    await expect.poll(() => native.evaluate((win) => win.getBounds().width)).toBe(240);
    await page.locator('#duckie-toggle').hover(); await page.mouse.wheel(0, 100);
    await expect.poll(() => native.evaluate((win) => win.getBounds().width)).toBe(222);
  } finally { await app.close(); }
});

test('native startup saves bounded window-state evidence', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow(); await page.locator('#character canvas').waitFor();
    const profile = await app.evaluate(({ app }) => app.getPath('userData'));
    const file = join(profile, 'diagnostics/window-startup.json');
    await expect.poll(async () => {
      try {
        if ((await stat(file)).size > 4096) return false;
        const state = JSON.parse(await readFile(file, 'utf8'));
        return typeof state.topmost === 'boolean' && typeof state.idle === 'string'
          && state.bounds.width === 204 && state.visible === true;
      } catch { return false; }
    }).toBe(true);
  } finally { await app.close(); }
});

test('repeated conversations return to an idle reusable desktop pet', async () => {
  test.slow();
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow(); await page.locator('#character canvas').waitFor();
    for (let turn = 0; turn < 10; turn++) {
      await page.locator('#duckie-toggle').click();
      await page.locator('#input').fill(`Repeated session ${turn}`);
      await expect(page.locator('#send')).toBeEnabled();
      await page.locator('#send').press('Enter');
      await expect(page.locator('.message.assistant').last()).toContainText('What did you expect');
      await expect(page.locator('#cancel')).toBeHidden();
      await expect(page.locator('#error')).toBeEmpty();
      await page.locator('#clear').press('Enter');
      await expect(page.locator('.message')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('#conversation-panel')).toBeHidden();
    }
  } finally { await app.close(); }
});

test('Quit Duckie exits the desktop and releases the gateway', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow();
    await page.locator('#duckie-toggle').click();
    const origin = new URL(page.url()).origin;
    const host = app.process();
    await page.getByRole('button', { name: 'Quit Duckie' }).click();
    await expect.poll(() => host.exitCode).toBe(0);
    await expect.poll(() => fetch(origin, { signal: AbortSignal.timeout(500) })
      .then(() => false, () => true)).toBe(true);
  } finally { await app.close().catch(() => {}); }
});

test('hard desktop-host termination closes its isolated gateway', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow();
    await page.waitForURL('http://127.0.0.1:*/');
    const origin = new URL(page.url()).origin;
    expect((await fetch(origin)).ok).toBe(true);
    const host = await app.evaluate(() => process.pid);
    process.kill(host, 'SIGKILL');
    await expect.poll(async () => {
      try { await fetch(origin, { signal: AbortSignal.timeout(500) }); return true; }
      catch { return false; }
    }, { timeout: 5000 }).toBe(false);
  } finally { await app.close().catch(() => {}); }
});

for (const interruption of ['suspend', 'lock-screen'] as const) {
  test(`native ${interruption} releases capture and resume waits for a fresh click`, async () => {
    const app = await launchDesktop();
    try {
      const page = await app.firstWindow();
      await page.locator('#character canvas').waitFor();
      await page.evaluate(() => {
        const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (options) => {
          const stream = await acquire(options); Object.assign(window, { captured: stream }); return stream;
        };
      });
      await page.locator('#duckie-toggle').click(); await page.locator('#talk').click();
      await expect(page.locator('#status')).toContainText('Listening');
      await app.evaluate(({ powerMonitor }, event) => { powerMonitor.emit(event); }, interruption);
      await expect(page.locator('#talk')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#status')).toContainText('Session interrupted');
      await expect.poll(() => page.evaluate(() =>
        (window as unknown as { captured: MediaStream }).captured.getTracks()
          .every((track) => track.readyState === 'ended'))).toBe(true);
      await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
      await expect(page.locator('#talk')).toHaveAttribute('aria-pressed', 'false');
      await page.locator('#record').click();
      await expect(page.locator('#record')).toHaveText('Finish');
      await page.locator('#cancel').click();
    } finally { await app.close(); }
  });
}

test('native companion is transparent, expands from a small pet, and owns its gateway lifetime', async ({}, testInfo) => {
  const app = await launchDesktop();
  let origin = '';
  try {
    const page = await app.firstWindow();
    await page.waitForURL('http://127.0.0.1:*/'); origin = new URL(page.url()).origin;
    expect((await page.request.get(origin + '/@vite/client')).status()).toBe(404);
    expect((await page.request.get(origin + '/src/main.ts')).status()).toBe(404);
    await expect(page.locator('#character canvas')).toBeVisible();
    await expect(page.locator('#conversation-panel')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    expect(await page.evaluate(() => typeof Reflect.get(window, 'require'))).toBe('undefined');
    const native = await app.browserWindow(page);
    const state = await native.evaluate((win) => ({ top: win.isAlwaysOnTop(), bounds: win.getBounds(),
      visible: win.isVisible(), focusable: win.isFocusable() }));
    if (!state.top) await testInfo.attach('native-window-state', { contentType: 'application/json',
      body: JSON.stringify({ ...state, idle: await app.evaluate(({ powerMonitor }) =>
        powerMonitor.getSystemIdleState(60)) }) });
    expect(state)
      .toMatchObject({ top: true, bounds: { width: 204, height: 164 } });
    await page.screenshot({ path: testInfo.outputPath('pet.png'), omitBackground: true });
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#conversation-panel')).toBeVisible();
    await expect.poll(() => native.evaluate((win) => win.getBounds().width)).toBe(374);
    await expect(page.locator('#input')).toBeFocused();
    expect(await native.evaluate((win) => win.isAlwaysOnTop())).toBe(true);
    await page.locator('#input').fill('A thought from my IDE'); await page.locator('#send').click();
    await expect(page.locator('.message.assistant')).toContainText('What did you expect');
    await page.screenshot({ path: testInfo.outputPath('conversation.png'), omitBackground: true });
    await page.locator('#close-panel').click();
    await expect.poll(() => native.evaluate((win) => win.getBounds().height)).toBe(164);
    await expect(page.locator('#conversation-panel')).toBeHidden();
    expect(await native.evaluate((win) => win.isAlwaysOnTop())).toBe(true);
  } finally { await app.close(); }
  await expect.poll(async () => {
    try { await fetch(origin, { signal: AbortSignal.timeout(1000) }); return true; } catch { return false; }
  }).toBe(false);
});

test('pinning can be disabled and restored without depending on taskbar stacking', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow(); await page.locator('#character canvas').waitFor();
    const states = await app.evaluate(({ BrowserWindow }) => {
      const load = process.getBuiltinModule('module').createRequire(process.cwd() + '/package.json');
      const { setCompanionOnTop } = load('./desktop/window.cjs');
      const win = BrowserWindow.getAllWindows()[0];
      const states: boolean[] = [];
      for (const enabled of [false, true, false, true]) {
        setCompanionOnTop(win, enabled); states.push(win.isAlwaysOnTop());
      }
      return states;
    });
    expect(states).toEqual([false, true, false, true]);
  } finally { await app.close(); }
});

test('native microphone permission allows audio previews and rejects camera access', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#character canvas')).toBeVisible();
    await page.locator('#duckie-toggle').click();
    await page.locator('#record').click();
    await expect(page.locator('#live-transcript-text')).toHaveText('A synthetic recorded thought.');
    await page.locator('#record').click();
    await expect(page.locator('#input')).toHaveValue('A synthetic recorded thought.');
    expect(await page.evaluate(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((track) => track.stop()); return 'allowed';
      } catch (error) { return (error as Error).name; }
    })).toBe('NotAllowedError');
    await expect(page.locator('#error')).toBeEmpty();
  } finally { await app.close(); }
});

test('only the expanded conversation accepts keyboard focus', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#character canvas')).toBeVisible();
    const native = await app.browserWindow(page);
    expect(await native.evaluate((win) => win.isFocusable())).toBe(false);
    await page.locator('#duckie-toggle').click();
    await expect.poll(() => native.evaluate((win) => win.isFocusable())).toBe(true);
    await expect(page.locator('#input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#conversation-panel')).toBeHidden();
    await expect.poll(() => native.evaluate((win) => win.isFocusable())).toBe(false);
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#input')).toBeFocused();
  } finally { await app.close(); }
});

test('drag gestures do not open chat and the next click still works', async () => {
  const app = await launchDesktop();
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#character canvas')).toBeVisible();
    const pet = await page.locator('#duckie-toggle').boundingBox();
    await page.mouse.move(pet!.x + 60, pet!.y + 60);
    await page.mouse.down();
    await page.mouse.move(pet!.x + 80, pet!.y + 60, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator('#conversation-panel')).toBeHidden();
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#conversation-panel')).toBeVisible();
  } finally { await app.close(); }
});
