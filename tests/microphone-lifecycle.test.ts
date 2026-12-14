import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMicrophone } from '../src/microphone';

function fixture(decode?: () => Promise<{ samples: Float32Array; sampleRate: number }>,
  preview?: NonNullable<Parameters<typeof createMicrophone>[0]>['preview'],
  monitor?: NonNullable<Parameters<typeof createMicrophone>[0]>['monitor']) {
  const records: { state: string; stops: number; onstop?: () => void; onerror?: () => void;
    ondataavailable?: (event: { data: Blob }) => void; start(): void; stop(): void }[] = [];
  let released = 0;
  const tracks: { readyState: string; onended: (() => void) | null; stop(): void }[] = [];
  const microphone = createMicrophone({
    preview, monitor,
    acquire: async () => {
      const track = { readyState: 'live', onended: null,
        stop() { released += 1; this.readyState = 'ended'; } };
      tracks.push(track);
      return { getTracks: () => [track] } as unknown as MediaStream;
    },
    recorder: () => {
      const recorder = { state: 'inactive', stops: 0,
        start() { this.state = 'recording'; }, stop() { this.state = 'inactive'; this.stops += 1; } };
      records.push(recorder); return recorder as unknown as MediaRecorder;
    },
    decode: decode ?? (async () => ({ samples: new Float32Array(100), sampleRate: 16000 })),
  });
  return { microphone, records, tracks, released: () => released };
}
afterEach(() => vi.useRealTimers());

describe('microphone lifetime and race boundaries', () => {
  it('rejects device loss even when recorder stop arrives before track ended', async () => {
    const test = fixture(); const pending = test.microphone.start();
    const failure = expect(pending).rejects.toThrow('Microphone disconnected');
    await vi.waitFor(() => expect(test.records).toHaveLength(1));
    test.tracks[0].readyState = 'ended'; test.records[0].state = 'inactive';
    test.records[0].onstop?.(); await failure;
    expect(test.tracks[0].onended).toBeNull();
  });
  it('ignores a queued track-ended callback from a cancelled recording', async () => {
    const test = fixture(); const first = test.microphone.start();
    const cancelled = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(test.records).toHaveLength(1));
    const ended = test.tracks[0].onended;
    const second = test.microphone.start(); await cancelled;
    await vi.waitFor(() => expect(test.records).toHaveLength(2));
    ended?.(); test.records[0].onstop?.();
    expect(test.records[1].state).toBe('recording');
    test.microphone.stop(); test.records[1].onstop?.();
    await expect(second).resolves.toBeInstanceOf(ArrayBuffer);
  });
  it('rejects a disconnected microphone immediately and allows a fresh recording', async () => {
    const decode = vi.fn(async () => ({ samples: new Float32Array(100), sampleRate: 16000 }));
    const test = fixture(decode); const pending = test.microphone.start();
    const failure = expect(pending).rejects.toThrow('Microphone disconnected');
    await vi.waitFor(() => expect(test.records).toHaveLength(1));
    test.tracks[0].readyState = 'ended'; test.tracks[0].onended?.();
    await failure;
    expect(decode).not.toHaveBeenCalled(); expect(test.records[0].stops).toBe(1);
    expect(test.tracks[0].onended).toBeNull();
    const next = test.microphone.start();
    await vi.waitFor(() => expect(test.records).toHaveLength(2));
    test.records[0].onstop?.();
    test.microphone.stop(); test.records[1].onstop?.();
    await expect(next).resolves.toBeInstanceOf(ArrayBuffer);
  });
  it('keeps recording beyond one minute and stops at five minutes', async () => {
    vi.useFakeTimers(); const test = fixture(); const pending = test.microphone.start();
    await Promise.resolve(); await vi.advanceTimersByTimeAsync(60000);
    expect(test.records[0].stops).toBe(0);
    await vi.advanceTimersByTimeAsync(239999);
    expect(test.records[0].stops).toBe(0);
    await vi.advanceTimersByTimeAsync(1); expect(test.records[0].stops).toBe(1);
    test.records[0].onstop?.(); await expect(pending).resolves.toBeInstanceOf(ArrayBuffer);
    expect(test.released()).toBeGreaterThan(0);
  });
  it('does not let an old stop event remove the next recording deadline', async () => {
    vi.useFakeTimers(); const test = fixture();
    const first = test.microphone.start(); const aborted = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(test.records).toHaveLength(1));
    const second = test.microphone.start();
    await vi.waitFor(() => expect(test.records).toHaveLength(2)); await aborted;
    test.records[0].onstop?.();
    await vi.advanceTimersByTimeAsync(300000);
    expect(test.records[1].stops).toBe(1);
    test.records[1].onstop?.(); await second;
  });
  it('rejects a late decode result after cancellation', async () => {
    let finish: (value: { samples: Float32Array; sampleRate: number }) => void = () => {};
    const test = fixture(() => new Promise((resolve) => { finish = resolve; }));
    const pending = test.microphone.start(); await vi.waitFor(() => expect(test.records).toHaveLength(1));
    test.microphone.stop(); test.records[0].onstop?.(); await Promise.resolve(); await Promise.resolve();
    test.microphone.cancel(); finish({ samples: new Float32Array(10), sampleRate: 16000 });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('releases tracks when the recorder raises an asynchronous error', async () => {
    const test = fixture(); const pending = test.microphone.start();
    await vi.waitFor(() => expect(test.records).toHaveLength(1));
    test.records[0].onerror?.(); await expect(pending).rejects.toThrow('recording failed');
    expect(test.released()).toBeGreaterThan(0); expect(test.records[0].stops).toBe(1);
  });
  it('keeps the microphone released when decoding fails', async () => {
    const test = fixture(async () => { throw new Error('Invalid audio'); });
    const pending = test.microphone.start(); await vi.waitFor(() => expect(test.records).toHaveLength(1));
    test.microphone.stop(); test.records[0].onstop?.();
    await expect(pending).rejects.toThrow('Invalid audio'); expect(test.released()).toBeGreaterThan(0);
  });
});

