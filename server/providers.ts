import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Message, Mode } from '../src/types.ts';
import { createLocalModel } from './local-model.ts';
import { createVoice } from './local-voice.ts';
import { transcribeLocal } from './local-transcription.ts';
import { transcribe } from './transcription.ts';
import { createGateway } from './gateway.ts';

interface Engine {
  label: string;
  configured: boolean;
  prepare?(signal: AbortSignal): Promise<void>;
  stop?(): void;
}
export interface ChatProvider extends Engine {
  stream(messages: Message[], mode: Mode, signal: AbortSignal): AsyncIterable<string>;
}
export interface VoiceProvider extends Engine {
  synthesize(text: string, signal: AbortSignal): Promise<Uint8Array>;
}
export interface TranscriptionProvider extends Engine {
  transcribe(wav: Uint8Array, signal: AbortSignal): Promise<string>;
}
export interface Providers {
  chat: ChatProvider;
  voice: VoiceProvider;
  transcription: TranscriptionProvider;
}
export type ProviderFactory = (env: NodeJS.ProcessEnv) => Partial<Providers> | Promise<Partial<Providers>>;

/** Only the local operator's startup configuration can load executable adapter code. */
export async function loadProviders(env: NodeJS.ProcessEnv): Promise<Providers> {
  const python = env.DUCKIE_SPEECH_PYTHON;
  const directory = env.DUCKIE_WHISPER_DIRECTORY;
  let selected: Partial<Providers> = {};
  if (env.DUCKIE_PROVIDERS_MODULE) {
    const module = await import(pathToFileURL(resolve(env.DUCKIE_PROVIDERS_MODULE)).href);
    if (typeof module.default !== 'function') throw new Error('Provider module must export a default factory.');
    selected = await module.default(env);
    if (!selected || typeof selected !== 'object') throw new Error('Provider factory must return an object.');
  }
  const providers: Providers = {
    chat: selected.chat ?? { label: 'llama.cpp', ...createLocalModel({
      binary: env.DUCKIE_LLAMA_BIN || 'llama-server', model: env.DUCKIE_LLAMA_MODEL,
    }) },
    voice: selected.voice ?? createVoice({ python, modelDirectory: env.DUCKIE_KOKORO_DIRECTORY, speaker: env.DUCKIE_KOKORO_SPEAKER }),
    transcription: selected.transcription ?? (python && directory ? {
      label: 'Faster Whisper', configured: true,
      transcribe: (wav, signal) => transcribeLocal(wav, { python, model: directory }, signal),
    } : {
      label: 'whisper.cpp', configured: Boolean(env.DUCKIE_WHISPER_MODEL),
      transcribe: (wav, signal) => transcribe(wav, {
        binary: env.DUCKIE_WHISPER_BIN || 'whisper-cli', model: env.DUCKIE_WHISPER_MODEL,
      }, signal),
    }),
  };
  const methods = { chat: 'stream', voice: 'synthesize', transcription: 'transcribe' } as const;
  for (const key of Object.keys(methods) as (keyof Providers)[]) {
    const provider = providers[key];
    if (!provider || typeof provider.label !== 'string' || !provider.label.trim()
      || typeof provider.configured !== 'boolean' || typeof Reflect.get(provider, methods[key]) !== 'function'
      || (provider.prepare !== undefined && typeof provider.prepare !== 'function')
      || (provider.stop !== undefined && typeof provider.stop !== 'function')) {
      throw new Error(`Invalid ${key} provider. Check its label, readiness, methods and lifecycle hooks.`);
    }
  }
  return providers;
}

const stops = new WeakMap<Providers, number>();

/** Counts engine shutdowns (Stop, lease expiry) so open windows can warm them again. */
export function engineEpoch(providers: Providers) { return stops.get(providers) ?? 0; }

export function stopProviders(providers: Providers) {
  stops.set(providers, engineEpoch(providers) + 1);
  for (const provider of Object.values(providers) as Engine[]) {
    try { provider.stop?.(); }
    catch { console.error(`Could not stop provider: ${provider.label}`); }
  }
}

export function createProviderGateway(origin: string, providers: Providers, heartbeat: () => void) {
  const { chat, voice, transcription } = providers;
  return createGateway({ origin, modelReady: chat.configured, voiceReady: voice.configured,
    microphoneReady: transcription.configured,
    labels: { chat: chat.label, voice: voice.label, transcription: transcription.label },
    stream: (messages, mode, signal) => chat.stream(messages, mode, signal),
    synthesize: (text, signal) => voice.synthesize(text, signal),
    transcribe: (wav, signal) => transcription.transcribe(wav, signal),
    async prepare(signal) {
      await Promise.all([chat, voice, transcription].filter((provider) => provider.configured)
        .map((provider) => provider.prepare?.(signal)));
    },
    heartbeat, stop: () => stopProviders(providers), epoch: () => engineEpoch(providers),
  });
}
