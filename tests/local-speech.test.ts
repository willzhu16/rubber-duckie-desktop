import { EventEmitter } from 'node:events';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { expect, it, vi } from 'vitest';
import { createLocalSpeech } from '../server/local-speech';

class FakeStream extends EventEmitter {
  setEncoding() {}
  write(value: string, callback?: (error?: Error | null) => void) {
    this.writes.push(value);
    this.onWrite?.(value);
    callback?.();
    return true;
  }
  onWrite?: (value: string) => void;
  writes: string[] = [];
}

class FakeProcess extends EventEmitter {
  stdout = new FakeStream();
  stderr = new FakeStream();
  stdin = new FakeStream();
  killed = false;
  kill() { this.killed = true; return true; }
  respond(id: number, wav = tinyWavBase64()) {
    this.stdout.emit('data', `${JSON.stringify({ id, wav })}\n`);
  }
}

function tinyWavBase64() {
  const wav = Buffer.alloc(46);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(38, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24_000, 24);
  wav.writeUInt32LE(48_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2, 40);
  return wav.toString('base64');
}

function fixture() {
  const workers: FakeProcess[] = [];
  const adapter = createLocalSpeech({ python: 'python', modelDirectory: 'models' }, () => {
    const worker = new FakeProcess();
    workers.push(worker);
    return worker as unknown as ChildProcessWithoutNullStreams;
  });
  return { adapter, workers };
}

it('prepares without synthesizing a phrase and reuses that worker for queued speech', async () => {
  const { adapter, workers } = fixture();
  const preparing = adapter.prepare(new AbortController().signal);
  const speaking = adapter.synthesize('hello', new AbortController().signal);
  expect(workers[0].stdin.writes.map((line) => JSON.parse(line)))
    .toEqual([{ id: 1, type: 'prepare', text: '' }]);
  workers[0].stdout.emit('data', '{"id":1,"ready":true}\n');
  await preparing;
  expect(JSON.parse(workers[0].stdin.writes[1])).toEqual({ id: 2, type: 'synthesize', text: 'hello' });
  workers[0].respond(2); await speaking;
  expect(workers).toHaveLength(1);
  adapter.dispose();
});

it('aborting active preparation restarts queued speech and ignores stale readiness', async () => {
  const { adapter, workers } = fixture();
  const controller = new AbortController();
  const preparing = adapter.prepare(controller.signal);
  const rejected = expect(preparing).rejects.toThrow('aborted');
  const speaking = adapter.synthesize('hello', new AbortController().signal);
  controller.abort(); await rejected;
  expect(workers[0].killed).toBe(true);
  expect(workers).toHaveLength(2);
  workers[0].stdout.emit('data', '{"id":1,"ready":true}\n');
  workers[1].respond(2); await speaking;
  adapter.dispose();
});

it('cancelling queued preparation does not interrupt active synthesis', async () => {
  const { adapter, workers } = fixture();
  const speaking = adapter.synthesize('hello', new AbortController().signal);
  const controller = new AbortController();
  const preparing = adapter.prepare(controller.signal);
  const rejected = expect(preparing).rejects.toThrow('aborted');
  controller.abort(); await rejected;
  expect(workers[0].killed).toBe(false);
  workers[0].respond(1); await speaking;
  expect(workers[0].stdin.writes).toHaveLength(1);
  adapter.dispose();
});

it('requires an explicit readiness acknowledgement for preparation', async () => {
  const { adapter, workers } = fixture();
  const preparing = adapter.prepare(new AbortController().signal);
  const rejected = expect(preparing).rejects.toThrow('confirm readiness');
  workers[0].respond(1); await rejected;
  adapter.dispose();
});

it('does not spawn for an aborted preparation and rejects preparation after disposal', async () => {
  const { adapter, workers } = fixture();
  const controller = new AbortController(); controller.abort();
  await expect(adapter.prepare(controller.signal)).rejects.toThrow('aborted');
  expect(workers).toHaveLength(0);
  adapter.dispose();
  await expect(adapter.prepare(new AbortController().signal)).rejects.toThrow('disposed');
});

