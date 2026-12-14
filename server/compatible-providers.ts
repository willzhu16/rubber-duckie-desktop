import { readCompletions } from './completions.ts';
import { systemPrompt } from './policy.ts';
import type { ProviderFactory, Providers } from './providers.ts';

function endpoint(base: string, path: string) {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash) {
    throw new Error('Configure a loopback API base URL, for example http://127.0.0.1:8080/v1.');
  }
  url.pathname = url.pathname.replace(/\/$/, '') + path;
  return url;
}

async function post(url: URL, body: object, signal: AbortSignal, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal, redirect: 'error' });
  if (!response.ok || !response.body) throw new Error(`Local provider request failed (HTTP ${response.status}).`);
  return response;
}

/** Adapter for separately managed loopback servers implementing these two compatible routes. */
const createProviders: ProviderFactory = (env) => {
  const providers: Partial<Providers> = {};
  if (env.DUCKIE_CHAT_BASE_URL) {
    const url = endpoint(env.DUCKIE_CHAT_BASE_URL, '/chat/completions');
    const model = env.DUCKIE_CHAT_MODEL;
    if (!model) throw new Error('Set DUCKIE_CHAT_MODEL for the local chat endpoint.');
    providers.chat = { label: model, configured: true,
      async *stream(messages, mode, signal) {
        const response = await post(url, { model, stream: true, max_tokens: 384,
          messages: [{ role: 'system', content: systemPrompt(mode) }, ...messages] }, signal, env.DUCKIE_CHAT_TOKEN);
        yield* readCompletions(response.body!, signal);
      } };
  }
  if (env.DUCKIE_VOICE_BASE_URL) {
    const url = endpoint(env.DUCKIE_VOICE_BASE_URL, '/audio/speech');
    const model = env.DUCKIE_VOICE_MODEL;
    const voice = env.DUCKIE_VOICE_ID;
    if (!model || !voice) throw new Error('Set DUCKIE_VOICE_MODEL and DUCKIE_VOICE_ID for the local voice endpoint.');
    providers.voice = { label: voice, configured: true,
      async synthesize(input, signal) {
        const response = await post(url, { model, voice, input, response_format: 'wav' }, signal, env.DUCKIE_VOICE_TOKEN);
        const pieces: Uint8Array[] = [];
        let size = 0;
        const reader = response.body!.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > 3 * 1024 * 1024) throw new Error('Local voice exceeded the 3 MiB clip limit.');
            pieces.push(value);
          }
        } finally { try { await reader.cancel(); } finally { reader.releaseLock(); } }
        const wav = Buffer.concat(pieces, size);
        if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
          throw new Error('Local voice must return WAV audio.');
        }
        return wav;
      } };
  }
  return providers;
};
export default createProviders;
