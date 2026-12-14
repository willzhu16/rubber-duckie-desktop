interface Dependencies {
  unlock(): Promise<void>;
  turn(signal: AbortSignal): Promise<boolean>;
  cancel(): void;
  failed(error: unknown): void;
  ended(): void;
}

/** Owns hands-free turn sequencing so stopped or replaced sessions cannot resume listening. */
export function createTalkSession(dependencies: Dependencies) {
  let active: AbortController | undefined;
  function stop() {
    if (!active) return;
    active.abort(); active = undefined; dependencies.cancel();
  }
  async function run(current: AbortController) {
    try {
      await dependencies.unlock();
      while (active === current && !current.signal.aborted) {
        if (!await dependencies.turn(current.signal)) break;
      }
    } catch (error) {
      if (active === current && !current.signal.aborted) dependencies.failed(error);
    } finally {
      if (active === current) { active = undefined; dependencies.ended(); }
    }
  }
  return { stop, start() {
    stop();
    const current = new AbortController(); active = current;
    return run(current);
  } };
}
