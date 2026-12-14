import { encodeWav } from '../src/wav.ts';

/** Convert provider PCM WAV to the same mono 16 kHz form used for recorded speech. */
export function recognitionInput(audio: Uint8Array): Uint8Array {
  const wav = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Evaluation expects a RIFF WAVE clip.');
  }
  let channels = 0, rate = 0;
  let pcm: Buffer | undefined;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const length = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + length > wav.length) throw new Error('Truncated WAV chunk.');
    const type = wav.toString('ascii', offset, offset + 4);
    if (type === 'fmt ') {
      if (length < 16 || wav.readUInt16LE(start) !== 1 || wav.readUInt16LE(start + 14) !== 16) {
        throw new Error('Evaluation expects 16-bit PCM WAV.');
      }
      channels = wav.readUInt16LE(start + 2); rate = wav.readUInt32LE(start + 4);
    } else if (type === 'data') pcm = wav.subarray(start, start + length);
    offset = start + length + length % 2;
  }
  if (!channels || !pcm?.length || pcm.length % (channels * 2) || rate < 16000) {
    throw new Error('Evaluation needs whole PCM frames sampled at 16 kHz or higher.');
  }
  const samples = new Float32Array(pcm.length / (channels * 2));
  for (let frame = 0; frame < samples.length; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) sum += pcm.readInt16LE((frame * channels + channel) * 2);
    samples[frame] = sum / (channels * 32768);
  }
  return new Uint8Array(encodeWav(samples, rate));
}
