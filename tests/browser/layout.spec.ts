import { test, expect } from '@playwright/test';

test('layout: settings and conversation controls remain reachable', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.locator('#duckie-toggle').click();
  await expect(page.locator('#input')).toBeFocused();
  await expect(page.locator('#character canvas')).toBeVisible();
  const pet = await page.locator('#duckie-toggle').boundingBox();
  const chat = await page.locator('#conversation-panel').boundingBox();
  expect(pet!.y + pet!.height).toBeLessThanOrEqual(chat!.y);
  await expect(page.locator('#mode')).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('conversation.png') });
  await page.locator('summary').click();
  await expect(page.locator('#mode')).toBeVisible();
  await page.locator('#preview-voice').scrollIntoViewIfNeeded();
  await expect(page.locator('#preview-voice')).toBeInViewport();
  await expect(page.locator('summary')).toBeInViewport();
  await expect(page.locator('#talk')).toBeInViewport();
  await expect(page.locator('#send')).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('settings.png') });
  await page.locator('#voice').uncheck();
  await page.locator('summary').click();
  await page.locator('#input').fill('Help me think through a small bug.');
  await page.locator('#send').click();
  await expect(page.locator('.message.assistant')).toContainText('What did you expect');
  await page.screenshot({ path: testInfo.outputPath('reply.png') });
});

test('layout: a short window keeps the composer inside the panel', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/');
  await page.locator('#duckie-toggle').click();
  await page.locator('summary').click();
  const panel = await page.locator('#conversation-panel').boundingBox();
  const send = await page.locator('#send').boundingBox();
  expect(send!.y + send!.height).toBeLessThan(panel!.y + panel!.height);
  await expect(page.locator('#send')).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('short-window.png') });
});
