import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateWav } from './transcription.ts';
import { MAX_TRANSCRIPT_CHARACTERS, MAX_WAV_BYTES } from '../src/audio-limits.ts';

export const timedOut = () => new Error('Local transcription took longer than two minutes. Try a shorter clip.');

/** Runs offline Faster Whisper on bounded PCM held in memory, terminating the worker on cancellation. */
export async function transcribeLocal(wav: Uint8Array, options: { python: string; model: string },
  signal: AbortSignal, spawnWorker: (python: string, worker: string, model: string) =>
    ChildProcessWithoutNullStreams = startWorker): Promise<string> {
  validateWav(wav);
  signal.throwIfAborted();
  const worker = fileURLToPath(new URL('./whisper_worker.py', import.meta.url));
  const child = spawnWorker(options.python, worker, options.model);
  const deadline = AbortSignal.timeout(120000);
  const active = AbortSignal.any([signal, deadline]);
  return await new Promise<string>((resolve, reject) => {
    let output = '';
    let failure: Error | undefined;
    const abort = () => { child.kill(); };
    active.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
      if (output.length > 256000) { failure = new Error('Transcript exceeded its limit.'); child.kill(); }
    });
    child.stderr.on('data', () => { /* Native diagnostics stay out of conversation and filesystem logs. */ });
    child.stdin.on('error', () => { failure ??= new Error('Could not send audio to local transcription.'); });
    child.once('error', () => { failure = new Error('Could not start the local speech Python environment.'); });
    child.once('close', (code) => {
      active.removeEventListener('abort', abort);
      if (active.aborted) { reject(signal.aborted ? signal.reason : timedOut()); return; }
      if (failure || code !== 0) { reject(failure ?? new Error('Local transcription failed. Check speech setup.')); return; }
      try {
        const result = JSON.parse(output);
        if (typeof result.text !== 'string' || result.text.length > MAX_TRANSCRIPT_CHARACTERS) throw new Error('Invalid transcript.');
        resolve(result.text);
      } catch { reject(new Error('Local transcription returned an invalid response.')); }
    });
    child.stdin.end(wav);
  });
}

function startWorker(python: string, worker: string, model: string) {
  return spawn(python, ['-u', worker, model, String(MAX_WAV_BYTES)], {
    windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1' },
  });
}
