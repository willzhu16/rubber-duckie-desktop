import { afterEach, expect, it, vi } from 'vitest';
import { createEngineLease, LEASE_MS } from '../server/engine-lease';

afterEach(() => vi.useRealTimers());
it('expires disconnected workers once within the documented bound', async () => {
  vi.useFakeTimers(); let stops = 0; const lease = createEngineLease(() => { stops += 1; });
  await vi.advanceTimersByTimeAsync(LEASE_MS); expect(stops).toBe(0);
  await vi.advanceTimersByTimeAsync(5000); expect(stops).toBe(1);
  await vi.advanceTimersByTimeAsync(LEASE_MS * 2); expect(stops).toBe(1); lease.dispose();
});
it('survives a hidden tab whose heartbeat browsers throttle to once a minute', async () => {
  vi.useFakeTimers(); let stops = 0; const lease = createEngineLease(() => { stops += 1; });
  for (let pulse = 0; pulse < 10; pulse++) { await vi.advanceTimersByTimeAsync(60000); lease.heartbeat(); }
  expect(stops).toBe(0); lease.dispose();
});
it('renews a live window and supports returning after expiration', async () => {
  vi.useFakeTimers(); let stops = 0; const lease = createEngineLease(() => { stops += 1; });
  for (let pulse = 0; pulse < 10; pulse++) { await vi.advanceTimersByTimeAsync(10000); lease.heartbeat(); }
  expect(stops).toBe(0); await vi.advanceTimersByTimeAsync(LEASE_MS + 5000); expect(stops).toBe(1);
  lease.heartbeat(); await vi.advanceTimersByTimeAsync(LEASE_MS + 5000); expect(stops).toBe(2); lease.dispose();
});
it('removes its timer when the gateway shuts down', async () => {
  vi.useFakeTimers(); let stops = 0; const lease = createEngineLease(() => { stops += 1; });
  lease.dispose(); await vi.advanceTimersByTimeAsync(LEASE_MS * 2); expect(stops).toBe(0);
});
