const lineLimit = 64 * 1024;

function parseEvent(data: string) {
  const unreadable = () => new Error('Local model sent an unreadable stream frame.');
  let event;
  try { event = JSON.parse(data); } catch { throw unreadable(); }
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw unreadable();
  if (event.error) throw new Error('Local model stream failed.');
  if (!Array.isArray(event.choices)) throw unreadable();
  return event;
}

/** Reads chat-completion SSE incrementally, including frames split across network chunks. */
export async function* readCompletions(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      if (pending.length > lineLimit || lines.some((line) => line.length > lineLimit)) {
        throw new Error('Local model stream line exceeded the 64K character limit.');
      }
      if (done && pending) lines.push(pending);
      for (const line of lines) {
        signal.throwIfAborted();
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue; // Keep-alive frames carry no payload.
        if (data === '[DONE]') return;
        const event = parseEvent(data);
        const text = event.choices?.[0]?.delta?.content;
        if (typeof text === 'string') yield text;
      }
      if (done) throw new Error('Local model disconnected before completing its reply.');
    }
  } finally { try { await reader.cancel(); } catch { /* Already errored or aborted. */ } finally { reader.releaseLock(); } }
}
