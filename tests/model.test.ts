import { describe, expect, it } from 'vitest';
import { createLocalModel, readCompletions } from '../server/local-model';

describe('local inference adapter', () => {
  it('requires an explicit installed model and never falls back to a hosted provider', async () => {
    const model = createLocalModel({ binary: 'not-used' });
    const response = model.stream([{ role: 'user', content: 'Hello' }], 'casual', new AbortController().signal);
    await expect(response.next()).rejects.toThrow('DUCKIE_LLAMA_MODEL');
    model.stop();
  });
  it('decodes UTF-8 and SSE split across arbitrary transport boundaries', async () => {
    const payload = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hello 🦆"}}]}\n\n'
      + 'data: [DONE]\n\n');
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      for (const byte of payload) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    } });
    const output: string[] = [];
    for await (const text of readCompletions(body, new AbortController().signal)) output.push(text);
    expect(output).toEqual(['Hello 🦆']);
  });
  it('stops before reading a cancelled turn', async () => {
    const controller = new AbortController(); controller.abort();
    const stream = readCompletions(new ReadableStream(), controller.signal);
    await expect(stream.next()).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('rejects a prematurely closed model stream', async () => {
    const stream = readCompletions(new ReadableStream({ start(controller) { controller.close(); } }),
      new AbortController().signal);
    await expect(stream.next()).rejects.toThrow('before completing');
  });
  it('skips keep-alive frames and explains malformed ones without leaking parser details', async () => {
    const read = async (text: string) => {
      const output: string[] = [];
      for await (const chunk of readCompletions(new Response(text).body!, new AbortController().signal)) output.push(chunk);
      return output;
    };
    await expect(read('data:\n\n: comment\ndata: {"choices":[{"delta":{"content":"Hi"}}]}\r\ndata: [DONE]\n'))
      .resolves.toEqual(['Hi']);
    await expect(read('data: {"choices":\n')).rejects.toThrow('unreadable stream frame');
  });
});
