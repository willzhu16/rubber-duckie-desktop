interface Dependencies {
  prepare(signal: AbortSignal): Promise<void>;
  changed(): void;
  signal: AbortSignal;
}

/** Owns engine warm-up independently of the UI and rejects results from obsolete engine lifetimes. */
export function createEngineReadiness(dependencies: Dependencies) {
  let state: 'idle' | 'preparing' | 'ready' | 'failed' = 'idle';
  let failure: unknown;
  let epoch: number | undefined;
  let active: AbortController | undefined;
  function reset() {
    active?.abort(); active = undefined; state = 'idle'; failure = undefined;
  }
  async function run(current: AbortController) {
    try {
      await dependencies.prepare(AbortSignal.any([dependencies.signal, current.signal]));
      if (active === current && !dependencies.signal.aborted) state = 'ready';
    } catch (error) {
      if (active !== current || dependencies.signal.aborted) return;
      state = (error as { name?: string })?.name === 'AbortError' ? 'idle' : 'failed';
      failure = state === 'failed' ? error : undefined;
    } finally {
      if (active === current) {
        active = undefined;
        if (!dependencies.signal.aborted) dependencies.changed();
      }
    }
  }
  dependencies.signal.addEventListener('abort', reset, { once: true });
  return {
    get state() { return state; }, get failure() { return failure; }, reset,
    observeEpoch(next: number | undefined) {
      if (next === undefined || next === epoch) return;
      if (epoch !== undefined) reset();
      epoch = next;
    },
    prepare(retry = false) {
      if (retry && state === 'failed') reset();
      if (state !== 'idle' || dependencies.signal.aborted) return;
      active = new AbortController(); state = 'preparing';
      dependencies.changed(); void run(active);
    },
  };
}
