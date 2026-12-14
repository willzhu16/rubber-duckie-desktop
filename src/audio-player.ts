import { playMediaStream } from './media-playback';

export interface AudioPlayerHost {
  AudioContext: new () => AudioContext;
}

interface Playback {
  settled: boolean;
  resolve: () => void;
  reject: (error: unknown) => void;
  signal: AbortSignal;
  onAbort: () => void;
  source?: AudioBufferSourceNode;
  stopStream?: () => void;
}

/**
 * Creates a single-context Web Audio player for short WAV or MP3 clips.
 * Call `unlock` from a user gesture before playback when browser autoplay
 * policy requires it. A new `play` replaces the current clip; aborting, stopping,
 * or disposing settles its promise without allowing pending decode work to start.
 */
export function createAudioPlayer(host?: AudioPlayerHost) {
  let context: AudioContext | undefined;
  let analyser: AnalyserNode | undefined;
  let gain: GainNode | undefined;
  let samples = new Float32Array(0);
  let unlockPromise: Promise<void> | undefined;
  let current: Playback | undefined;
  let disposed = false;
  let disposePromise: Promise<void> | undefined;

  function finish(playback: Playback, failure?: { error: unknown }, stopSource = false) {
    if (playback.settled) return;
    playback.settled = true;
    playback.signal.removeEventListener('abort', playback.onAbort);
    playback.stopStream?.();
    if (playback.source) {
      playback.source.onended = null;
      if (stopSource) {
        try { playback.source.stop(); } catch { /* A source may not have started. */ }
      }
      try { playback.source.disconnect(); } catch { /* Disconnection is best effort. */ }
    }
    if (current === playback) current = undefined;
    if (failure === undefined) playback.resolve();
    else playback.reject(failure.error);
  }

  function stop() {
    if (current) finish(current, undefined, true);
  }

  function unlock(): Promise<void> {
    if (disposed) return Promise.reject(new Error('Audio player is disposed'));
    if (unlockPromise) return unlockPromise;
    try {
      if (!context) {
        const Context = host?.AudioContext ?? (typeof window !== 'undefined' ? window.AudioContext : undefined);
        if (!Context) throw new Error('Web Audio is not available in this environment');
        context = new Context();
        analyser = context.createAnalyser();
        analyser.fftSize = 256;
        gain = context.createGain();
        analyser.connect(gain);
        gain.connect(context.destination);
        samples = new Float32Array(analyser.fftSize);
      }
      unlockPromise = context.resume().then(() => {}).finally(() => { unlockPromise = undefined; });
      return unlockPromise;
    } catch (error) {
      return Promise.reject(error);
    }
  }

  function play(wav: Uint8Array, signal: AbortSignal, onStart?: () => void): Promise<void> {
    stop();
    if (disposed || signal.aborted) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const playback: Playback = {
        settled: false,
        resolve,
        reject,
        signal,
        onAbort: () => finish(playback, undefined, true),
      };
      current = playback;
      signal.addEventListener('abort', playback.onAbort, { once: true });
      void (async () => {
        try {
          await unlock();
          if (playback.settled || current !== playback || disposed) return;
          const audioData = wav.slice().buffer as ArrayBuffer;
          const decoded = await context!.decodeAudioData(audioData);
          if (playback.settled || current !== playback || disposed || signal.aborted) return;
          const source = context!.createBufferSource();
          playback.source = source;
          source.buffer = decoded;
          source.connect(analyser!);
          source.onended = () => finish(playback);
          source.start();
          onStart?.();
        } catch (error) {
          finish(playback, { error }, true);
        }
      })();
    });
  }

  function playStream(body: ReadableStream<Uint8Array>, signal: AbortSignal, onStart: () => void) {
    stop();
    if (disposed || signal.aborted) return body.cancel().catch(() => {});
    const controller = new AbortController();
    const active = AbortSignal.any([signal, controller.signal]);
    return new Promise<void>((resolve, reject) => {
      const playback: Playback = { settled: false, resolve, reject, signal,
        onAbort: () => finish(playback, undefined, true), stopStream: () => controller.abort() };
      current = playback;
      signal.addEventListener('abort', playback.onAbort, { once: true });
      void unlock().then(async () => {
        if (playback.settled) { await body.cancel(); return; }
        await playMediaStream(body, context!, analyser!, active, onStart);
        finish(playback);
      }).catch((error) => {
        void body.cancel().catch(() => { /* The media player may already own or have closed the reader. */ });
        finish(playback, { error });
      });
    });
  }

  function level(): number {
    if (!current || !analyser || current.settled || disposed) return 0;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    return Math.sqrt(sum / samples.length);
  }

  function dispose(): Promise<void> {
    if (disposePromise) return disposePromise;
    disposed = true;
    stop();
    try { analyser?.disconnect(); } catch { /* Disconnection is best effort. */ }
    try { gain?.disconnect(); } catch { /* Disconnection is best effort. */ }
    disposePromise = context ? context.close() : Promise.resolve();
    return disposePromise;
  }

  return { unlock, play, playStream, stop, level, dispose,
    supportsStreaming: () => typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg') };
}
