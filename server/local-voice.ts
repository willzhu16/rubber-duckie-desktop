import { spawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalSpeech } from './local-speech.ts';

const detached = new AbortController().signal;
type SpawnVoice = (command: string, args: string[], options: SpawnOptionsWithoutStdio) =>
  ChildProcessWithoutNullStreams;

/** Settles as soon as the caller cancels, leaving the underlying work to finish and be discarded. */
export function abandonable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Owns the shared Kokoro worker and allows it to restart after the companion closes. */
export function createVoice(options: { python?: string; modelDirectory?: string; speaker?: string },
  spawnWorker: SpawnVoice = spawn) {
  let worker: ReturnType<typeof createLocalSpeech> | undefined;
  function start() {
    const { python, modelDirectory } = options;
    if (!python || !modelDirectory) throw new Error('Configure the local Kokoro voice first.');
    const workerPath = fileURLToPath(new URL(options.speaker ? './kokoro_speaker.py'
      : './kokoro_worker.py', import.meta.url));
    return createLocalSpeech({ python, modelDirectory, workerPath }, (python, path, directory) =>
      spawnWorker(python, ['-X', 'utf8', '-u', path, resolve(directory),
        ...(options.speaker ? [options.speaker] : [])], {
        windowsHide: true, stdio: 'pipe', env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      }));
  }
  if (options.speaker && !/^\d+$/.test(options.speaker)) throw new Error('DUCKIE_KOKORO_SPEAKER must be a nonnegative integer.');
  return {
    label: options.speaker ? `Kokoro speaker ${options.speaker}` : 'Kokoro Heart',
    configured: Boolean(options.python && options.modelDirectory),
    async prepare(signal: AbortSignal) {
      worker ??= start();
      await worker.prepare(signal);
    },
    async synthesize(text: string, signal: AbortSignal): Promise<Uint8Array> {
      signal.throwIfAborted();
      worker ??= start();
      // The shared worker restarts Kokoro when an in-flight clip is aborted. Interrupting Duckie is
      // routine, so abandon the short clip instead and keep the loaded voice warm for the next reply.
      return abandonable(worker.synthesize(text, detached), signal);
    },
    stop() { worker?.dispose(); worker = undefined; },
  };
}
