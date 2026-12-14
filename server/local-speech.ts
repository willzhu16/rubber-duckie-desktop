import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type WorkerResponse = { id: number; wav?: string; ready?: boolean; error?: string };
type PendingRequest = {
  id: number;
  text: string;
  type: 'synthesize' | 'prepare';
  resolve: (audio: Uint8Array) => void;
  reject: (error: Error) => void;
  signal: AbortSignal;
  abort: () => void;
  timeout: ReturnType<typeof setTimeout>;
};
type ProcessFactory = (python: string, workerPath: string, modelDirectory: string) =>
  ChildProcessWithoutNullStreams;
type SpeechOptions = { python: string; modelDirectory: string; workerPath?: string };

const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const MAX_WAV_BYTES = 3 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 120_000;
const MAX_PENDING_REQUESTS = 4;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Creates a persistent local Kokoro worker for speech synthesis without paid services. */
export function createLocalSpeech(
  options: SpeechOptions,
  processFactory: ProcessFactory = startWorker,
): {
  synthesize(text: string, signal: AbortSignal): Promise<Uint8Array>;
  prepare(signal: AbortSignal): Promise<void>;
  dispose(): void;
} {
  return new LocalSpeechController(options, processFactory);
}

class LocalSpeechController {
  private child: ChildProcessWithoutNullStreams | undefined;
  private buffer = '';
  private nextId = 1;
  private active: PendingRequest | undefined;
  private disposed = false;
  private readonly queue: PendingRequest[] = [];
  private readonly python: string;
  private readonly modelDirectory: string;
  private readonly workerPath: string;

  private readonly processFactory: ProcessFactory;
  constructor(options: SpeechOptions, processFactory: ProcessFactory) {
    this.processFactory = processFactory;
    this.modelDirectory = options.modelDirectory;
    this.python = options.python;
    this.workerPath = options.workerPath ?? fileURLToPath(new URL('./kokoro_worker.py', import.meta.url));
  }

  synthesize(text: string, signal: AbortSignal): Promise<Uint8Array> {
    if (!text.trim()) return Promise.reject(new Error('Speech text must not be empty.'));
    return this.enqueue(text, signal, 'synthesize');
  }

  async prepare(signal: AbortSignal): Promise<void> {
    await this.enqueue('', signal, 'prepare');
  }

