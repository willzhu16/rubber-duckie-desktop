import type { ProviderFactory } from '../../server/providers.ts';
import { validateWav } from '../../server/transcription.ts';
import { encodeWav } from '../../src/wav.ts';
import { setTimeout as delay } from 'node:timers/promises';

const wav = new Uint8Array(encodeWav(Float32Array.from({ length: 16000 }, (_, index) =>
  Math.sin(index * 2 * Math.PI * 220 / 16000) * .02), 16000));
const createProviders: ProviderFactory = () => ({
  chat: { label: 'Fixture chat', configured: true, async *stream(messages, _mode, signal) {
    const text = messages.at(-1)!.content;
    if (text === '[failure]') throw new Error('Simulated model unavailable.');
    if (text === '[phrases]') {
      yield 'Here is the first sentence. ';
      await delay(2500, undefined, { signal });
      yield 'This is the final sentence.'; return;
    }
    if (text === '[unpunctuated]') {
      yield 'Let us start by checking the input carefully, then look at what happens';
      await delay(2500, undefined, { signal });
      yield ' when you reach the final step.'; return;
    }
    if (text === '[code]') {
      yield 'Try `npm ci` first:\n```bash\nnpm ci\nnpm test\n```\n<b>Then</b> tell me what changed.'; return;
    }
    if (text === '[long]') {
      for (let line = 1; line <= 60; line++) {
        yield `Line ${line} of a long explanation.\n`; await delay(60, undefined, { signal });
      }
      return;
    }
    if (text === '[stall]') {
      yield 'Waiting';
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      return;
    }
    yield text === '[markup]' ? '<img src=x onerror="window.injected=true">' : 'What did you expect to happen?';
  } },
  transcription: { label: 'Fixture transcription', configured: true,
    async transcribe(audio) { validateWav(audio); return 'A synthetic recorded thought.'; } },
  voice: { label: 'Fixture voice', configured: true, async synthesize() { return wav; } },
});
export default createProviders;
