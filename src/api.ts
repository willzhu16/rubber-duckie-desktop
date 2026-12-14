import type { Envelope, Message, Mode } from './types';

const unavailable = 'Local Duckie service is unavailable.';

/** Identifies this page to the gateway so its Stop releases only its own work. */
export const clientHeaders: Readonly<Record<string, string>> = Object.freeze({
  'X-Duckie-Client': '1', 'X-Duckie-Window': crypto.randomUUID(),
});

/** A cancelled server operation surfaces like a local abort, so callers treat it as intentional. */
function failure(error: { code: string; message: string } | null | undefined): Error {
  if (error?.code === 'CANCELLED') return new DOMException(error.message, 'AbortError');
  return new Error(error?.message ?? unavailable);
}

/** Reads a gateway envelope; a proxy or restarting dev server may answer with something else. */
async function envelope<T>(response: Response): Promise<Envelope<T> | undefined> {
  try { return await response.json() as Envelope<T>; } catch { return undefined; }
}

/** Sends only to the companion's same-origin loopback gateway. */
export async function request<T>(path: string, body?: BodyInit, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { method: 'POST', body, signal, headers: { ...clientHeaders } });
  const result = await envelope<T>(response);
  if (!result || result.error || !response.ok || result.data === null || result.data === undefined) {
    throw failure(result?.error);
  }
  return result.data;
}

/** Streams visible text while keeping model configuration on the server. */
export async function* stream(messages: Message[], mode: Mode, signal: AbortSignal) {
  const response = await fetch('/api/chat', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...clientHeaders },
    body: JSON.stringify({ messages, mode }) });
  if (!response.ok) throw failure((await envelope<never>(response))?.error);
  if (!response.body) throw new Error('No response stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n'); pending = lines.pop() ?? '';
      if (done && pending) lines.push(pending);
      for (const line of lines) {
        if (!line) continue;
        let event: Envelope<{ text?: string; done?: boolean }> | null;
        try { event = JSON.parse(line); }
        catch { throw new Error('Duckie received an unreadable reply. Please try again.'); }
        if (event?.error) throw failure(event.error);
        if (typeof event?.data?.text === 'string') {
          if (event.data.text) yield event.data.text;
        } else if (event?.data?.done !== true) {
          throw new Error('Duckie received an unreadable reply. Please try again.');
        }
        if (event.data.done === true) return;
      }
      if (done) throw new Error('The local reply was interrupted. Please try again.');
    }
  } finally {
    try { await reader.cancel(); } finally { reader.releaseLock(); }
  }
}
