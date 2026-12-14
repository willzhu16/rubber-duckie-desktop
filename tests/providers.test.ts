import { afterEach, expect, it, vi } from 'vitest';
import { loadProviders, createProviderGateway, stopProviders } from '../server/providers';
import { exchange } from './fixtures/http';
import { encodeWav } from '../src/wav';

afterEach(() => vi.unstubAllGlobals());

it('uses the existing engines by default and preserves Whisper setup precedence', async () => {
  const empty = await loadProviders({});
  expect(empty.chat.configured || empty.voice.configured || empty.transcription.configured).toBe(false);
  const engines = await loadProviders({ DUCKIE_WHISPER_MODEL: 'ggml', DUCKIE_SPEECH_PYTHON: 'python',
    DUCKIE_WHISPER_DIRECTORY: 'whisper', DUCKIE_LLAMA_MODEL: 'model' });
  expect(engines.transcription.label).toBe('Faster Whisper');
  expect(engines.chat.configured).toBe(true);
  expect(engines.voice.configured).toBe(false);
});

it('loads independent compatible chat and voice replacements through the production gateway', async () => {
  const providers = await loadProviders({ DUCKIE_PROVIDERS_MODULE: './server/compatible-providers.ts',
    DUCKIE_CHAT_BASE_URL: 'http://127.0.0.1:9000/v1', DUCKIE_CHAT_MODEL: 'my-model', DUCKIE_CHAT_TOKEN: 'fixture',
    DUCKIE_VOICE_BASE_URL: 'http://127.0.0.1:9001/v1/', DUCKIE_VOICE_MODEL: 'my-tts', DUCKIE_VOICE_ID: 'alto' });
  expect(providers.transcription.label).toBe('whisper.cpp');
  const audio = new Uint8Array(encodeWav(new Float32Array(20), 16000));
  const fetch = vi.fn().mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n'))
    .mockResolvedValueOnce(new Response(audio));
  vi.stubGlobal('fetch', fetch);
  const gateway = createProviderGateway('http://127.0.0.1:5180', providers, () => {});
  const heartbeat = exchange('/api/heartbeat', {});
  await gateway(heartbeat.input, heartbeat.response);
  expect(JSON.parse(heartbeat.output.body).data.labels).toEqual({ chat: 'my-model', voice: 'alto', transcription: 'whisper.cpp' });
  const chat = exchange('/api/chat', { mode: 'debug', messages: [{ role: 'user', content: 'Hello' }] });
  await gateway(chat.input, chat.response);
  expect(chat.output.body).toContain('answer');
  const [url, options] = fetch.mock.calls[0];
  expect(url.href).toBe('http://127.0.0.1:9000/v1/chat/completions');
  expect(options.headers.Authorization).toBe('Bearer fixture');
  expect(JSON.parse(options.body)).toMatchObject({ model: 'my-model',
    messages: [{ role: 'system' }, { role: 'user', content: 'Hello' }] });
  const speech = exchange('/api/speech', { text: 'Speak' });
  await gateway(speech.input, speech.response);
  expect(JSON.parse(speech.output.body).data.wav).toBe(Buffer.from(audio).toString('base64'));
  expect(fetch.mock.calls[1][0].href).toBe('http://127.0.0.1:9001/v1/audio/speech');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ model: 'my-tts', voice: 'alto', input: 'Speak', response_format: 'wav' });
  expect(fetch.mock.calls[1][1].headers.Authorization).toBeUndefined();
  stopProviders(providers);
});

it('can replace just voice, and rejects invalid configuration before any turn', async () => {
  const settings = { DUCKIE_PROVIDERS_MODULE: './server/compatible-providers.ts',
    DUCKIE_VOICE_BASE_URL: 'http://127.0.0.1:9001/v1', DUCKIE_VOICE_MODEL: 'local', DUCKIE_VOICE_ID: 'alto' };
  expect((await loadProviders(settings)).chat.label).toBe('llama.cpp');
  await expect(loadProviders({ ...settings, DUCKIE_VOICE_ID: '' })).rejects.toThrow('DUCKIE_VOICE_ID');
  await expect(loadProviders({ ...settings, DUCKIE_VOICE_BASE_URL: 'https://example.org' })).rejects.toThrow('loopback');
});

it('selects a Kokoro speaker from the installed bank independently of chat', async () => {
  const selected = await loadProviders({ DUCKIE_KOKORO_SPEAKER: '0' });
  expect(selected.voice.label).toBe('Kokoro speaker 0');
  expect(selected.chat.label).toBe('llama.cpp');
  await expect(loadProviders({ DUCKIE_KOKORO_SPEAKER: '-1' })).rejects.toThrow('nonnegative integer');
});

it('prepares configured adapters and releases every owned engine on Stop', async () => {
  const providers = await loadProviders({});
  const prepare = vi.fn(async (signal: AbortSignal) => { signal.throwIfAborted(); });
  const stop = vi.fn();
  for (const provider of Object.values(providers)) {
    provider.prepare = prepare; provider.stop = stop;
  }
  providers.transcription.configured = true;
  const gateway = createProviderGateway('http://127.0.0.1:5180', providers, () => {});
  const warm = exchange('/api/prepare', {});
  await gateway(warm.input, warm.response);
  expect(prepare).toHaveBeenCalledOnce();
  expect(warm.output.status).toBe(200);
  const close = exchange('/api/stop', {});
  await gateway(close.input, close.response);
  expect(stop).toHaveBeenCalledTimes(3);
});
