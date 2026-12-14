import { afterEach, expect, it, vi } from 'vitest';
import { decodeAudioFile, validateAudioFile } from '../src/audio-input';
import { validateWav } from '../server/transcription';

const clip = new File(['synthetic audio'], 'clip.wav');
const limit = 10 * 1024 * 1024;

function installDecoder() {
  const close = vi.fn().mockResolvedValue(undefined);
  const decodeAudioData = vi.fn();
  vi.stubGlobal('AudioContext', class { close = close; decodeAudioData = decodeAudioData; });
  return { close, decodeAudioData };
}
afterEach(() => vi.unstubAllGlobals());

it('accepts the documented size limit and rejects oversize or empty files before decoding', async () => {
  const { decodeAudioData } = installDecoder();
  expect(() => validateAudioFile({ size: limit })).not.toThrow();
  await expect(decodeAudioFile(new File([], 'empty.wav'))).rejects.toThrow('10 MB');
  expect(() => validateAudioFile({ size: limit + 1 })).toThrow('10 MB');
  expect(decodeAudioData).not.toHaveBeenCalled();
});

it('mixes both channels and produces PCM accepted by the transcription gateway', async () => {
  const { close, decodeAudioData } = installDecoder();
  const channels = [Float32Array.of(1, -1, .5), Float32Array.of(-1, 0, .5)];
  decodeAudioData.mockResolvedValue({ numberOfChannels: 2, sampleRate: 16000, duration: 3 / 16000,
    length: 3, getChannelData: (index: number) => channels[index] });
  const wav = await decodeAudioFile(clip);
  validateWav(new Uint8Array(wav));
  const view = new DataView(wav);
  expect([44, 46, 48].map((offset) => view.getInt16(offset, true))).toEqual([0, -16384, 16383]);
  expect(close).toHaveBeenCalledOnce();
});

it('releases the decoder after a codec failure', async () => {
  const { close, decodeAudioData } = installDecoder();
  decodeAudioData.mockRejectedValue(new Error('Unsupported codec'));
  await expect(decodeAudioFile(clip)).rejects.toThrow('Unsupported codec');
  expect(close).toHaveBeenCalledOnce();
});

it('releases the decoder before downmixing an overlong recording', async () => {
  const { close, decodeAudioData } = installDecoder();
  const getChannelData = vi.fn();
  decodeAudioData.mockResolvedValue({ duration: 300.01, getChannelData });
  await expect(decodeAudioFile(clip)).rejects.toThrow('five minutes');
  expect(getChannelData).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});