  private enqueue(text: string, signal: AbortSignal, type: PendingRequest['type']): Promise<Uint8Array> {
    if (this.disposed) return Promise.reject(new Error('Local speech adapter is disposed.'));
    if (signal.aborted) return Promise.reject(new Error('Speech request was aborted.'));
    if (this.queue.length + (this.active ? 1 : 0) >= MAX_PENDING_REQUESTS) {
      return Promise.reject(new Error('Local speech queue is full.'));
    }
    return new Promise((resolveRequest, rejectRequest) => {
      const request = this.createRequest(text, signal, type, resolveRequest, rejectRequest);
      signal.addEventListener('abort', request.abort, { once: true });
      this.queue.push(request);
      this.pump();
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopChild();
    this.rejectAll(new Error('Local speech adapter is disposed.'));
  }

  private createRequest(
    text: string,
    signal: AbortSignal,
    type: PendingRequest['type'],
    resolveRequest: (audio: Uint8Array) => void,
    rejectRequest: (error: Error) => void,
  ): PendingRequest {
    const request = {} as PendingRequest;
    const abort = () => this.abortRequest(request);
    const timeout = setTimeout(() => this.timeoutRequest(request), REQUEST_TIMEOUT_MS);
    Object.assign(request, {
      id: this.nextId++, text, type, resolve: resolveRequest, reject: rejectRequest, signal, abort, timeout,
    });
    return request;
  }

  private abortRequest(request: PendingRequest): void {
    const queuedIndex = this.queue.indexOf(request);
    if (queuedIndex >= 0) this.queue.splice(queuedIndex, 1);
    if (this.active === request) {
      this.active = undefined;
      this.stopChild();
    }
    this.finish(request, new Error('Speech request was aborted.'));
    this.pump();
  }

  private timeoutRequest(request: PendingRequest): void {
    if (this.active === request) this.fail(new Error('Local speech request timed out.'));
    else {
      const index = this.queue.indexOf(request);
      if (index >= 0) this.queue.splice(index, 1);
      this.finish(request, new Error('Local speech request timed out.'));
    }
  }

  private finish(request: PendingRequest, error?: Error, audio?: Uint8Array): void {
    clearTimeout(request.timeout);
    request.signal.removeEventListener('abort', request.abort);
    if (error) request.reject(error);
    else request.resolve(audio ?? new Uint8Array());
  }

  private rejectAll(error: Error): void {
    const requests = [...this.queue, ...(this.active ? [this.active] : [])];
    this.queue.length = 0;
    this.active = undefined;
    for (const request of requests) this.finish(request, error);
  }

  private stopChild(): void {
    const current = this.child;
    this.child = undefined;
    this.buffer = '';
    if (current && !current.killed) current.kill();
  }

  private fail(error: Error): void {
    this.stopChild();
    this.rejectAll(error);
  }

  private start(): void {
    try {
      const current = this.processFactory(this.python, this.workerPath, this.modelDirectory);
      this.child = current;
      current.stdout.setEncoding('utf8');
      current.stdout.on('data', (chunk: string) => this.readOutput(current, chunk));
      current.stderr.on('data', () => {});
      current.stdin.on('error', () => {
        if (this.child === current) {
          this.fail(new Error('Could not send a request to the local speech worker.'));
        }
      });
      current.on('error', () => {
        if (this.child === current) this.fail(new Error('Could not start the local speech worker.'));
      });
      current.on('exit', (code) => this.handleExit(current, code));
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private readOutput(current: ChildProcessWithoutNullStreams, chunk: string): void {
    if (this.child !== current) return;
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    if (newline < 0 && Buffer.byteLength(this.buffer, 'utf8') > MAX_FRAME_BYTES) {
      this.fail(new Error('Local speech worker response exceeded the frame size limit.'));
      return;
    }
    while (newline >= 0) {
      const frame = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (Buffer.byteLength(frame, 'utf8') > MAX_FRAME_BYTES) {
        this.fail(new Error('Local speech worker response exceeded the frame size limit.'));
        return;
      }
      const line = frame.trim();
      if (line) this.handleResponse(line);
      newline = this.buffer.indexOf('\n');
    }
    if (Buffer.byteLength(this.buffer, 'utf8') > MAX_FRAME_BYTES) {
      this.fail(new Error('Local speech worker response exceeded the frame size limit.'));
    }
  }

  private handleResponse(line: string): void {
    let response: WorkerResponse;
    try {
      response = JSON.parse(line) as WorkerResponse;
    } catch {
      this.fail(new Error('Local speech worker returned invalid JSON.'));
      return;
    }
    if (!this.active || response.id !== this.active.id) return;
    const request = this.active;
    this.active = undefined;
    if (response.error) this.finish(request, new Error(response.error));
    else if (request.type === 'prepare') {
      this.finish(request, response.ready === true ? undefined : new Error('Local voice did not confirm readiness.'));
    } else if (response.wav) {
      try {
        this.finish(request, undefined, this.decodeWav(response.wav));
      } catch (error) {
        this.finish(request, error instanceof Error ? error : new Error(String(error)));
      }
    } else this.finish(request, new Error('Local speech worker returned no audio.'));
    this.pump();
  }

  private decodeWav(encoded: string): Uint8Array {
    if (encoded.length > MAX_FRAME_BYTES || !BASE64_PATTERN.test(encoded)) {
      throw new Error('Local speech worker returned invalid WAV data.');
    }
    const wav = Buffer.from(encoded, 'base64');
    if (!this.isWav(wav)) {
      throw new Error('Local speech worker returned invalid WAV data.');
    }
    return new Uint8Array(wav);
  }

  private isWav(wav: Buffer): boolean {
    return wav.length >= 44 && wav.length <= MAX_WAV_BYTES &&
      wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE' &&
      wav.readUInt32LE(4) + 8 === wav.length;
  }

  private handleExit(current: ChildProcessWithoutNullStreams, code: number | null): void {
    if (this.child !== current) return;
    if (!this.disposed && (this.active || this.queue.length)) {
      this.fail(new Error(`Local speech worker exited (${code ?? 'unknown'}).`));
    }
    if (this.child === current) this.child = undefined;
  }

  private pump(): void {
    if (this.disposed || this.active || this.queue.length === 0) return;
    if (!this.child) this.start();
    if (!this.child) return;
    this.active = this.queue.shift();
    if (!this.active) return;
    const request = this.active;
    const payload = { id: request.id, type: request.type, text: request.text };
    this.child.stdin.write(`${JSON.stringify(payload)}\n`, (error) => {
      if (error && this.active === request) {
        this.fail(new Error(`Could not send speech request ${request.id}.`));
      }
    });
  }
}

function startWorker(python: string, workerPath: string, modelDirectory: string) {
  return spawn(python, ['-u', workerPath, resolve(modelDirectory)], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}