it('releases each preview and ignores callbacks from an older recording', async () => {
  const previews: { offer(wav: ArrayBuffer): void; fail?(): void; active: boolean }[] = [];
  const test = fixture(undefined, (_stream, offer, fail) => {
    const capture = { offer, fail, active: true }; previews.push(capture);
    return () => { capture.active = false; };
  });
  const partial = vi.fn(), previewFailed = vi.fn();
  const first = test.microphone.start({ partial, previewFailed });
  const cancelled = expect(first).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(previews).toHaveLength(1));
  previews[0].offer(new ArrayBuffer(1)); expect(partial).toHaveBeenCalledOnce();
  const second = test.microphone.start({ partial, previewFailed });
  await vi.waitFor(() => expect(previews).toHaveLength(2)); await cancelled;
  previews[0].offer(new ArrayBuffer(1)); previews[0].fail?.(); test.records[0].onstop?.();
  expect(partial).toHaveBeenCalledOnce(); expect(previewFailed).not.toHaveBeenCalled();
  expect(previews.map((capture) => capture.active)).toEqual([false, true]);
  test.microphone.stop(); test.records[1].onstop?.(); await second;
  expect(previews[1].active).toBe(false);
});

it('times out pending permission and releases a later grant without starting capture', async () => {
  vi.useFakeTimers(); let grant!: (stream: MediaStream) => void;
  let released = 0; let starts = 0;
  const microphone = createMicrophone({ acquire: () => new Promise((resolve) => { grant = resolve; }),
    recorder: () => { starts += 1; throw new Error('Must not record'); },
    decode: async () => { throw new Error('Must not decode'); } });
  const pending = expect(microphone.start()).rejects.toThrow('Microphone access did not complete');
  await vi.advanceTimersByTimeAsync(12000); await pending;
  grant({ getTracks: () => [{ stop() { released += 1; } }] } as unknown as MediaStream);
  await Promise.resolve(); expect(released).toBe(1); expect(starts).toBe(0);
});

