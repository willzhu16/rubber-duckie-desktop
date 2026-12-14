import { encodeWav } from './wav';
import { MAX_RECORDING_SECONDS } from './audio-limits';

/** Checks file limits before allocating a decode buffer. Decoding decides actual codec support. */
export function validateAudioFile(file: { size: number }): void {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose an audio file smaller than 10 MB.');
}

/** Decodes only the explicitly selected audio file, downmixing it to the microphone's PCM contract. */
export async function decodeAudioFile(file: File): Promise<ArrayBuffer> {
  validateAudioFile(file);
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    if (audio.duration > MAX_RECORDING_SECONDS) throw new Error('Choose an audio clip no longer than five minutes.');
    const mono = new Float32Array(audio.length);
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const samples = audio.getChannelData(channel);
      for (let index = 0; index < samples.length; index++) mono[index] += samples[index] / audio.numberOfChannels;
    }
    return encodeWav(mono, audio.sampleRate);
  } finally { await context.close(); }
}
