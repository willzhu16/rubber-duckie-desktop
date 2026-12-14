import { expect, it } from 'vitest';
import { createPreviewBuffer } from '../src/preview-buffer';

it('retains recent samples in chronological order across wraparound', () => {
  const buffer = createPreviewBuffer(5);
  buffer.append(Float32Array.of(1, 2, 3));
  expect([...buffer.snapshot()]).toEqual([1, 2, 3]);
  buffer.append(Float32Array.of(4, 5, 6));
  expect([...buffer.snapshot()]).toEqual([2, 3, 4, 5, 6]);
  buffer.append(Float32Array.of(7, 8));
  expect([...buffer.snapshot()]).toEqual([4, 5, 6, 7, 8]);
});

it('bounds oversized chunks and does not mutate an in-flight snapshot', () => {
  const buffer = createPreviewBuffer(3);
  buffer.append(Float32Array.of(1, 2)); const snapshot = buffer.snapshot();
  buffer.append(Float32Array.of(3, 4, 5, 6, 7));
  expect([...buffer.snapshot()]).toEqual([5, 6, 7]);
  expect([...snapshot]).toEqual([1, 2]);
});
