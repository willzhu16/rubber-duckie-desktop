import { expect, it, vi } from 'vitest';
import { createAudioPlayer } from '../src/audio-player';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function fixture() {
  const decoded = deferred<AudioBuffer>();
  const samples = new Float32Array(256);
  const source = {
    buffer: null as AudioBuffer | null,
    onended: null as (() => void) | null,
    start: vi.fn(),
    stop: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const analyser = {
    fftSize: 256,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getFloatTimeDomainData: vi.fn((target: Float32Array) => target.set(samples)),
  };
  const gain = { connect: vi.fn(), disconnect: vi.fn() };
  const context = {
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createAnalyser: vi.fn(() => analyser),
    createGain: vi.fn(() => gain),
    createBufferSource: vi.fn(() => source),
    decodeAudioData: vi.fn(() => decoded.promise),
  };
  const AudioContext = vi.fn(function FakeAudioContext() { return context; });
  const player = createAudioPlayer({ AudioContext: AudioContext as unknown as new () => AudioContext });
  return { player, context, analyser, gain, source, samples, decoded, AudioContext };
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

const wav = new Uint8Array([82, 73, 70, 70]);

it('cancels an unconsumed progressive body when audio unlocking fails', async () => {
  const test = fixture(); const cancel = vi.fn();
  test.context.resume.mockRejectedValueOnce(new Error('Audio locked'));
  await expect(test.player.playStream(new ReadableStream({ cancel }), new AbortController().signal,
    vi.fn())).rejects.toThrow('Audio locked');
  expect(cancel).toHaveBeenCalledOnce();
});

it('uses one context and reports the analyser time-domain RMS while playing', async () => {
  const f = fixture();
  const controller = new AbortController();
  const played = f.player.play(wav, controller.signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledTimes(1));
  f.decoded.resolve({} as AudioBuffer);
  await vi.waitFor(() => expect(f.source.start).toHaveBeenCalledOnce());
  f.samples.fill(.5);
  expect(f.player.level()).toBeCloseTo(.5);
  await f.player.unlock();
  expect(f.AudioContext).toHaveBeenCalledOnce();
  expect(f.context.createAnalyser).toHaveBeenCalledOnce();
  f.source.onended?.();
  await expect(played).resolves.toBeUndefined();
  expect(f.player.level()).toBe(0);
});

it('settles an aborted playback immediately and never starts after late decode', async () => {
  const f = fixture();
  const controller = new AbortController();
  const played = f.player.play(wav, controller.signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledOnce());
  controller.abort();
  await expect(played).resolves.toBeUndefined();
  f.decoded.resolve({} as AudioBuffer);
  await flushPromises();
  expect(f.source.start).not.toHaveBeenCalled();
});

it('stops the current source when replaced and ignores its stale decode', async () => {
  const f = fixture();
  const firstController = new AbortController();
  const first = f.player.play(wav, firstController.signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledTimes(1));
  const secondDecode = deferred<AudioBuffer>();
  f.context.decodeAudioData.mockImplementationOnce(() => secondDecode.promise);
  const second = f.player.play(new Uint8Array([1]), new AbortController().signal);
  await expect(first).resolves.toBeUndefined();
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledTimes(2));
  f.decoded.resolve({} as AudioBuffer);
  await flushPromises();
  expect(f.source.start).not.toHaveBeenCalled();
  secondDecode.resolve({} as AudioBuffer);
  await flushPromises();
  expect(f.source.start).toHaveBeenCalledOnce();
  f.player.stop();
  await expect(second).resolves.toBeUndefined();
  expect(f.source.stop).toHaveBeenCalledOnce();
});

it('stops an already playing source when a new clip replaces it', async () => {
  const f = fixture();
  const first = f.player.play(wav, new AbortController().signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledOnce());
  f.decoded.resolve({} as AudioBuffer);
  await vi.waitFor(() => expect(f.source.start).toHaveBeenCalledOnce());

  const secondDecode = deferred<AudioBuffer>();
  f.context.decodeAudioData.mockImplementationOnce(() => secondDecode.promise);
  const second = f.player.play(new Uint8Array([1]), new AbortController().signal);
  await expect(first).resolves.toBeUndefined();
  expect(f.source.stop).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledTimes(2));
  secondDecode.resolve({} as AudioBuffer);
  await vi.waitFor(() => expect(f.source.start).toHaveBeenCalledTimes(2));
  f.player.stop();
  await expect(second).resolves.toBeUndefined();
  expect(f.source.stop).toHaveBeenCalledTimes(2);
});

it('rejects when decoding fails', async () => {
  const f = fixture();
  const played = f.player.play(wav, new AbortController().signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledOnce());
  const failure = new Error('invalid WAV');
  f.decoded.reject(failure);
  await expect(played).rejects.toBe(failure);
  expect(f.source.start).not.toHaveBeenCalled();
});

it('preserves a decode rejection whose reason is undefined', async () => {
  const f = fixture();
  const played = f.player.play(wav, new AbortController().signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledOnce());
  f.decoded.reject(undefined);
  await expect(played).rejects.toBeUndefined();
});

it('disposes idempotently, settles playback, disconnects nodes, and closes once', async () => {
  const f = fixture();
  const played = f.player.play(wav, new AbortController().signal);
  await vi.waitFor(() => expect(f.context.decodeAudioData).toHaveBeenCalledOnce());
  f.decoded.resolve({} as AudioBuffer);
  await vi.waitFor(() => expect(f.source.start).toHaveBeenCalledOnce());
  const firstDispose = f.player.dispose();
  const secondDispose = f.player.dispose();
  expect(secondDispose).toBe(firstDispose);
  await firstDispose;
  await expect(played).resolves.toBeUndefined();
  expect(f.source.stop).toHaveBeenCalledOnce();
  expect(f.source.disconnect).toHaveBeenCalledOnce();
  expect(f.analyser.disconnect).toHaveBeenCalledOnce();
  expect(f.gain.disconnect).toHaveBeenCalledOnce();
  expect(f.context.close).toHaveBeenCalledOnce();
  await expect(f.player.unlock()).rejects.toThrow('disposed');
});

it('resolves a signal that was already aborted without creating an AudioContext', async () => {
  const AudioContext = vi.fn(function FakeAudioContext() {});
  const player = createAudioPlayer({ AudioContext: AudioContext as unknown as new () => AudioContext });
  const controller = new AbortController();
  controller.abort();
  await expect(player.play(wav, controller.signal)).resolves.toBeUndefined();
  expect(AudioContext).not.toHaveBeenCalled();
});
