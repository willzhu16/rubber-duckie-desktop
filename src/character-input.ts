const limit = 20 * 1024 * 1024;

function validateSize(size: number) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > limit) {
    throw new Error('Choose a nonempty character model no larger than 20 MiB.');
  }
}

async function readResponse(response: Response, signal: AbortSignal): Promise<ArrayBuffer> {
  if (!response.body) throw new Error('Character model could not be loaded.');
  const reader = response.body.getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  try {
    if (!response.ok) throw new Error('Character model could not be loaded.');
    const declared = response.headers.get('Content-Length');
    if (declared !== null) validateSize(Number(declared));
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (!value.length) continue;
      size += value.length;
      validateSize(size);
      pieces.push(value);
    }
    validateSize(size);
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const piece of pieces) { bytes.set(piece, offset); offset += piece.length; }
    return bytes.buffer;
  } finally {
    try { await reader.cancel(); } catch { /* Fetch may already have failed or been aborted. */ }
    finally { reader.releaseLock(); }
  }
}

/** Bound selected files and same-origin model downloads before the renderer decodes them. */
export async function readCharacterModel(model: File | string, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  if (typeof model !== 'string') {
    validateSize(model.size);
    const bytes = await model.arrayBuffer();
    signal.throwIfAborted();
    return bytes;
  }
  const url = new URL(model, document.baseURI);
  if (url.origin !== location.origin) throw new Error('Choose a local GLB file or a model served by Duckie.');
  const response = await fetch(url, { signal, redirect: 'error' });
  return readResponse(response, signal);
}
