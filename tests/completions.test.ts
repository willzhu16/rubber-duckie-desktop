import { expect, it, vi } from 'vitest';
import { readCompletions } from '../server/completions';

async function collect(payload: string) {
  const output: string[] = [];
  for await (const text of readCompletions(new Response(payload).body!, new AbortController().signal)) {
    output.push(text);
  }
  return output;
}

it.each(['null', 'false', '42', '[]', '{}', '{"choices":null}'])(
  'rejects malformed provider payload %s with a readable error', async (payload) => {
    await expect(collect(`data: ${payload}\ndata: [DONE]\n`)).rejects.toThrow('unreadable stream frame');
  },
);

it('accepts role-only deltas and usage frames alongside text', async () => {
  await expect(collect('data: {"choices":[{"delta":{"role":"assistant","content":null}}]}\n'
    + 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n'
    + 'data: {"choices":[],"usage":{"total_tokens":12}}\ndata: [DONE]\n')).resolves.toEqual(['Hello']);
});

it('bounds individual lines rather than the combined network chunk', async () => {
  await expect(collect(':' + ' '.repeat(64 * 1024 - 1) + '\n'
    + ': heartbeat\n'.repeat(10000) + 'data: [DONE]\n')).resolves.toEqual([]);
});

it('rejects an oversized complete line received in one network chunk', async () => {
  await expect(collect(':' + ' '.repeat(64 * 1024) + '\ndata: [DONE]\n'))
    .rejects.toThrow('stream line exceeded');
});

it('reports a provider error without returning its private details', async () => {
  await expect(collect('data: {"error":{"message":"private provider details"}}\n'))
    .rejects.toThrow('Local model stream failed.');
});

it.each(['', '\n'])('rejects an oversized provider line with terminator %j', async (ending) => {
  const cancel = vi.fn();
  const encoder = new TextEncoder();
  const chunks = ['data: ', 'x'.repeat(64 * 1024), ending];
  const body = new ReadableStream<Uint8Array>({ pull(controller) {
    if (chunks.length) controller.enqueue(encoder.encode(chunks.shift()!));
    else controller.close();
  }, cancel });
  const stream = readCompletions(body, new AbortController().signal);
  await expect(stream.next()).rejects.toThrow('stream line exceeded');
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});

it('discards text delivered after the caller cancels a pending read', async () => {
  const controller = new AbortController();
  const body = new ReadableStream<Uint8Array>({ pull(stream) {
    controller.abort();
    stream.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Stale"}}]}\n'));
  } });
  const stream = readCompletions(body, controller.signal);
  try { await expect(stream.next()).rejects.toMatchObject({ name: 'AbortError' }); }
  finally { await stream.return(); }
  expect(body.locked).toBe(false);
});
