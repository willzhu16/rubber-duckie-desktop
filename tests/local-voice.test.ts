import { describe, expect, it } from 'vitest';
import { createVoicePlayback } from '../src/local-voice';
import { validateAudioFile } from '../src/audio-input';

describe('local voice interaction', () => {
  it('does not play a late synthesis result after cancellation', async () => {
    let release: (audio: Uint8Array) => void = () => {};
    let plays = 0;
    const states: string[] = [];
    const voice = createVoicePlayback({
      synthesize: () => new Promise((resolve) => { release = resolve; }),
      player: { unlock: async () => {}, play: async () => { plays += 1; }, stop() {},
        dispose: async () => {}, level: () => 0 },
      changed: (state) => states.push(state), failed: () => { throw new Error('Unexpected failure'); },
    });
    const pending = voice.speak('Hello');
    voice.stop(); release(new Uint8Array()); await pending;
    expect(plays).toBe(0);
    expect(states).toEqual(['loading']);
  });
  it('animates speaking only after playback actually starts', async () => {
    const states: string[] = [];
    const voice = createVoicePlayback({ synthesize: async () => new Uint8Array(),
      player: { unlock: async () => {}, play: async (_audio, _signal, onStart) => { onStart?.(); },
        stop() {}, dispose: async () => {}, level: () => 0 },
      changed: (state) => states.push(state), failed() {},
    });
    await voice.speak('Hello');
    expect(states).toEqual(['loading', 'speaking', 'idle']);
  });
  it('keeps errors visible without switching to a remote voice', async () => {
    let failure = '';
    const voice = createVoicePlayback({ synthesize: async () => { throw new Error('Voice unavailable'); },
      player: { unlock: async () => {}, play: async () => {}, stop() {}, dispose: async () => {}, level: () => 0 },
      changed() {}, failed: (message) => { failure = message; },
    });
    await voice.speak('Hello');
    expect(failure).toBe('Voice unavailable');
  });
  it('rejects oversized or empty audio before decoding', () => {
    expect(() => validateAudioFile({ size: 0 })).toThrow();
    expect(() => validateAudioFile({ size: 10 * 1024 * 1024 + 1 })).toThrow();
    expect(() => validateAudioFile({ size: 1000 })).not.toThrow();
  });
});
