interface Dependencies {
  transcribe(wav: ArrayBuffer, signal: AbortSignal): Promise<{ text: string }>;
  changed(text: string): void;
  failed(): void;
}

/** Keeps one preview request in flight and only the newest pending audio snapshot. */
export function createLiveTranscript(dependencies: Dependencies) {
  const controller = new AbortController();
  let pending: ArrayBuffer | undefined;
  let running = false;
  let finishing = false;
  let drained: Promise<void> = Promise.resolve();
  async function drain() {
    running = true;
    try {
      while (pending && !controller.signal.aborted && !finishing) {
        const audio = pending; pending = undefined;
        const result = await dependencies.transcribe(audio, controller.signal);
        if (!controller.signal.aborted && !finishing) dependencies.changed(result.text);
      }
    } catch {
      if (!controller.signal.aborted) { dependencies.failed(); controller.abort(); }
      pending = undefined;
    } finally { running = false; }
  }
  return {
    offer(wav: ArrayBuffer) {
      if (controller.signal.aborted || finishing) return;
      pending = wav;
      if (!running) drained = drain();
    },
    /** Drops queued previews and waits for the active engine request before final transcription. */
    finish() { finishing = true; pending = undefined; return drained; },
    stop() { controller.abort(); pending = undefined; },
  };
}
