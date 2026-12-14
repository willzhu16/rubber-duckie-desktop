import { readCompletions } from './completions.ts';
export { readCompletions } from './completions.ts';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { ChildProcess } from 'node:child_process';
import { launch } from './process.ts';
import { systemPrompt } from './policy.ts';
import type { Message, Mode } from '../src/types.ts';

const cancelled = () => new DOMException('Local model startup cancelled.', 'AbortError');

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject); server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!address || typeof address === 'string') throw new Error('No local model port available.');
  return address.port;
}

/** Owns an authenticated loopback-only model process; never connects to an existing background service. */
export function createLocalModel(config: { binary: string; model?: string }, dependencies = {
  launch, freePort, fetch, delay: (milliseconds: number) => delay(milliseconds), attempts: 240,
}) {
  let child: ChildProcess | undefined;
  let starting: Promise<string> | undefined;
  let generation = 0;
  const key = randomBytes(32).toString('hex');
  function stop() {
    generation += 1;
    child?.kill(); child = undefined; starting = undefined;
  }
  async function start(): Promise<string> {
    if (!config.model) throw new Error('Set DUCKIE_LLAMA_MODEL to an installed GGUF model, then restart.');
    const current = generation;
    const port = await dependencies.freePort();
    if (generation !== current) throw cancelled();
    const owned = dependencies.launch(config.binary, ['-m', config.model, '--host', '127.0.0.1', '--port', String(port),
      '--api-key', key, '-c', '8192', '--parallel', '1', '--no-webui']);
    child = owned;
    let failure: Error | undefined;
    owned.once('error', () => { failure = new Error('Could not start the configured llama-server binary.'); });
    owned.once('exit', () => {
      failure ??= new Error('Local model exited. Check its model path and memory.');
      if (child === owned) { child = undefined; starting = undefined; }
    });
    const base = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < dependencies.attempts; attempt++) {
      if (generation !== current) throw cancelled();
      if (failure) throw failure;
      const response = await dependencies.fetch(`${base}/health`, { signal: AbortSignal.timeout(500) }).catch(() => null);
      if (response?.ok) return base;
      await dependencies.delay(250);
    }
    throw new Error('Local model took too long to load. Try a smaller model.');
  }
  async function* stream(messages: Message[], mode: Mode, signal: AbortSignal) {
    signal.throwIfAborted();
    const current = generation;
    let loaded = false;
    const abort = () => { if (!loaded) stop(); };
    signal.addEventListener('abort', abort, { once: true });
    try {
      starting ??= start().catch((error) => { if (generation === current) stop(); throw error; });
      const base = await starting;
      loaded = true;
      signal.throwIfAborted();
      const response = await dependencies.fetch(`${base}/v1/chat/completions`, {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ messages: [{ role: 'system', content: systemPrompt(mode) }, ...messages],
          stream: true, max_tokens: 384, temperature: .65, chat_template_kwargs: { enable_thinking: false } }),
      });
      if (!response.ok || !response.body) throw new Error('Local model could not answer this turn.');
      yield* readCompletions(response.body, signal);
    } finally { signal.removeEventListener('abort', abort); }
  }
  async function prepare() {
    const current = generation;
    starting ??= start().catch((error) => { if (generation === current) stop(); throw error; });
    await starting;
  }
  return { stream, prepare, stop, configured: Boolean(config.model) };
}
