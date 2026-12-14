import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { run } from '../server/process';
import { transcribeLocal } from '../server/local-transcription';
import { encodeWav } from '../src/wav';

const worker = fileURLToPath(new URL('./fixtures/native-worker.cjs', import.meta.url));
it('observes a real child process exit', async () => {
  await expect(run(process.execPath, [worker], new AbortController().signal)).resolves.toBeUndefined();
});
it('rejects a real nonzero exit', async () => {
  await expect(run(process.execPath, [worker, 'fail'], new AbortController().signal)).rejects.toThrow('failed');
});
it('terminates a real owned child on cancellation', async () => {
  const controller = new AbortController();
  const pending = run(process.execPath, [worker, 'wait'], controller.signal);
  controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});
it('moves bounded audio through real stdin/stdout without a Python install or model', async () => {
  const wav = new Uint8Array(encodeWav(new Float32Array(100), 16000));
  const transcript = await transcribeLocal(wav, { python: 'unused', model: 'unused' },
    new AbortController().signal, () => spawn(process.execPath, [worker, 'transcribe'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }));
  expect(transcript).toBe(`Received ${wav.length} bytes`);
});
