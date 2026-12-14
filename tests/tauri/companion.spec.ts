import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { verifyPushToTalk } from '../fixtures/push-to-talk';
import { connectWebview, webviewArguments } from '../fixtures/webview';

async function control(page: Page, action: string) {
  return page.evaluate((action) => (window as unknown as {
    __TAURI_INTERNALS__: { invoke(command: string, args: { action: string }): Promise<void> };
  }).__TAURI_INTERNALS__.invoke('test_control', { action }), action);
}

async function launch() {
  const child = spawn(resolve('src-tauri/target/debug/rubber-duckie-tauri.exe'), [], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
      DUCKIE_TAURI_TEST: '1', DUCKIE_PROVIDERS_MODULE: resolve('tests/browser/providers.ts'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: webviewArguments + ' --use-fake-device-for-media-stream' },
  });
  return connectWebview(child, resolve('artifacts', `tauri-test-${child.pid}`));
}

test('Tauri push to talk sends a collapsed voice turn and preserves the draft', async () => {
  test.slow();
  const { child, browser, page } = await launch();
  try {
    await verifyPushToTalk(page, (action) => page.evaluate((name) => {
      window.dispatchEvent(new Event('duckie-' + name));
    }, action));
  } finally { child.kill(); await browser.close(); }
});

test('Tauri expands, resizes, streams replies and releases its gateway after host termination', async () => {
  const { child, browser, page } = await launch();
  const origin = new URL(page.url()).origin;
  try {
    const snapshot = () => page.evaluate(() => (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string): Promise<{ width: number; topmost: boolean }> };
    }).__TAURI_INTERNALS__.invoke('snapshot'));
    expect(await snapshot()).toMatchObject({ width: 204, topmost: true });
    await page.locator('#duckie-toggle').click();
    await expect(page.locator('#conversation-panel')).toBeVisible();
    await expect.poll(async () => (await snapshot()).width).toBe(374);
    await page.locator('#input').fill('Check a Tauri conversation.'); await page.locator('#send').click();
    await expect(page.locator('.message.assistant')).toContainText('What did you expect');
    const microphone = await page.evaluate(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const live = stream.getAudioTracks().some((track) => track.readyState === 'live');
      stream.getTracks().forEach((track) => track.stop());
      return live;
    });
    expect(microphone).toBe(true);
    expect(await page.evaluate(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((track) => track.stop()); return 'allowed';
      } catch (error) { return (error as DOMException).name; }
    })).toBe('NotAllowedError');
    await page.locator('#input').fill('[phrases]'); await page.locator('#send').click();
    await expect(page.locator('.message.assistant').last()).toContainText('first sentence');
    await page.locator('#close-panel').click();
    await expect(page.locator('#conversation-panel')).toBeHidden();
    await expect.poll(async () => (await snapshot()).width).toBe(204);
    await expect(page.locator('.message.assistant').last()).toContainText('final sentence');
    await expect(page.locator('#duckie-toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.locator('#duckie-toggle').hover(); await page.mouse.wheel(0, -100);
    await expect.poll(async () => (await snapshot()).width).toBe(222);
  } finally {
    child.kill(); await browser.close();
    await expect.poll(() => fetch(origin, { signal: AbortSignal.timeout(500) }).then(() => false, () => true)).toBe(true);
  }
});

test.describe('Tauri session interruptions', () => {
  type CaptureWindow = typeof window & {
    captured: MediaStream;
    events: { clicks: number; captures: number; interruptions: number };
  };
  let session: Awaited<ReturnType<typeof launch>>;
  test.beforeAll(async () => {
    session = await launch();
    const { page } = session;
    await page.evaluate(() => {
      const events = { clicks: 0, captures: 0, interruptions: 0 };
      Object.assign(window, { events });
      document.querySelector('#talk')!.addEventListener('click', () => events.clicks++);
      window.addEventListener('duckie-interrupt', () => events.interruptions++);
      const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (options) => {
        events.captures++;
        const stream = await acquire(options);
        (window as CaptureWindow).captured = stream;
        return stream;
      };
    });
    await page.locator('#duckie-toggle').evaluate((button: HTMLButtonElement) => button.click());
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(374);
  });
  test.afterAll(async () => {
    if (!session) return;
    const { page, child, browser } = session;
    try {
      void control(page, 'quit').catch(() => {});
      await expect.poll(() => child.exitCode).toBe(0);
    } finally { child.kill(); await browser.close(); }
  });

  for (const interruption of ['suspend', 'resume', 'lock', 'unlock']) {
    test(`${interruption} releases capture and requires a fresh start`, async () => {
      const { page } = session;
      const captureEnded = () => page.evaluate(() =>
        (window as CaptureWindow).captured.getTracks().every((track) => track.readyState === 'ended'));
      await page.evaluate(() => Object.assign((window as CaptureWindow).events, {
        clicks: 0, captures: 0, interruptions: 0,
      }));
      await expect(page.locator('#talk')).toBeEnabled();
      await page.locator('#talk').evaluate((button: HTMLButtonElement) => button.click());
      await expect(page.locator('#status')).toContainText('Listening');
      await control(page, interruption);
      await expect(page.locator('#status')).toContainText('Session interrupted');
      await expect(page.locator('#talk')).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(captureEnded).toBe(true);
      await control(page, 'resume');
      await expect.poll(() => page.evaluate(() => (window as CaptureWindow).events))
        .toEqual({ clicks: 1, captures: 1, interruptions: 2 });
      await expect(page.locator('#talk')).toHaveAttribute('aria-pressed', 'false');
      await page.locator('#record').press('Enter');
      await expect(page.locator('#record')).toHaveText('Finish');
      await page.locator('#cancel').press('Enter');
      await expect(page.locator('#record')).toHaveText('Record');
      await expect.poll(captureEnded).toBe(true);
    });
  }
});

test('Tauri tray actions toggle pinning, bring the pet back and quit its gateway', async () => {
  const { child, browser, page } = await launch();
  const origin = new URL(page.url()).origin;
  try {
    const pinned = () => page.evaluate(async () => (await (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string): Promise<{ topmost: boolean }> };
    }).__TAURI_INTERNALS__.invoke('snapshot')).topmost);
    await control(page, 'pin'); expect(await pinned()).toBe(false);
    await control(page, 'bring'); expect(await pinned()).toBe(false);
    await control(page, 'pin'); expect(await pinned()).toBe(true);
    void control(page, 'quit').catch(() => {});
    await expect.poll(() => child.exitCode).toBe(0);
    await expect.poll(() => fetch(origin, { signal: AbortSignal.timeout(500) })
      .then(() => false, () => true)).toBe(true);
  } finally { child.kill(); await browser.close(); }
});
