export type Message = Transcript;
export interface ModelProvider {
  stream(messages: Message[], signal: AbortSignal): AsyncIterable<string>;
  prepare?(signal: AbortSignal): Promise<void>;
}
export type Mode = 'rubber-duck' | 'debug' | 'casual';
export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
export interface Transcript { role: 'user' | 'assistant'; content: string }
export interface Snapshot { phase: Phase; messages: Transcript[]; error?: string; completed?: boolean }
export interface Envelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
  requestId: string;
}
