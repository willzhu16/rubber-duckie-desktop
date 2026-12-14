import { expect, it, vi } from 'vitest';
import { createVoicePlayback } from '../src/local-voice';

it('normalizes quotation marks and escaped apostrophes only at speech phrase boundaries', async () => {
  const synthesize = vi.fn(async (_text: string) => new Uint8Array([1]));
  const voice = createVoicePlayback({ synthesize,
    player: { unlock: async () => {}, stop() {}, dispose: async () => {}, level: () => 0,
      async play() {} }, changed() {}, failed: vi.fn() });
  await voice.speak('“Don’t” say &quot;quote&quot;. It&#39;s fine.');
  expect(synthesize.mock.calls.map(([text]) => text).join(' ')).toBe("Don't say quote. It's fine.");
});

it('starts at a clause boundary before sentence completion arrives', async () => {
  const synthesize = vi.fn(async (_text: string) => new Uint8Array([1]));
  const voice = createVoicePlayback({ synthesize,
    player: { unlock: async () => {}, stop() {}, dispose: async () => {}, level: () => 0,
      async play(_bytes, _signal, started) { started?.(); } }, changed() {}, failed: vi.fn() });
  voice.update('Let us start by checking the input carefully, then look at what happens');
  await vi.waitFor(() => expect(synthesize).toHaveBeenCalledOnce());
  expect(synthesize.mock.calls[0][0]).toBe('Let us start by checking the input carefully,');
  voice.stop();
});

it('plays a phrase before completion, prefetches in order, and flushes the final fragment', async () => {
  const synthesized: string[] = []; const played: number[] = [];
  let endFirst!: () => void;
  const voice = createVoicePlayback({
    synthesize: async (text) => { synthesized.push(text); return new Uint8Array([synthesized.length]); },
    player: { unlock: async () => {}, stop() {}, dispose: async () => {}, level: () => 0,
      async play(bytes, _signal, started) {
        played.push(bytes[0]); started?.();
        if (bytes[0] === 1) await new Promise<void>((resolve) => { endFirst = resolve; });
      } }, changed() {}, failed(message) { throw new Error(message); },
  });
  voice.update('Hello there! The second sentence is long enough. ');
  await vi.waitFor(() => expect(synthesized).toHaveLength(2));
  expect(played).toEqual([1]);
  voice.update('Hello there! The second sentence is long enough. A final fragment', true);
  endFirst(); await voice.finished();
  expect(synthesized).toEqual(['Hello there!', 'The second sentence is long enough.', 'A final fragment']);
  expect(played).toEqual([1, 2, 3]);
});

it('never plays prefetched clips after Stop', async () => {
  let release!: () => void; const played: number[] = []; let calls = 0;
  const voice = createVoicePlayback({ synthesize: async () => new Uint8Array([++calls]),
    player: { unlock: async () => {}, stop() { release?.(); }, dispose: async () => {}, level: () => 0,
      async play(bytes) { played.push(bytes[0]); await new Promise<void>((resolve) => { release = resolve; }); } },
    changed() {}, failed() {} });
  voice.update('Hello there! Another sufficiently long sentence. ', true);
  await vi.waitFor(() => expect(calls).toBe(2));
  const finished = voice.finished(); voice.stop(); await finished;
  expect(played).toEqual([1]);
});
