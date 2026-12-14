export interface MediaHost {
  source(): MediaSource;
  audio(): HTMLAudioElement;
  url(source: MediaSource): string;
  revoke(url: string): void;
}
const browserHost: MediaHost = {
  source: () => new MediaSource(), audio: () => new Audio(),
  url: (source) => URL.createObjectURL(source), revoke: (url) => URL.revokeObjectURL(url),
};

/** Plays incoming MP3 bytes through the existing analyser, releasing media resources on every exit. */
export async function playMediaStream(body: ReadableStream<Uint8Array>, context: AudioContext,
  analyser: AnalyserNode, signal: AbortSignal, onStart: () => void, host = browserHost) {
  const reader = body.getReader();
  const media = host.audio();
  const source = host.source();
  const url = host.url(source);
  let node: MediaElementAudioSourceNode | undefined;
  const events = new AbortController();
  const lifetime = AbortSignal.any([signal, events.signal, AbortSignal.timeout(30000)]);
  const cancel = () => { media.pause(); void reader.cancel().catch(() => {}); };
  lifetime.addEventListener('abort', cancel, { once: true });
  try {
    lifetime.throwIfAborted();
    node = context.createMediaElementSource(media);
    node.connect(analyser);
    const opened = waitEvent(source, 'sourceopen', lifetime);
    const ended = waitEvent(media, 'ended', lifetime);
    void ended.catch((error) => { if (!lifetime.aborted) events.abort(error); });
    media.addEventListener('playing', onStart, { once: true, signal: events.signal });
    media.src = url;
    await opened;
    const buffer = source.addSourceBuffer('audio/mpeg');
    const playing = media.play();
    void playing.catch(() => { events.abort(new Error('Voice playback could not start.')); });
    await appendAudio(reader, buffer, lifetime);
    source.endOfStream();
    await playing;
    await ended;
  } finally {
    events.abort(); lifetime.removeEventListener('abort', cancel);
    media.pause(); media.removeAttribute('src'); media.load();
    node?.disconnect(); host.revoke(url);
    await reader.cancel().catch(() => { /* The stream may already have failed or been cancelled. */ });
    reader.releaseLock();
  }
}

async function appendAudio(reader: ReadableStreamDefaultReader<Uint8Array>, buffer: SourceBuffer,
  signal: AbortSignal) {
  while (true) {
    signal.throwIfAborted();
    const { value, done } = await reader.read();
    signal.throwIfAborted();
    if (done) return;
    const updated = waitEvent(buffer, 'updateend', signal);
    try { buffer.appendBuffer(value.slice().buffer); }
    catch (error) { void updated.catch(() => {}); throw error; }
    await updated;
  }
}

function waitEvent(target: EventTarget, name: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      target.removeEventListener(name, ready); target.removeEventListener('error', failed);
      signal.removeEventListener('abort', aborted);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('Voice playback failed.')); };
    const aborted = () => { cleanup(); reject(signal.reason); };
    target.addEventListener(name, ready, { once: true });
    target.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', aborted, { once: true });
    if (signal.aborted) aborted();
  });
}
