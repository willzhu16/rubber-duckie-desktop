import { describe, expect, it } from 'vitest';
import { encodeWav, MAX_WAV_SAMPLES } from '../src/wav';
import { validateWav } from '../server/transcription';
import { createMicrophone } from '../src/microphone';

describe('local audio input', () => {
  it('downsamples 48 kHz to bounded mono 16-bit 16 kHz PCM', () => {
    const encoded = encodeWav(new Float32Array(48000).fill(.5), 48000);
    expect(encoded.byteLength).toBe(32044);
    expect(new DataView(encoded).getInt16(44, true)).toBe(16383);
    expect(() => validateWav(new Uint8Array(encoded))).not.toThrow();
  });
  it('clamps microphone peaks to valid signed PCM', () => {
    const view = new DataView(encodeWav(new Float32Array([-2, 2]), 16000));
    expect(view.getInt16(44, true)).toBe(-32768);
    expect(view.getInt16(46, true)).toBe(32767);
  });
  it('rejects malformed WAV headers', () => {
    const wav = new Uint8Array(encodeWav(new Float32Array(100), 16000));
    wav[24] = 0;
    expect(() => validateWav(wav)).toThrow();
  });
  it('rejects audio beyond five minutes', () => {
    const header = new Uint8Array(encodeWav(new Float32Array(0), 16000));
    const wav = new Uint8Array(44 + (MAX_WAV_SAMPLES + 1) * 2); wav.set(header);
    const view = new DataView(wav.buffer);
    view.setUint32(4, wav.length - 8, true); view.setUint32(40, wav.length - 44, true);
    expect(() => validateWav(wav)).toThrow();
  });
  it('trims a recording that overruns the five-minute timer so it is still accepted', () => {
    for (const [seconds, rate] of [[300.02, 48000], [300.5, 44100], [301, 16000]]) {
      const wav = new Uint8Array(encodeWav(new Float32Array(Math.round(seconds * rate)), rate));
      expect(wav.length).toBe(44 + MAX_WAV_SAMPLES * 2);
      expect(() => validateWav(wav)).not.toThrow();
    }
  });
  it('preserves a recording longer than the former one-minute limit', () => {
    const samples = new Float32Array(16000 * 125); samples[samples.length - 1] = .5;
    const wav = encodeWav(samples, 16000);
    expect(wav.byteLength).toBe(44 + samples.length * 2);
    expect(new DataView(wav).getInt16(wav.byteLength - 2, true)).toBe(16383);
    expect(() => validateWav(new Uint8Array(wav))).not.toThrow();
  });
  it('releases a microphone granted after the user already cancelled', async () => {
    let grant: (stream: MediaStream) => void = () => {};
    let stopped = 0;
    const microphone = createMicrophone({
      acquire: () => new Promise((resolve) => { grant = resolve; }),
      recorder: () => { throw new Error('Recording must never start.'); },
      decode: () => { throw new Error('Decoding must never start.'); },
    });
    const pending = microphone.start();
    microphone.cancel();
    grant({ getTracks: () => [{ stop: () => { stopped += 1; } }] } as unknown as MediaStream);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(stopped).toBe(1);
  });
  it('releases the microphone if creating the recorder fails', async () => {
    let stopped = false;
    const microphone = createMicrophone({
      acquire: async () => ({ getTracks: () => [{ stop: () => { stopped = true; } }] } as unknown as MediaStream),
      recorder: () => { throw new Error('Unsupported recorder'); },
      decode: () => { throw new Error('Unexpected decode'); },
    });
    await expect(microphone.start()).rejects.toThrow('Unsupported recorder');
    expect(stopped).toBe(true);
  });
  it('releases the microphone if the recorder fails to start', async () => {
    let stopped = false;
    const microphone = createMicrophone({
      acquire: async () => ({ getTracks: () => [{ stop: () => { stopped = true; } }] } as unknown as MediaStream),
      recorder: () => ({ state: 'inactive', start() { throw new Error('Start failed'); } } as unknown as MediaRecorder),
      decode: () => { throw new Error('Unexpected decode'); },
    });
    await expect(microphone.start()).rejects.toThrow('Start failed');
    expect(stopped).toBe(true);
  });
});
