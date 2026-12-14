import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientHeaders, request, stream } from '../src/api';

const question = [{ role: 'user' as const, content: 'Where does this stop?' }];
const signal = new AbortController().signal;
const textFrame = JSON.stringify({ data: { text: 'Hello 🦆' }, error: null });
const doneFrame = JSON.stringify({ data: { done: true }, error: null });

function respond(response: Response) {
  const fetch = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());

describe('browser gateway client', () => {
  it('passes the audio body and cancellation signal through to the local route', async () => {
    const fetch = respond(Response.json({ data: { text: 'Hello' }, error: null }));
    const audio = new ArrayBuffer(4);
    await expect(request('/api/transcriptions', audio, signal)).resolves.toEqual({ text: 'Hello' });
    expect(fetch).toHaveBeenCalledWith('/api/transcriptions', { method: 'POST', signal, body: audio,
      headers: clientHeaders });
  });

  it.each([200, 422])('surfaces a gateway error in an HTTP %i envelope', async (status) => {
    respond(Response.json({ data: null, error: { message: 'Transcription failed' } }, { status }));
    await expect(request('/api/transcriptions')).rejects.toThrow('Transcription failed');
  });

  it('decodes byte-wise UTF-8 frames and a final completion without a newline', async () => {
    const bytes = new TextEncoder().encode(textFrame + '\r\n\n' + doneFrame);
    const response = new Response(new ReadableStream({ start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    } }));
    const fetch = respond(response);
    const reply = stream(question, 'debug', signal);
    expect(await reply.next()).toEqual({ value: 'Hello 🦆', done: false });
    expect(await reply.next()).toMatchObject({ done: true });
    expect(response.body?.locked).toBe(false);
    expect(fetch).toHaveBeenCalledWith('/api/chat', expect.objectContaining({
      signal, body: JSON.stringify({ messages: question, mode: 'debug' }),
    }));
  });

  it('releases an open transport immediately after a completion event', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(doneFrame + '\n'));
    }, cancel }));
    respond(response);
    expect(await stream(question, 'casual', signal).next()).toMatchObject({ done: true });
    expect(cancel).toHaveBeenCalledOnce();
    expect(response.body?.locked).toBe(false);
  });

  it.each([
    ['', 'interrupted'],
    ['{"data":', 'unreadable reply'],
    ['{"data":{"text":42}}', 'unreadable reply'],
    ['{"error":{"message":"Engine exited"}}', 'Engine exited'],
  ])('rejects an incomplete reply with terminal frame %j', async (tail, message) => {
    const response = new Response(textFrame + '\n' + tail);
    respond(response);
    const reply = stream(question, 'debug', signal);
    expect((await reply.next()).value).toBe('Hello 🦆');
    await expect(reply.next()).rejects.toThrow(message);
    expect(response.body?.locked).toBe(false);
  });

  it('reports a busy gateway before reading any model text', async () => {
    respond(Response.json({ data: null, error: { message: 'Engine busy' } }, { status: 429 }));
    await expect(stream(question, 'casual', signal).next()).rejects.toThrow('Engine busy');
  });

  it('reports an absent response body', async () => {
    respond(new Response(null));
    await expect(stream(question, 'debug', signal).next()).rejects.toThrow('No response stream');
  });
});

describe('gateway client failure shapes', () => {
  it('reports a non-JSON answer as an unavailable service instead of a parser error', async () => {
    respond(new Response('<!doctype html><title>Bad gateway</title>', { status: 502 }));
    await expect(request('/api/heartbeat')).rejects.toThrow('Local Duckie service is unavailable.');
    respond(new Response('<!doctype html>', { status: 500 }));
    await expect(stream(question, 'debug', signal).next()).rejects.toThrow('Local Duckie service is unavailable.');
  });

  it('surfaces a server-side cancellation as an AbortError, not a failure', async () => {
    respond(Response.json({ data: null, error: { code: 'CANCELLED', message: 'Local model startup cancelled.' } },
      { status: 422 }));
    await expect(request('/api/prepare')).rejects.toMatchObject({ name: 'AbortError' });
  });
});
