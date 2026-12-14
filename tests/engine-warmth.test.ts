import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGateway } from '../server/gateway';
import { createProviderGateway, loadProviders, stopProviders } from '../server/providers';
import { abandonable, createVoice } from '../server/local-voice';
import { encodeWav } from '../src/wav';
import { exchange } from './fixtures/http';

const workers = vi.hoisted(() => [] as { child: { killed: boolean; stdout: NodeJS.WritableStream },
  requests: { id: number; type: string }[] }[]);
vi.mock('node:child_process', async (original) => {
  const { childProcess } = await import('./fixtures/process');
  return { ...await original<typeof import('node:child_process')>(), spawn: vi.fn(() => {
    const worker = childProcess(); const requests: { id: number; type: string }[] = [];
    worker.child.stdin.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n').filter(Boolean)) requests.push(JSON.parse(line));
    });
    workers.push({ child: worker.child, requests }); return worker.piped;
  }) };
});

const config = { origin: 'http://127.0.0.1:5180', modelReady: true, microphoneReady: true,
  async *stream() { yield 'Hello'; }, async transcribe() { return 'Thought'; }, heartbeat() {}, stop() {} };
const heartbeat = async (gateway: ReturnType<typeof createGateway>) => {
  const request = exchange('/api/heartbeat', {}); await gateway(request.input, request.response);
  return JSON.parse(request.output.body).data;
};
afterEach(() => { vi.useRealTimers(); workers.length = 0; });

describe('keeping engines warm', () => {
  it('reports a warm-up cancelled by Stop as CANCELLED rather than a failure', async () => {
    let started!: () => void; const ready = new Promise<void>((resolve) => { started = resolve; });
    const gateway = createGateway({ ...config, async prepare(signal) {
      started(); await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    } });
    const prepare = exchange('/api/prepare', {}); const pending = gateway(prepare.input, prepare.response);
    await ready;
    const stop = exchange('/api/stop', {}); await gateway(stop.input, stop.response); await pending;
    expect(JSON.parse(prepare.output.body).error.code).toBe('CANCELLED');
  });

  it.each(['reason', 'resolve', 'adapter abort'])(
    'preserves the gateway deadline when the adapter finishes with %s', async (outcome) => {
      vi.useFakeTimers();
      const gateway = createGateway({ ...config, async prepare(signal) {
        await new Promise<void>((resolve, reject) => signal.addEventListener('abort', () => {
          if (outcome === 'resolve') resolve();
          else reject(outcome === 'reason' ? signal.reason
            : new DOMException('Adapter stopped', 'AbortError'));
        }, { once: true }));
      } });
      const prepare = exchange('/api/prepare', {}); const pending = gateway(prepare.input, prepare.response);
      await vi.advanceTimersByTimeAsync(180000); await pending;
      expect(JSON.parse(prepare.output.body).error).toEqual({ code: 'LOCAL_OPERATION_FAILED',
        message: 'Local operation took longer than three minutes.' });
    },
  );

  it('advances the engine epoch whenever engines stop, so windows know to warm them again', async () => {
    const providers = await loadProviders({});
    const gateway = createProviderGateway('http://127.0.0.1:5180', providers, () => {});
    expect((await heartbeat(gateway)).epoch).toBe(0);
    stopProviders(providers); // Lease expiry.
    expect((await heartbeat(gateway)).epoch).toBe(1);
    const stop = exchange('/api/stop', {}); await gateway(stop.input, stop.response);
    expect((await heartbeat(gateway)).epoch).toBe(2);
  });

  it('settles a cancelled clip immediately and still reports normal results and failures', async () => {
    let finish!: (value: string) => void;
    const controller = new AbortController();
    const pending = abandonable(new Promise<string>((resolve) => { finish = resolve; }), controller.signal);
    controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    finish('late');
    await expect(abandonable(Promise.resolve('ok'), new AbortController().signal)).resolves.toBe('ok');
    await expect(abandonable(Promise.reject(new Error('Kokoro failed')), new AbortController().signal))
      .rejects.toThrow('Kokoro failed');
  });

  it('keeps the loaded Kokoro worker alive when Duckie is interrupted mid-clip', async () => {
    const voice = createVoice({ python: 'python', modelDirectory: 'kokoro' });
    const wav = Buffer.from(encodeWav(new Float32Array(160), 16000)).toString('base64');
    const respond = (id: number) => workers[0].child.stdout.write(JSON.stringify({ id, wav }) + '\n');
    const interrupted = new AbortController();
    const first = voice.synthesize('First phrase.', interrupted.signal);
    await vi.waitFor(() => expect(workers[0]?.requests).toHaveLength(1));
    interrupted.abort(); await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0].child.killed).toBe(false);
    const next = voice.synthesize('Next reply.', new AbortController().signal);
    respond(workers[0].requests[0].id); // The abandoned clip finishes and is discarded.
    await vi.waitFor(() => expect(workers[0].requests).toHaveLength(2));
    respond(workers[0].requests[1].id);
    await expect(next).resolves.toBeInstanceOf(Uint8Array);
    expect(workers).toHaveLength(1);
    voice.stop(); expect(workers[0].child.killed).toBe(true);
  });
});
