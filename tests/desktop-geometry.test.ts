import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const { fitWindow } = createRequire(import.meta.url)('../desktop/geometry.cjs');
it('sizes the window for the pet while retaining readable expanded chat width', () => {
  const bounds = { x: 100, y: 20, width: 204, height: 164 };
  const area = { x: 0, y: 0, width: 1280, height: 900 };
  expect(fitWindow(bounds, area, false, .6)).toMatchObject({ width: 132, height: 108 });
  expect(fitWindow(bounds, area, false, 1.8)).toMatchObject({ width: 348, height: 276 });
  expect(fitWindow(bounds, area, true, .6)).toMatchObject({ width: 374, height: 638 });
  expect(fitWindow(bounds, area, true, 1.8)).toMatchObject({ width: 374, height: 806 });
  expect(fitWindow(bounds, area, true, 1.2).height).toBe(722);
  expect(fitWindow(bounds, { ...area, height: 720 }, true, 1.2).height).toBe(720);
});
it('expands below the pet without moving its top-right anchor when there is room', () => {
  const collapsed = { x: 1056, y: 100, width: 204, height: 164 };
  const area = { x: 0, y: 0, width: 1280, height: 850 };
  const expanded = fitWindow(collapsed, area, true);
  expect(expanded).toEqual({ x: 886, y: 100, width: 374, height: 694 });
  expect(fitWindow(expanded, area, false)).toEqual(collapsed);
});
it('keeps expanded controls inside short or negatively positioned displays', () => {
  expect(fitWindow({ x: -800, y: -200, width: 204, height: 164 },
    { x: -1280, y: 0, width: 1280, height: 600 }, true))
    .toEqual({ x: -970, y: 0, width: 374, height: 600 });
});
