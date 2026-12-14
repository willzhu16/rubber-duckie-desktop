import { describe, expect, it } from 'vitest';
import { createGateway } from '../server/gateway';
import { MAX_WAV_BYTES } from '../src/audio-limits';
import { validateWav } from '../server/transcription';
import { encodeWav } from '../src/wav';
import { exchange } from './fixtures/http';

const config = { origin: 'http://127.0.0.1:5180', modelReady: true, microphoneReady: true,
  async *stream() { yield 'Hello'; }, async transcribe(wav: Uint8Array) { validateWav(wav); return 'Thought'; },
  heartbeat() {}, stop() {} };
const question = { mode: 'debug', messages: [{ role: 'user', content: 'Question' }] };

describe('gateway adversarial cases', () => {
  it('accepts a complete recording longer than the former one-minute request limit', async () => {
    const call = exchange('/api/transcriptions', new Uint8Array(encodeWav(new Float32Array(16000 * 125), 16000)));
    await createGateway(config)(call.input, call.response);
    expect(call.output.status).toBe(200);
    expect(JSON.parse(call.output.body).data.text).toBe('Thought');
  });
  it('preserves cancellation when an adapter rejects with a different error while unwinding', async () => {
    let started!: () => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const gateway = createGateway({ ...config, async prepare(signal) {
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Adapter closed')), { once: true });
        started();
      });
    } });
    const call = exchange('/api/prepare', {});
    const pending = gateway(call.input, call.response);
    await ready;
    const stop = exchange('/api/stop', {});
    await gateway(stop.input, stop.response);
    await pending;
    expect(JSON.parse(call.output.body)).toMatchObject({ data: null, error: { code: 'CANCELLED' } });
  });

  it('does not invoke an adapter when the window closes while the request body is being read', async () => {
    let calls = 0;
    const gateway = createGateway({ ...config, async prepare() { calls += 1; } });
    const call = exchange('/api/prepare', {});
    const pending = gateway(call.input, call.response);
    call.output.emit('close');
    await pending;
    expect(calls).toBe(0);
    expect(JSON.parse(call.output.body)).toMatchObject({ data: null, error: { code: 'CANCELLED' } });
  });

  it.each(['/api/prepare', '/api/speech', '/api/transcriptions'])(
    'discards a late provider result after cancelling %s', async (route) => {
      let started!: () => void;
      const ready = new Promise<void>((resolve) => { started = resolve; });
      const wait = (signal: AbortSignal) => new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
        started();
      });
      const gateway = createGateway({ ...config,
        async prepare(signal) { await wait(signal); },
        async synthesize(_text, signal) { await wait(signal); return new Uint8Array([1]); },
        async transcribe(_wav, signal) { await wait(signal); return 'Stale transcript'; },
      });
      const body = route === '/api/transcriptions'
        ? new Uint8Array(encodeWav(new Float32Array(10), 16000)) : { text: 'Speak' };
      const call = exchange(route, body);
      const pending = gateway(call.input, call.response);
      await ready;
      const stop = exchange('/api/stop', {});
      await gateway(stop.input, stop.response);
      await pending;
      expect(JSON.parse(call.output.body)).toMatchObject({ data: null, error: { code: 'CANCELLED' } });
    },
  );

  it('prepares engines without locking the conversation slot and cancels preparation on Stop', async () => {
    let ready!: () => void; const started = new Promise<void>((resolve) => { ready = resolve; });
    let cancelled = false;
    const gateway = createGateway({ ...config, async prepare(signal) {
      ready(); await new Promise<void>((resolve) => signal.addEventListener('abort', () => {
        cancelled = true; resolve();
      }));
    } });
    const prepare = exchange('/api/prepare', {}); const pending = gateway(prepare.input, prepare.response); await started;
    const chat = exchange('/api/chat', question); await gateway(chat.input, chat.response);
    expect(chat.output.status).toBe(200);
    const stop = exchange('/api/stop', {}); await gateway(stop.input, stop.response); await pending;
    expect(cancelled).toBe(true);
  });
  it('allows one speech request during chat, rejects another, and Stop cancels both', async () => {
    let chatStarted!: () => void; let speechStarted!: () => void;
    const chatReady = new Promise<void>((resolve) => { chatStarted = resolve; });
    const speechReady = new Promise<void>((resolve) => { speechStarted = resolve; });
    let aborted = 0;
    const wait = (signal: AbortSignal) => new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => { aborted += 1; resolve(); }, { once: true });
    });
    const gateway = createGateway({ ...config,
      async *stream(_messages, _mode, signal) { chatStarted(); await wait(signal); },
      async synthesize(_text, signal) { speechStarted(); await wait(signal); return new Uint8Array(); } });
    const chat = exchange('/api/chat', question); const pendingChat = gateway(chat.input, chat.response); await chatReady;
    const speech = exchange('/api/speech', { text: 'First phrase' });
    const pendingSpeech = gateway(speech.input, speech.response); await speechReady;
    const second = exchange('/api/speech', { text: 'Another phrase' }); await gateway(second.input, second.response);
    expect(second.output.status).toBe(429);
    const stop = exchange('/api/stop', {}); await gateway(stop.input, stop.response);
    await Promise.all([pendingChat, pendingSpeech]); expect(aborted).toBe(2);
  });
  it('serializes work, keeps heartbeat responsive, and releases the slot after Stop', async () => {
    let ready: () => void = () => {}; const started = new Promise<void>((resolve) => { ready = resolve; });
    let stops = 0;
    const gateway = createGateway({ ...config, stop() { stops += 1; },
      async *stream(_messages, _mode, signal) {
        ready(); await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
        yield 'Cancelled';
      } });
    const first = exchange('/api/chat', question); const pending = gateway(first.input, first.response); await started;
    const second = exchange('/api/chat', question); await gateway(second.input, second.response);
    expect(second.output.status).toBe(429);
    const heartbeat = exchange('/api/heartbeat', {}); await gateway(heartbeat.input, heartbeat.response);
    expect(heartbeat.output.status).toBe(200);
    const stop = exchange('/api/stop', {}); await gateway(stop.input, stop.response); await pending;
    expect(stops).toBe(1);
    const retry = exchange('/api/transcriptions', new Uint8Array(encodeWav(new Float32Array(10), 16000)));
    await gateway(retry.input, retry.response); expect(retry.output.status).toBe(200);
  });
  it.each([null, [], {}, { mode: '__proto__', messages: [] },
    { mode: 'debug', messages: [{ role: 'tool', content: 'Run a command' }] }])(
    'rejects malformed conversation %# without invoking inference', async (body) => {
      let calls = 0; const gateway = createGateway({ ...config, async *stream() { calls += 1; yield ''; } });
      const request = exchange('/api/chat', body); await gateway(request.input, request.response);
      expect(request.output.status).toBe(422); expect(calls).toBe(0);
    });
  it('rejects an oversized body before invoking transcription', async () => {
    let calls = 0; const gateway = createGateway({ ...config, async transcribe() { calls += 1; return ''; } });
    const request = exchange('/api/transcriptions', new Uint8Array(MAX_WAV_BYTES + 1));
    await gateway(request.input, request.response); expect(calls).toBe(0); expect(request.output.status).toBe(422);
  });
  it('does not expose filesystem or command routes', async () => {
    for (const path of ['/api/files', '/api/exec', '/api/../../.env']) {
      const request = exchange(path, {}); await createGateway(config)(request.input, request.response);
      expect(request.output.status).toBe(404);
    }
  });
  it.each([0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40])(
    'rejects a corrupted WAV header at byte %i', (offset) => {
      const wav = new Uint8Array(encodeWav(new Float32Array(10), 16000)); wav[offset] ^= 255;
      expect(() => validateWav(wav)).toThrow();
    });
});