it('keeps one worker alive across requests and returns decoded WAV bytes', async () => {
  const { adapter, workers } = fixture();
  const first = adapter.synthesize('hello', new AbortController().signal);
  workers[0].respond(1);
  expect(await first).toEqual(new Uint8Array(Buffer.from(tinyWavBase64(), 'base64')));
  const second = adapter.synthesize('again', new AbortController().signal);
  workers[0].respond(2);
  await second;
  expect(workers).toHaveLength(1);
  adapter.dispose();
});

it('kills an active generation on abort and ignores stale output', async () => {
  const { adapter, workers } = fixture();
  const controller = new AbortController();
  const first = adapter.synthesize('cancel me', controller.signal);
  const rejected = expect(first).rejects.toThrow('aborted');
  controller.abort();
  await rejected;
  expect(workers[0].killed).toBe(true);
  const next = adapter.synthesize('fresh request', new AbortController().signal);
  expect(workers).toHaveLength(2);
  workers[0].respond(1, 'c3RhbGU=');
  workers[1].respond(2);
  await next;
  adapter.dispose();
});

it('bounds queued work and rejects outstanding calls on dispose', async () => {
  const { adapter, workers } = fixture();
  const first = adapter.synthesize('one', new AbortController().signal);
  const queued = [
    adapter.synthesize('two', new AbortController().signal),
    adapter.synthesize('three', new AbortController().signal),
    adapter.synthesize('four', new AbortController().signal),
  ];
  await expect(adapter.synthesize('overflow', new AbortController().signal)).rejects.toThrow('full');
  const firstRejected = expect(first).rejects.toThrow('disposed');
  const queuedRejected = Promise.all(queued.map((request) => expect(request).rejects.toThrow('disposed')));
  adapter.dispose();
  await firstRejected;
  await queuedRejected;
  expect(workers[0].killed).toBe(true);
});

it('rejects malformed WAV data and oversized worker frames', async () => {
  const { adapter, workers } = fixture();
  const malformed = adapter.synthesize('bad wav', new AbortController().signal);
  const malformedRejected = expect(malformed).rejects.toThrow('invalid WAV');
  workers[0].respond(1, 'bm90IHdhdg==');
  await malformedRejected;

  const oversized = adapter.synthesize('large frame', new AbortController().signal);
  const oversizedRejected = expect(oversized).rejects.toThrow('frame size limit');
  workers[0].stdout.emit('data', `${'x'.repeat(4 * 1024 * 1024 + 1)}\n`);
  await oversizedRejected;
  adapter.dispose();
});

it('rejects pending requests on worker startup and stdin errors', async () => {
  const missing = createLocalSpeech({ python: 'python', modelDirectory: 'models' }, () => { throw new Error('spawn ENOENT'); });
  await expect(missing.synthesize('hello', new AbortController().signal)).rejects.toThrow('ENOENT');

  const { adapter, workers } = fixture();
  const request = adapter.synthesize('hello', new AbortController().signal);
  const rejected = expect(request).rejects.toThrow('send a request');
  workers[0].stdin.emit('error', new Error('EPIPE'));
  await rejected;
  adapter.dispose();
});

it('times out an active request and rejects the rest of the queue', async () => {
  vi.useFakeTimers();
  try {
    const { adapter } = fixture();
    const active = adapter.synthesize('slow', new AbortController().signal);
    const queued = adapter.synthesize('waiting', new AbortController().signal);
    const activeRejected = expect(active).rejects.toThrow('timed out');
    const queuedRejected = expect(queued).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(120_000);
    await activeRejected;
    await queuedRejected;
    adapter.dispose();
  } finally {
    vi.useRealTimers();
  }
});