it('cancels permission immediately without waiting for the browser to settle', async () => {
  const microphone = createMicrophone({ acquire: () => new Promise(() => {}),
    recorder: () => { throw new Error('Must not record'); }, decode: async () => { throw new Error('Must not decode'); } });
  const pending = microphone.start(); microphone.cancel();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

it('releases a grant cancelled between its resolution and capture startup', async () => {
  let stops = 0;
  const microphone = createMicrophone({ acquire: async () => ({
    getTracks: () => [{ stop() { stops += 1; } }],
  } as unknown as MediaStream), recorder() { throw new Error('Must not start'); },
  decode: async () => { throw new Error('Must not decode'); } });
  const pending = microphone.start(); await Promise.resolve(); microphone.cancel();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(stops).toBe(1);
});

it('does not decode silent automatic recordings and releases the analysis graph', async () => {
  let endpoint!: (reason: 'speech' | 'silence' | Error) => void; let released = 0; let stopped = 0;
  const microphone = createMicrophone({
    acquire: async () => ({ getTracks: () => [{ stop() { stopped += 1; } }] } as unknown as MediaStream),
    recorder: () => ({ state: 'recording', start() {}, stop() {} } as unknown as MediaRecorder),
    decode: async () => { throw new Error('Silence must not be decoded'); },
    monitor(_stream, finish) { endpoint = finish; return () => { released += 1; }; },
  });
  const pending = microphone.start({ automatic: true });
  await vi.waitFor(() => expect(endpoint).toBeDefined()); endpoint('silence');
  await expect(pending).rejects.toMatchObject({ name: 'NoSpeechError' });
  expect(released).toBe(1); expect(stopped).toBe(1);
});

it('uses the preview for Talk and ignores delayed endpoints from a cancelled turn', async () => {
  const endpoints: ((reason: 'speech' | 'silence') => void)[] = [];
  const fallback = vi.fn(() => () => {});
  const test = fixture(undefined, (_stream, _offer, _fail, endpoint) => {
    endpoints.push(endpoint!);
    return () => {};
  }, fallback);
  const options = { automatic: true, partial: vi.fn() };
  const first = test.microphone.start(options);
  const cancelled = expect(first).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(endpoints).toHaveLength(1));
  const next = test.microphone.start(options);
  await cancelled;
  await vi.waitFor(() => expect(endpoints).toHaveLength(2));
  endpoints[0]('speech');
  expect(test.records[1].state).toBe('recording');
  endpoints[1]('speech');
  expect(test.records[1].stops).toBe(1);
  test.records[1].onstop?.();
  await expect(next).resolves.toBeInstanceOf(ArrayBuffer);
  expect(fallback).not.toHaveBeenCalled();
});

it('falls back to a single voice monitor if the worklet fails during Talk', async () => {
  let fail!: () => void;
  let finish!: (reason: 'speech' | 'silence' | Error) => void;
  const release = vi.fn();
  const monitor = vi.fn((_stream: MediaStream, endpoint: typeof finish) => { finish = endpoint; return release; });
  const test = fixture(undefined, (_stream, _offer, failed) => { fail = failed!; return () => {}; }, monitor);
  const pending = test.microphone.start({ automatic: true, partial: vi.fn() });
  await vi.waitFor(() => expect(fail).toBeDefined());
  expect(monitor).not.toHaveBeenCalled();
  fail(); fail();
  expect(monitor).toHaveBeenCalledOnce();
  finish('speech');
  test.records[0].onstop?.();
  await expect(pending).resolves.toBeInstanceOf(ArrayBuffer);
  expect(release).toHaveBeenCalledOnce();
});

it('reports an empty recording as no speech instead of sending a zero-length clip', async () => {
  const test = fixture(async () => ({ samples: new Float32Array(0), sampleRate: 48000 }));
  const pending = test.microphone.start(); await vi.waitFor(() => expect(test.records).toHaveLength(1));
  test.microphone.stop(); test.records[0].onstop?.();
  await expect(pending).rejects.toMatchObject({ name: 'NoSpeechError' });
  expect(test.released()).toBeGreaterThan(0);
});
