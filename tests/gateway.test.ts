import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createGateway } from '../server/gateway';

function exchange(path: string, body: unknown, origin = 'http://127.0.0.1:5180') {
  const input = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    url: path, method: 'POST', headers: { host: '127.0.0.1:5180', origin, 'x-duckie-client': '1' },
  }) as unknown as IncomingMessage;
  const output = Object.assign(new EventEmitter(), {
    status: 0, body: '', headersSent: false, destroyed: false,
    setHeader() {},
    writeHead(status: number) { this.status = status; this.headersSent = true; },
    write(text: string) { this.body += text; return true; },
    end(text = '') { this.body += text; },
  });
  return { input, output, response: output as unknown as ServerResponse };
}

function dependencies() {
  return { origin: 'http://127.0.0.1:5180', modelReady: true, microphoneReady: false,
    async *stream() { yield 'What did you expect?'; },
    async transcribe() { return 'Transcript'; }, heartbeat() {}, stop() {} };
}

describe('local gateway', () => {
  it('advertises configured audio input and local voice to the UI', async () => {
    const { input, output, response } = exchange('/api/heartbeat', {});
    await createGateway({ ...dependencies(), microphoneReady: true, voiceReady: true })(input, response);
    expect(JSON.parse(output.body).data).toEqual({ model: true, microphone: true, voice: true });
  });
  it('serves local voice audio without accepting client-side model or process settings', async () => {
    const { input, output, response } = exchange('/api/speech', { text: 'Hello', binary: 'ignored' });
    let spoken = '';
    await createGateway({ ...dependencies(), synthesize: async (text) => {
      spoken = text; return new Uint8Array([1, 2, 3]);
    } })(input, response);
    expect(spoken).toBe('Hello');
    expect(JSON.parse(output.body).data.wav).toBe('AQID');
  });
  it('rejects excessive speech text before invoking the worker', async () => {
    const { input, output, response } = exchange('/api/speech', { text: 'x'.repeat(4001) });
    let calls = 0;
    await createGateway({ ...dependencies(), synthesize: async () => {
      calls += 1; return new Uint8Array();
    } })(input, response);
    expect(output.status).toBe(422); expect(calls).toBe(0);
  });
  it('returns incremental envelopes followed by an explicit completion event', async () => {
    const { input, output, response } = exchange('/api/chat', {
      mode: 'rubber-duck', messages: [{ role: 'user', content: 'My loop hangs' }],
    });
    await createGateway(dependencies())(input, response);
    const events = output.body.trim().split('\n').map((line) => JSON.parse(line));
    expect(events.map((event) => event.data)).toEqual([{ text: 'What did you expect?' }, { done: true }]);
    expect(events[0].requestId).toBe(events[1].requestId);
  });
  it('rejects foreign pages without touching the local inference engine', async () => {
    const { input, output, response } = exchange('/api/chat', {}, 'https://foreign.example');
    let calls = 0;
    await createGateway({ ...dependencies(), async *stream() { calls += 1; yield ''; } })(input, response);
    expect(output.status).toBe(403);
    expect(calls).toBe(0);
  });
  it('returns a visible stream error when a local engine fails after headers', async () => {
    const { input, output, response } = exchange('/api/chat', {
      mode: 'casual', messages: [{ role: 'user', content: 'Hello' }],
    });
    await createGateway({ ...dependencies(), async *stream() { throw new Error('Model missing'); } })
      (input, response);
    expect(JSON.parse(output.body).error.message).toBe('Model missing');
  });
  it('cancels inference when the page disconnects', async () => {
    const { input, output, response } = exchange('/api/chat', {
      mode: 'casual', messages: [{ role: 'user', content: 'Hello' }],
    });
    let cancelled = false;
    await createGateway({ ...dependencies(), async *stream(_messages, _mode, signal) {
      output.emit('close'); cancelled = signal.aborted; yield 'Ignored';
    } })(input, response);
    expect(cancelled).toBe(true);
    expect(output.body).not.toContain('Ignored');
    expect(JSON.parse(output.body)).toMatchObject({ data: null, error: { code: 'CANCELLED' } });
  });
});
