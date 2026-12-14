import { expect, it, vi } from 'vitest';
import { createEngineReadiness } from '../src/engine-readiness';

function fixture() {
  const lifetime = new AbortController();
  const jobs: { signal: AbortSignal; resolve(): void; reject(error: Error): void }[] = [];
  const changed = vi.fn();
  const controller = createEngineReadiness({ signal: lifetime.signal, changed,
    prepare: (signal) => new Promise<void>((resolve, reject) => { jobs.push({ signal, resolve, reject }); }) });
  return { controller, jobs, changed, lifetime };
}

it('coalesces preparation and keeps success until the engine epoch changes', async () => {
  const { controller, jobs } = fixture();
  controller.observeEpoch(1); controller.prepare(); controller.prepare();
  expect(jobs).toHaveLength(1);
  jobs[0].resolve(); await Promise.resolve();
  expect(controller.state).toBe('ready'); controller.prepare(true);
  expect(jobs).toHaveLength(1);
  controller.observeEpoch(2); controller.prepare(); expect(jobs).toHaveLength(2);
  jobs[1].resolve(); await Promise.resolve();
});

it('keeps a failure until explicit retry and recovers from cancellation', async () => {
  const { controller, jobs } = fixture();
  controller.prepare(); jobs[0].reject(new Error('Unavailable')); await Promise.resolve();
  controller.prepare(); expect(jobs).toHaveLength(1);
  expect(controller.failure).toMatchObject({ message: 'Unavailable' });
  controller.prepare(true); jobs[1].reject(new DOMException('Stopped', 'AbortError')); await Promise.resolve();
  expect(controller.state).toBe('idle'); controller.prepare();
  jobs[2].resolve(); await Promise.resolve(); expect(controller.state).toBe('ready');
});

it('ignores an old success while replacement engines are still warming', async () => {
  const { controller, jobs } = fixture();
  controller.observeEpoch(1); controller.prepare(); controller.observeEpoch(2); controller.prepare();
  expect(jobs[0].signal.aborted).toBe(true);
  jobs[0].resolve(); await Promise.resolve(); expect(controller.state).toBe('preparing');
  jobs[1].resolve(); await Promise.resolve(); expect(controller.state).toBe('ready');
});

it('aborts on disposal and never notifies the departed UI with a late result', async () => {
  const { controller, jobs, changed, lifetime } = fixture();
  controller.prepare(); lifetime.abort(); changed.mockClear();
  jobs[0].resolve(); await Promise.resolve();
  expect(jobs[0].signal.aborted).toBe(true); expect(changed).not.toHaveBeenCalled();
  controller.prepare(); expect(jobs).toHaveLength(1);
});
