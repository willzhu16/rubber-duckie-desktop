import { afterEach, expect, it, vi } from 'vitest';
import { readCharacterModel } from '../src/character-input';
import { glbCharacter } from '../src/glb-character';
import { animatedGlb } from './fixtures/animated-glb';

const limit = 20 * 1024 * 1024;
const signal = () => new AbortController().signal;

function serve(response: Response) {
  vi.stubGlobal('document', { baseURI: 'http://127.0.0.1:5191/' });
  vi.stubGlobal('location', { origin: 'http://127.0.0.1:5191' });
  const fetch = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

it('rejects an oversized character file before reading or decoding it', async () => {
  const arrayBuffer = vi.fn().mockRejectedValue(new Error('Read oversized file'));
  const file = { size: limit + 1, arrayBuffer } as unknown as File;
  const provider = glbCharacter('Oversized character', file);
  await expect(provider.mount({} as HTMLElement, new AbortController().signal)).rejects.toThrow('20 MiB');
  expect(arrayBuffer).not.toHaveBeenCalled();
});

it('accepts a selected model at the size limit and rejects an empty file', async () => {
  const file = new File([new Uint8Array(limit)], 'large.glb');
  expect((await readCharacterModel(file, signal())).byteLength).toBe(limit);
  await expect(readCharacterModel(new File([], 'empty.glb'), signal())).rejects.toThrow('nonempty');
});

it('discards a file read that finishes after the character selection is cancelled', async () => {
  let finish!: (bytes: ArrayBuffer) => void;
  const file = { size: 20, arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => { finish = resolve; }) };
  const controller = new AbortController();
  const pending = readCharacterModel(file as File, controller.signal);
  controller.abort();
  finish(new ArrayBuffer(20));
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

it('does not read a file for an already cancelled selection', async () => {
  const arrayBuffer = vi.fn();
  const controller = new AbortController();
  controller.abort();
  await expect(readCharacterModel({ size: 20, arrayBuffer } as unknown as File, controller.signal))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(arrayBuffer).not.toHaveBeenCalled();
});

it('loads a same-origin profile model without following redirects', async () => {
  const bytes = new Uint8Array(animatedGlb());
  const response = new Response(bytes);
  const fetch = serve(response);
  const controller = new AbortController();
  const loaded = await readCharacterModel('/characters/triangle.glb', controller.signal);
  expect(new Uint8Array(loaded)).toEqual(bytes);
  expect(fetch.mock.calls[0][0].href).toBe('http://127.0.0.1:5191/characters/triangle.glb');
  expect(fetch.mock.calls[0][1]).toEqual({ signal: controller.signal, redirect: 'error' });
  expect(response.body!.locked).toBe(false);
});

it('refuses a foreign character URL before fetching it', async () => {
  const fetch = serve(new Response());
  await expect(readCharacterModel('https://example.org/character.glb', signal()))
    .rejects.toThrow('local GLB file');
  expect(fetch).not.toHaveBeenCalled();
});

it('cancels a model download as soon as its advertised length exceeds the limit', async () => {
  const cancel = vi.fn();
  const response = new Response(new ReadableStream({ cancel }), {
    headers: { 'Content-Length': String(limit + 1) },
  });
  serve(response);
  await expect(readCharacterModel('/large.glb', signal())).rejects.toThrow('20 MiB');
  expect(cancel).toHaveBeenCalledOnce();
  expect(response.body!.locked).toBe(false);
});

it.each([undefined, '1'])('bounds a streamed model even with content length %s', async (declared) => {
  const cancel = vi.fn();
  const chunks = [new Uint8Array(limit), new Uint8Array(1)];
  const body = new ReadableStream<Uint8Array>({ pull(controller) {
    if (chunks.length) controller.enqueue(chunks.shift()!);
  }, cancel });
  const response = new Response(body, { headers: declared ? { 'Content-Length': declared } : {} });
  serve(response);
  await expect(readCharacterModel('/large.glb', signal())).rejects.toThrow('20 MiB');
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});

it('rejects an empty model response', async () => {
  serve(new Response(new Uint8Array()));
  await expect(readCharacterModel('/empty.glb', signal())).rejects.toThrow('nonempty');
});

it('releases a failed download and reports its load error', async () => {
  const cancel = vi.fn();
  const body = new ReadableStream({ cancel });
  serve(new Response(body, { status: 404 }));
  await expect(readCharacterModel('/missing.glb', signal())).rejects.toThrow('could not be loaded');
  expect(cancel).toHaveBeenCalledOnce();
});

it('releases the reader when a model download fails midstream', async () => {
  const body = new ReadableStream<Uint8Array>({ pull(controller) {
    controller.error(new Error('Connection lost'));
  } });
  serve(new Response(body));
  await expect(readCharacterModel('/broken.glb', signal())).rejects.toThrow('Connection lost');
  expect(body.locked).toBe(false);
});

it('discards a download chunk delivered after selection cancellation', async () => {
  const controller = new AbortController();
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ pull(stream) {
    controller.abort();
    stream.enqueue(new Uint8Array([1]));
  }, cancel });
  serve(new Response(body));
  await expect(readCharacterModel('/late.glb', controller.signal))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});
