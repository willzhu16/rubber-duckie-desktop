/**
 * Window silence that releases owned engines. Browsers throttle timers in hidden tabs to about once
 * a minute, so this must comfortably exceed 60 seconds or a background window would lose its warm model.
 */
export const LEASE_MS = 150000;

/** Stops owned inference after a disconnected window and can be renewed when a window returns. */
export function createEngineLease(stop: () => void) {
  let lastSeen = Date.now();
  let expired = false;
  const timer = setInterval(() => {
    if (!expired && Date.now() - lastSeen > LEASE_MS) { expired = true; stop(); }
  }, 5000);
  return {
    heartbeat() { lastSeen = Date.now(); expired = false; },
    dispose() { clearInterval(timer); },
  };
}
