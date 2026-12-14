import { MAX_RECORDING_SECONDS } from './audio-limits.ts';
/** The gateway accepts bounded 16 kHz audio. */
export const MAX_WAV_SAMPLES = 16000 * MAX_RECORDING_SECONDS;

/**
 * Encodes mono samples as 16 kHz PCM WAV accepted by the local transcription engine.
 * Trim slight timer overrun at the shared recording limit.
 */
export function encodeWav(samples: Float32Array, sourceRate: number): ArrayBuffer {
  if (!Number.isFinite(sourceRate) || sourceRate < 16000) throw new Error('Unsupported sample rate.');
  const length = Math.min(Math.floor(samples.length * 16000 / sourceRate), MAX_WAV_SAMPLES);
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  const word = (offset: number, text: string) => [...text].forEach((letter, index) =>
    view.setUint8(offset + index, letter.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); word(8, 'WAVE');
  word(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, 'data'); view.setUint32(40, length * 2, true);
  for (let index = 0; index < length; index++) {
    const start = Math.floor(index * sourceRate / 16000);
    const end = Math.max(start + 1, Math.floor((index + 1) * sourceRate / 16000));
    let sum = 0;
    for (let sample = start; sample < end; sample++) sum += samples[sample] ?? 0;
    const value = Math.max(-1, Math.min(1, sum / (end - start)));
    view.setInt16(44 + index * 2, value * (value < 0 ? 32768 : 32767), true);
  }
  return buffer;
}
