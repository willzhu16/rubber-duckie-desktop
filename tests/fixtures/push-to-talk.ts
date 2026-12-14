import { expect, type Page } from '@playwright/test';

export async function verifyPushToTalk(page: Page, signal: (action: 'press' | 'release') => Promise<void>) {
  await page.locator('#duckie-toggle').click();
  await expect(page.locator('#talk')).toBeEnabled();
  await page.locator('#input').evaluate((input: HTMLTextAreaElement) => {
    input.blur();
    input.value = 'Unsent draft';
  });
  await page.locator('.preferences summary').click();
  const option = page.locator('#push-enabled');
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(option).toBeEnabled();
  await expect(option).toBeChecked();
  await page.locator('.preferences summary').click();
  await page.locator('#close-panel').click();
  const hint = page.locator('#duckie-hint');
  await signal('press');
  await expect(hint).toContainText('Mic on');
  await page.locator('#duckie-toggle').click();
  await signal('release');
  await expect(page.locator('.message')).toHaveCount(0);
  await expect(page.locator('#conversation-panel')).toBeHidden();
  await signal('press');
  await expect(hint).toContainText('Mic on');
  await signal('press');
  await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
  const [transcription] = await Promise.all([
    page.waitForResponse('**/api/transcriptions'),
    signal('release').then(() => signal('release')),
  ]);
  expect(transcription.ok()).toBe(true);
  await expect(page.locator('.message.user')).toHaveCount(1);
  await expect(page.locator('.message.user')).toContainText('A synthetic recorded thought.');
  await expect(page.locator('.message.assistant')).toContainText('What did you expect');
  await expect(page.locator('#conversation-panel')).toBeHidden();
  await expect(page.locator('#input')).toHaveValue('Unsent draft');
  await page.locator('#duckie-toggle').click();
  await page.locator('.preferences summary').click();
  await option.uncheck();
  await expect(option).toBeEnabled();
  await signal('press');
  await expect(page.locator('#duckie-toggle')).not.toHaveAttribute('data-push', '');
}
