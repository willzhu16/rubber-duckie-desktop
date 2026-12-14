import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { LEASE_MS } from './engine-lease.ts';
import { MAX_WAV_BYTES } from '../src/audio-limits.ts';
import { validateWav } from './transcription.ts';
import { parseChat } from './policy.ts';
import type { Message, Mode } from '../src/types.ts';

interface Dependencies {
  origin: string;
  modelReady: boolean;
  microphoneReady: boolean;
  voiceReady?: boolean;
  labels?: { chat: string; voice: string; transcription: string };
  synthesize?(text: string, signal: AbortSignal): Promise<Uint8Array>;
  stream(messages: Message[], mode: Mode, signal: AbortSignal): AsyncIterable<string>;
  transcribe(wav: Uint8Array, signal: AbortSignal): Promise<string>;
  heartbeat(): void;
  stop(): void;
  /** Increments whenever owned engines are stopped, so a window knows to warm them again. */
  epoch?(): number;
  prepare?(signal: AbortSignal): Promise<void>;
}

/** Refuses foreign pages and DNS rebinding before any local model or microphone work. */
export function permitted(request: { host?: string; origin?: string; token?: string }, origin: string) {
  return request.host === new URL(origin).host && request.origin === origin && request.token === '1';
}

async function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('Request exceeded the size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

type Lane = 'conversation' | 'speech' | 'prepare';
interface Operation { controller: AbortController; settled: Promise<void>; owner?: string }

/** How long a new request waits for a just-cancelled operation to unwind before reporting BUSY. */
export const HANDOFF_MS = 2000;

/** Optional per-page identity, so one window's Stop cannot cancel another window's turn. */
function windowOf(request: IncomingMessage) {
  const value = request.headers['x-duckie-window'];
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : undefined;
}

/** Routes only explicit same-origin companion operations; offers no filesystem or tool endpoint. */
export function createGateway(dependencies: Dependencies) {
  // Speech may run alongside text generation; each engine still has one bounded slot.
  const active = new Map<Lane, Operation>();
  const windows = new Map<string, number>();
  return async (request: IncomingMessage, response: ServerResponse) => {
    const requestId = randomUUID();
    response.setHeader('Cache-Control', 'no-store');
    const reply = (status: number, data: unknown, error: { code: string; message: string } | null) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ data, error, requestId }));
    };
    if (request.method !== 'POST' || !permitted({ host: request.headers.host,
      origin: request.headers.origin, token: request.headers['x-duckie-client'] as string }, dependencies.origin)) {
      reply(403, null, { code: 'FORBIDDEN', message: 'Use the local Duckie window.' }); return;
    }
    const route = request.url;
    const owner = windowOf(request);
    const now = Date.now();
    for (const [id, seen] of windows) if (now - seen > LEASE_MS) windows.delete(id);
    if (owner) windows.set(owner, now);
    if (route === '/api/heartbeat') {
      dependencies.heartbeat();
      reply(200, { model: dependencies.modelReady, microphone: dependencies.microphoneReady,
        voice: Boolean(dependencies.voiceReady), labels: dependencies.labels, epoch: dependencies.epoch?.() }, null); return;
    }
    if (route === '/api/stop') {
      // A window releases only its own work. Engines stop once no other live window is using them.
      for (const operation of active.values()) {
        if (!owner || operation.owner === owner) operation.controller.abort();
      }
      if (owner) windows.delete(owner);
      if (!owner || !windows.size) dependencies.stop();
      reply(200, {}, null); return;
    }
    if (!['/api/chat', '/api/transcriptions', '/api/speech', '/api/prepare'].includes(route ?? '')) {
      reply(404, null, { code: 'NOT_FOUND', message: 'Unknown operation.' }); return;
    }
    const lane = route === '/api/prepare' ? 'prepare' : route === '/api/speech' ? 'speech' : 'conversation';
    // A cancelled request keeps its slot until the engine observes the abort; a follow-up sent
    // immediately after cancelling (Stop then Send, or a new reply's first phrase) waits for that.
    const previous = active.get(lane);
    if (previous?.controller.signal.aborted) await Promise.race([previous.settled, delay(HANDOFF_MS)]);
    if (active.has(lane)) { reply(429, null, { code: 'BUSY', message: 'Finish or cancel the current turn first.' }); return; }
    const controller = new AbortController();
    let settle!: () => void;
    const operation: Operation = { controller, owner, settled: new Promise<void>((resolve) => { settle = resolve; }) };
    active.set(lane, operation);
    const timeout = setTimeout(() => controller.abort(new Error('Local operation took longer than three minutes.')), 180000);
    response.once('close', () => controller.abort());
    try {
      dependencies.heartbeat();
      const body = await readBody(request, route === '/api/transcriptions' ? MAX_WAV_BYTES : 100000);
      controller.signal.throwIfAborted();
      if (route === '/api/prepare') {
        await dependencies.prepare?.(controller.signal);
        controller.signal.throwIfAborted();
        reply(200, { ready: true }, null);
      } else if (route === '/api/speech') {
        const { text } = JSON.parse(body.toString('utf8'));
        if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new Error('Invalid speech text.');
        if (!dependencies.synthesize) throw new Error('Local voice is not configured.');
        const wav = await dependencies.synthesize(text, controller.signal);
        controller.signal.throwIfAborted();
        reply(200, { wav: Buffer.from(wav).toString('base64') }, null);
      } else if (route === '/api/chat') {
        const { messages, mode } = parseChat(JSON.parse(body.toString('utf8')));
        response.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        for await (const text of dependencies.stream(messages, mode, controller.signal)) {
          if (controller.signal.aborted) break;
          response.write(JSON.stringify({ data: { text }, error: null, requestId }) + '\n');
        }
        controller.signal.throwIfAborted();
        response.end(JSON.stringify({ data: { done: true }, error: null, requestId }) + '\n');
      } else {
        validateWav(body);
        const text = await dependencies.transcribe(body, controller.signal);
        controller.signal.throwIfAborted();
        reply(200, { text }, null);
      }
    } catch (error) {
      if (response.destroyed) return;
      // An adapter's cleanup error must not replace the window cancellation or gateway deadline.
      const cause = controller.signal.aborted ? controller.signal.reason : error;
      const cancelled = cause instanceof Error && cause.name === 'AbortError';
      const failure = { code: cancelled ? 'CANCELLED' : 'LOCAL_OPERATION_FAILED',
        message: cause instanceof Error ? cause.message : 'Local operation failed.' };
      if (!response.headersSent) reply(422, null, failure);
      else response.end(JSON.stringify({ data: null, error: failure, requestId }) + '\n');
    } finally {
      clearTimeout(timeout);
      if (active.get(lane) === operation) active.delete(lane);
      settle();
    }
  };
}
