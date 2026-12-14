import { describe, expect, it } from 'vitest';
import { createLocalModel } from '../server/local-model';
import { childProcess } from './fixtures/process';

function fixture() {
  const children: ReturnType<typeof childProcess>[] = [];
  const requests: { url: string; options?: RequestInit }[] = [];
  let health = 200;
  let failure: (() => void) | undefined;
  const dependencies = {
    launch: () => { const child = childProcess(); children.push(child); return child.process; },
    freePort: async () => 19000,
    fetch: (async (url, options) => {
      requests.push({ url: String(url), options });
      if (String(url).endsWith('/health')) return new Response('', { status: health });
      return new Response('data: {"choices":[{"delta":{"content":"What changed?"}}]}\n\ndata: [DONE]\n');
    }) as typeof fetch,
    delay: async () => { failure?.(); }, attempts: 3,
  };
  const model = createLocalModel({ binary: 'llama-server', model: 'fixture.gguf' }, dependencies);
  const ask = async (signal = new AbortController().signal) => {
    const chunks: string[] = [];
    for await (const text of model.stream([{ role: 'user', content: 'Help' }], 'debug', signal)) chunks.push(text);
    return chunks.join('');
  };
  return { model, ask, children, requests, dependencies,
    health(status: number) { health = status; }, duringWait(callback: () => void) { failure = callback; } };
}

describe('owned inference lifecycle', () => {
  it('shares preparation with a turn instead of launching twice', async () => {
    const test = fixture(); await Promise.all([test.model.prepare(), test.ask()]);
    expect(test.children).toHaveLength(1); test.model.stop();
  });
  it('keeps a loaded model warm when a response is interrupted', async () => {
    const test = fixture(); const controller = new AbortController();
    const response = test.model.stream([{ role: 'user', content: 'Help' }], 'debug', controller.signal);
    await response.next(); controller.abort();
    await response.return(undefined);
    expect(test.children[0].child.killed).toBe(false);
    await test.ask(); expect(test.children).toHaveLength(1); test.model.stop();
  });
  it('starts lazily, reuses its process, and authenticates only loopback requests', async () => {
    const test = fixture(); expect(test.children).toHaveLength(0);
    expect(await test.ask()).toBe('What changed?'); await test.ask();
    expect(test.children).toHaveLength(1);
    const chat = test.requests.filter((request) => request.url.endsWith('/completions'));
    expect(chat).toHaveLength(2);
    expect(chat[0].options?.headers).toMatchObject({ Authorization: expect.stringMatching(/^Bearer [a-f0-9]{64}$/) });
    expect(test.requests.every((request) => request.url.startsWith('http://127.0.0.1:19000/'))).toBe(true);
    test.model.stop(); expect(test.children[0].child.killed).toBe(true);
  });
  it('terminates a model that never becomes ready and permits retry', async () => {
    const test = fixture(); test.health(503);
    await expect(test.ask()).rejects.toThrow('too long');
    expect(test.children[0].child.killed).toBe(true);
    test.health(200); expect(await test.ask()).toBe('What changed?'); test.model.stop();
  });
  it('restarts after a previously healthy model exits', async () => {
    const test = fixture(); await test.ask(); test.children[0].child.emit('exit', 1);
    await test.ask(); expect(test.children).toHaveLength(2); test.model.stop();
  });
  it('surfaces startup failure without exposing native diagnostics', async () => {
    const test = fixture(); test.health(503);
    test.duringWait(() => test.children[0].child.emit('error', new Error('private native path')));
    await expect(test.ask()).rejects.toThrow('Could not start');
    expect(test.children[0].child.killed).toBe(true);
  });
  it('cancels loading and does not launch an inference request afterward', async () => {
    const test = fixture(); const controller = new AbortController(); test.health(503);
    test.duringWait(() => controller.abort());
    await expect(test.ask(controller.signal)).rejects.toThrow('cancelled');
    expect(test.children[0].child.killed).toBe(true);
    expect(test.requests.some((request) => request.url.includes('completions'))).toBe(false);
  });
  it('never launches a process for an already cancelled turn', async () => {
    const test = fixture(); const controller = new AbortController(); controller.abort();
    await expect(test.ask(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(test.children).toHaveLength(0);
  });
});
