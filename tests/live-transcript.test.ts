import { expect, it, vi } from 'vitest';
import { createLiveTranscript } from '../src/live-transcript';

it('finishes the active preview without aborting it or sending queued snapshots', async () => {
  let release!: (result: { text: string }) => void;
  let signal!: AbortSignal;
  const changed = vi.fn();
  const transcribe = vi.fn((_wav: ArrayBuffer, active: AbortSignal) => {
    signal = active;
    return new Promise<{ text: string }>((resolve) => { release = resolve; });
  });
  const live = createLiveTranscript({ transcribe, changed, failed: vi.fn() });
  live.offer(new ArrayBuffer(1)); live.offer(new ArrayBuffer(2));
  const finished = vi.fn(); const waiting = live.finish().then(finished);
  live.offer(new ArrayBuffer(3));
  await Promise.resolve();
  expect(finished).not.toHaveBeenCalled(); expect(signal.aborted).toBe(false);
  release({ text: 'Preview' }); await waiting;
  expect(transcribe).toHaveBeenCalledOnce(); expect(changed).not.toHaveBeenCalled();
});

it('still aborts the preview when Cancel interrupts Finish', async () => {
  let signal!: AbortSignal;
  const failed = vi.fn();
  const live = createLiveTranscript({ changed: vi.fn(), failed,
    transcribe(_wav, active) {
      signal = active;
      return new Promise((_resolve, reject) => active.addEventListener('abort',
        () => reject(active.reason), { once: true }));
    },
  });
  live.offer(new ArrayBuffer(1)); const waiting = live.finish(); live.stop();
  await waiting;
  expect(signal.aborted).toBe(true); expect(failed).not.toHaveBeenCalled();
});

it('shows provisional text before capture ends and coalesces queued audio', async () => {
  const pending: ((result: { text: string }) => void)[] = [];
  const transcribe = vi.fn((_wav: ArrayBuffer, _signal: AbortSignal) =>
    new Promise<{ text: string }>((resolve) => pending.push(resolve)));
  const changed = vi.fn();
  const live = createLiveTranscript({ transcribe, changed, failed: vi.fn() });
  const first = new ArrayBuffer(1), latest = new ArrayBuffer(3);
  live.offer(first); live.offer(new ArrayBuffer(2)); live.offer(latest);
  expect(transcribe).toHaveBeenCalledTimes(1);
  pending[0]({ text: 'An idea' });
  await vi.waitFor(() => expect(transcribe).toHaveBeenCalledTimes(2));
  expect(changed).toHaveBeenCalledWith('An idea');
  expect(transcribe.mock.calls[1][0]).toBe(latest);
  pending[1]({ text: 'An idea becomes clearer' });
  await vi.waitFor(() => expect(changed).toHaveBeenCalledWith('An idea becomes clearer'));
  live.stop();
});

it('discards late previews after Stop and never sends queued audio', async () => {
  let finish!: (result: { text: string }) => void;
  let signal!: AbortSignal;
  const changed = vi.fn();
  const transcribe = vi.fn((_wav: ArrayBuffer, active: AbortSignal) => {
    signal = active;
    return new Promise<{ text: string }>((resolve) => { finish = resolve; });
  });
  const live = createLiveTranscript({ transcribe, changed, failed: vi.fn() });
  live.offer(new ArrayBuffer(1)); live.offer(new ArrayBuffer(2)); live.stop();
  finish({ text: 'Stale' }); await Promise.resolve();
  expect(signal.aborted).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  expect(transcribe).toHaveBeenCalledOnce();
});

it('reports a preview failure once and leaves final transcription to the caller', async () => {
  const failed = vi.fn();
  const transcribe = vi.fn(async () => { throw new Error('Unavailable'); });
  const live = createLiveTranscript({ transcribe, failed, changed: vi.fn() });
  live.offer(new ArrayBuffer(1));
  await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
  live.offer(new ArrayBuffer(2));
  expect(transcribe).toHaveBeenCalledOnce();
});
