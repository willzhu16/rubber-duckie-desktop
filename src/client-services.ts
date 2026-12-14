import { clientHeaders, request, stream } from './api';
import { decodeAudioFile } from './audio-input';
import { createGatewayVoice } from './local-voice';
import { createMicrophone } from './microphone';
import type { Message, Mode } from './types';

export interface Microphone {
  start(options?: { automatic?: boolean; started?(): void; partial?(wav: ArrayBuffer): void;
    previewFailed?(): void }): Promise<ArrayBuffer>;
  stop(): void;
  cancel(): void;
}
export interface Playback {
  update(text: string, complete?: boolean): void;
  speak(text: string): Promise<void>;
  finished(): Promise<void>;
  stop(): void;
  unlock(): Promise<void>;
  dispose(): Promise<void>;
}
export interface ServiceStatus {
  model: boolean; microphone: boolean; voice: boolean;
  /** Changes whenever the server stopped its engines. */
  epoch?: number;
  labels?: { chat: string; voice: string; transcription: string };
}
export interface ClientServices {
  createMicrophone(): Microphone;
  decodeAudioFile(file: File): Promise<ArrayBuffer>;
  createPlayback(changed: (state: 'loading' | 'speaking' | 'idle') => void, failed: (message: string) => void): Playback;
  stream(messages: Message[], mode: Mode, signal: AbortSignal): AsyncIterable<string>;
  transcribe(wav: ArrayBuffer, signal: AbortSignal): Promise<{ text: string }>;
  heartbeat(): Promise<ServiceStatus>;
  prepare(signal: AbortSignal): Promise<void>;
  close(): void;
}
export type ClientFactory = (defaults: ClientServices) => Partial<ClientServices>;

export async function loadClientServices(): Promise<ClientServices> {
  const defaults: ClientServices = {
    createMicrophone, decodeAudioFile, createPlayback: createGatewayVoice, stream,
    transcribe: (wav, signal) => request('/api/transcriptions', wav, signal),
    heartbeat: () => request('/api/heartbeat'),
    prepare: (signal) => request('/api/prepare', undefined, signal),
    close() {
      void fetch('/api/stop', { method: 'POST', keepalive: true, headers: { ...clientHeaders } })
        .catch(() => { /* The gateway lease also releases owned engines. */ });
    },
  };
  const id = import.meta.env.VITE_DUCKIE_CLIENT;
  if (!id) return defaults;
  const modules = import.meta.glob<ClientFactory>('./clients/*.ts', { import: 'default' });
  const load = modules[`./clients/${id}.ts`];
  if (!load) throw new Error(`Unknown browser client adapter: ${id}`);
  const factory = await load();
  return { ...defaults, ...factory(defaults) };
}
