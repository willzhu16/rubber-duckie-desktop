import { afterEach, describe, expect, it, vi } from 'vitest';
import { transcribeLocal } from '../server/local-transcription';
import { encodeWav } from '../src/wav';
import { childProcess } from './fixtures/process';

function fixture(signal = new AbortController().signal) {
  const worker = childProcess();
  const wav = new Uint8Array(encodeWav(new Float32Array(100), 16000));
  const pending = transcribeLocal(wav, { python: 'python', model: 'model' }, signal, () => worker.piped);
  return { ...worker, pending };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('transcription worker lifecycle', () => {
  it('collects a split UTF-8 response from the worker', async () => {
    const test = fixture();
    const bytes = Buffer.from(JSON.stringify({ text: 'A duck 🦆' }));
    for (const byte of bytes) test.child.stdout.write(Buffer.from([byte]));
    test.child.emit('close', 0);
    await expect(test.pending).resolves.toBe('A duck 🦆');
  });
  it('preserves a long recording transcript for review instead of silently truncating it', async () => {
    const test = fixture(); const text = 'x'.repeat(12000);
    test.child.stdout.write(JSON.stringify({ text })); test.child.emit('close', 0);
    await expect(test.pending).resolves.toBe(text);
  });
  it.each(['not json', '{"text":false}', JSON.stringify({ text: 'x'.repeat(32001) })])(
    'rejects invalid worker output %#', async (output) => {
      const test = fixture(); test.child.stdout.write(output); test.child.emit('close', 0);
      await expect(test.pending).rejects.toThrow('invalid response');
    });
  it('kills an over-producing worker', async () => {
    const test = fixture(); test.child.stdout.write('x'.repeat(256001));
    await expect(test.pending).rejects.toThrow('limit'); expect(test.child.killed).toBe(true);
  });
  it('kills an active worker on cancellation', async () => {
    const controller = new AbortController(); const test = fixture(controller.signal);
    controller.abort(); await expect(test.pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(test.child.killed).toBe(true);
  });
  it('handles executable failures without leaking their paths', async () => {
    const test = fixture(); test.child.emit('error', new Error('secret path')); test.child.emit('close', -1);
    await expect(test.pending).rejects.toThrow('Could not start the local speech Python environment');
  });
  it('rejects crashes instead of treating empty output as a transcript', async () => {
    const test = fixture(); test.child.emit('close', 1);
    await expect(test.pending).rejects.toThrow('Local transcription failed');
  });
  it('explains a worker that exceeds its deadline instead of reporting a bare abort', async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const test = fixture(); deadline.abort(new DOMException('Timed out', 'TimeoutError'));
    await expect(test.pending).rejects.toThrow('longer than two minutes');
    expect(test.child.killed).toBe(true);
  });
});
