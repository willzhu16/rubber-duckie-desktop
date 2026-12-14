import { test, expect } from '@playwright/test';

test('Finish waits for a slow preview before sending the final recording', async ({ page }) => {
  let release!: () => void;
  let requests = 0;
  await page.route('**/api/transcriptions', async (route) => {
    requests += 1;
    if (requests === 1) await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      data: { text: 'Preserved recording' }, error: null, requestId: 'fixture',
    }) }).catch(() => {}); // Cancel may close the intercepted request.
  });
  await page.goto('/'); await page.locator('#duckie-toggle').click();
  await page.locator('#record').click();
  await expect.poll(() => requests).toBe(1);
  await page.locator('#record').click();
  try {
    await expect(page.locator('#status')).toContainText('Transcribing locally');
    await page.waitForTimeout(2200); // Exceed the gateway's cancelled-operation handoff window.
    expect(requests).toBe(1);
  } finally { release(); }
  await expect(page.locator('#input')).toHaveValue('Preserved recording');
  expect(requests).toBe(2);
  await expect(page.locator('#error')).toBeEmpty();
});

test('heartbeat cannot unlock the composer while Finish waits for a preview', async ({ page }) => {
  test.setTimeout(45000); // Includes cold renderer startup and the real ten-second heartbeat.
  let release!: () => void;
  let requests = 0;
  await page.route('**/api/transcriptions', async (route) => {
    requests += 1;
    await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      data: { text: 'Late preview' }, error: null, requestId: 'fixture',
    }) }).catch(() => {}); // Cancel closes the intercepted request.
  });
  await page.goto('/'); await page.locator('#duckie-toggle').click();
  await page.locator('#input').fill('Keep this draft');
  await page.locator('#record').click();
  await expect.poll(() => requests).toBe(1);
  await page.locator('#record').click();
  try {
    await expect(page.locator('#status')).toContainText('Transcribing locally');
    await page.waitForResponse('**/api/heartbeat');
    await expect(page.locator('#send')).toBeDisabled();
    await expect(page.locator('#record')).toBeDisabled();
    await expect(page.locator('#talk')).toBeDisabled();
    await page.locator('#cancel').click();
  } finally { release(); }
  await expect(page.locator('#record')).toHaveText('Record');
  await expect(page.locator('#input')).toHaveValue('Keep this draft');
  expect(requests).toBe(1);
});

test('an unavailable audio worklet reports its fallback and still transcribes the final recording', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const Original = AudioContext;
    window.AudioContext = class extends Original {
      constructor() {
        super();
        this.audioWorklet.addModule = async () => { throw new Error('Worklet unavailable'); };
      }
    };
  });
  await page.locator('#duckie-toggle').click(); await page.locator('#record').click();
  await expect(page.locator('#live-transcript-text')).toContainText('Live preview unavailable');
  await expect(page.locator('#record')).toHaveText('Finish');
  await page.waitForTimeout(250); // Let the real MediaRecorder produce an encoded frame.
  await page.locator('#record').click();
  await expect(page.locator('#input')).toHaveValue('A synthetic recorded thought.');
  await expect(page.locator('#error')).toBeEmpty();
});

test('Duckie speaks a long opening phrase before its sentence finishes', async ({ page }) => {
  await page.goto('/'); await page.locator('#duckie-toggle').click();
  await page.locator('#input').fill('[unpunctuated]'); await page.locator('#send').click();
  await expect(page.locator('#status')).toContainText('Speaking');
  await expect(page.locator('.message.assistant')).not.toContainText('final step');
  await expect(page.locator('#messages')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.message.assistant')).toContainText('final step');
  await expect(page.locator('#status')).toContainText('Microphone off');
  await expect(page.locator('#error')).toBeEmpty();
});

test('layout: live words appear while the microphone is still recording, then become one editable draft',
  async ({ page }, testInfo) => {
    await page.goto('/');
    await page.locator('#duckie-toggle').click();
    await page.locator('#input').fill('My existing draft.');
    await page.locator('#record').click();
    await expect(page.locator('#live-transcript-text')).toHaveText('A synthetic recorded thought.');
    await expect(page.locator('#record')).toHaveText('Finish');
    await expect(page.locator('#input')).toHaveValue('My existing draft.');
    await expect(page.locator('.message.user')).toHaveCount(0);
    await expect(page.locator('#cancel')).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('live-transcription.png') });
    await page.locator('#record').click();
    await expect(page.locator('#live-transcript')).toBeHidden();
    await expect(page.locator('#input')).toHaveValue('My existing draft.\nA synthetic recorded thought.');
    await expect(page.locator('#error')).toBeEmpty();
  });

test('cancels live transcription without replacing a draft with a late preview', async ({ page }) => {
  let release!: () => void;
  let requested = false;
  await page.route('**/api/transcriptions', async (route) => {
    requested = true;
    await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      data: { text: 'A late preview' }, error: null, requestId: 'fixture',
    }) }).catch(() => {}); // A cancelled browser request may already be closed.
  });
  await page.goto('/'); await page.locator('#duckie-toggle').click();
  await page.locator('#input').fill('Keep this draft');
  await page.locator('#record').click();
  await expect.poll(() => requested).toBe(true);
  await page.locator('#cancel').click(); release();
  await expect(page.locator('#live-transcript')).toBeHidden();
  await expect(page.locator('#input')).toHaveValue('Keep this draft');
  await expect(page.locator('#record')).toHaveText('Record');
  await expect(page.locator('.message')).toHaveCount(0);
});