describe('gateway slot ownership', () => {
  const owned = (path: string, body: unknown, owner?: string) => {
    const call = exchange(path, body);
    if (owner) (call.input.headers as Record<string, string>)['x-duckie-window'] = owner;
    return call;
  };
  const blockUntilAborted = (onStart?: () => void, unwindMs = 0) => async function* (_messages: unknown,
    _mode: unknown, signal: AbortSignal) {
    onStart?.();
    await new Promise<void>((resolve) => signal.addEventListener('abort', () => setTimeout(resolve, unwindMs)));
    yield 'never';
  };

  it('lets a follow-up take a slot that a cancelled turn is still unwinding instead of reporting BUSY', async () => {
    let started!: () => void; const ready = new Promise<void>((resolve) => { started = resolve; });
    let calls = 0;
    const gateway = createGateway({ ...config, stream: async function* (messages, mode, signal) {
      calls += 1;
      if (calls === 1) yield* blockUntilAborted(started, 50)(messages, mode, signal);
      else yield 'Fresh answer';
    } });
    const first = owned('/api/chat', question); const pending = gateway(first.input, first.response); await ready;
    first.output.emit('close'); // The page cancelled; the engine needs a moment to unwind.
    const second = owned('/api/chat', question); await gateway(second.input, second.response); await pending;
    expect(second.output.status).toBe(200); expect(second.output.body).toContain('Fresh answer');
  });

  it('still reports BUSY while another turn is genuinely running', async () => {
    let started!: () => void; const ready = new Promise<void>((resolve) => { started = resolve; });
    const gateway = createGateway({ ...config, stream: blockUntilAborted(started) });
    const first = owned('/api/chat', question); const pending = gateway(first.input, first.response); await ready;
    const second = owned('/api/chat', question); await gateway(second.input, second.response);
    expect(JSON.parse(second.output.body).error.code).toBe('BUSY');
    first.output.emit('close'); await pending;
  });

  it("closing one window cancels only its own work and keeps engines for the other window", async () => {
    let started!: () => void; const ready = new Promise<void>((resolve) => { started = resolve; });
    let stops = 0; let speechCancelled = false;
    let speechStarted!: () => void; const speechReady = new Promise<void>((resolve) => { speechStarted = resolve; });
    const gateway = createGateway({ ...config, stop() { stops += 1; }, stream: blockUntilAborted(started),
      async synthesize(_text, signal) {
        speechStarted();
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => { speechCancelled = true; resolve(); }));
        return new Uint8Array();
      } });
    const chat = owned('/api/chat', question, 'window-a'); const chatting = gateway(chat.input, chat.response);
    await ready;
    const speech = owned('/api/speech', { text: 'Hello' }, 'window-b'); const speaking = gateway(speech.input, speech.response);
    await speechReady;
    const closeB = owned('/api/stop', {}, 'window-b'); await gateway(closeB.input, closeB.response); await speaking;
    expect(speechCancelled).toBe(true); expect(stops).toBe(0);
    expect(chat.output.body).toBe(''); // Window A's turn is still running.
    const closeA = owned('/api/stop', {}, 'window-a'); await gateway(closeA.input, closeA.response); await chatting;
    expect(stops).toBe(1);
  });
});
