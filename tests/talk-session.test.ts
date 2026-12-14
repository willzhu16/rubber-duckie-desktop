import { expect, it, vi } from 'vitest';
import { createTalkSession } from '../src/talk-session';

it('does not acquire the microphone after Stop during audio unlock', async () => {
  let unlock!: () => void;
  const turn = vi.fn(async () => true), ended = vi.fn(), cancel = vi.fn();
  const session = createTalkSession({ unlock: () => new Promise<void>((resolve) => { unlock = resolve; }),
    turn, ended, cancel, failed: vi.fn() });
  const running = session.start(); session.stop(); unlock(); await running;
  expect(turn).not.toHaveBeenCalled(); expect(ended).not.toHaveBeenCalled(); expect(cancel).toHaveBeenCalledOnce();
});

it('runs one turn at a time and ends when the turn declines to continue', async () => {
  const turn = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const ended = vi.fn();
  const session = createTalkSession({ unlock: async () => {}, turn, ended, cancel: vi.fn(), failed: vi.fn() });
  await session.start(); expect(turn).toHaveBeenCalledTimes(2); expect(ended).toHaveBeenCalledOnce();
});

it('aborts replaced turns and discards their late failures', async () => {
  const jobs: { signal: AbortSignal; resolve(value: boolean): void; reject(error: Error): void }[] = [];
  const failed = vi.fn(), ended = vi.fn();
  const session = createTalkSession({ unlock: async () => {}, cancel: vi.fn(), failed, ended,
    turn: (signal) => new Promise<boolean>((resolve, reject) => jobs.push({ signal, resolve, reject })) });
  const first = session.start(); await Promise.resolve();
  const second = session.start(); await Promise.resolve();
  expect(jobs[0].signal.aborted).toBe(true);
  jobs[0].reject(new Error('Obsolete')); await first;
  expect(failed).not.toHaveBeenCalled(); expect(ended).not.toHaveBeenCalled();
  jobs[1].resolve(false); await second; expect(ended).toHaveBeenCalledOnce();
});

it('reports current failures and ends the session once', async () => {
  const failed = vi.fn(), ended = vi.fn();
  const session = createTalkSession({ unlock: async () => {}, cancel: vi.fn(), failed, ended,
    turn: async () => { throw new Error('Microphone disconnected'); } });
  await session.start(); expect(failed).toHaveBeenCalledOnce(); expect(ended).toHaveBeenCalledOnce();
});

it('can restart after a failed session without retaining its failure', async () => {
  const failed = vi.fn(), ended = vi.fn();
  const turn = vi.fn().mockRejectedValueOnce(new Error('Device lost')).mockResolvedValueOnce(false);
  const session = createTalkSession({ unlock: async () => {}, turn, failed, ended, cancel: vi.fn() });
  await session.start(); await session.start();
  expect(turn).toHaveBeenCalledTimes(2);
  expect(failed).toHaveBeenCalledOnce(); expect(ended).toHaveBeenCalledTimes(2);
});

it('does not repeat a stopped turn after it resolves successfully', async () => {
  let finish!: (again: boolean) => void;
  const turn = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  const ended = vi.fn();
  const session = createTalkSession({ unlock: async () => {}, turn, ended, failed: vi.fn(), cancel: vi.fn() });
  const running = session.start(); await Promise.resolve();
  session.stop(); finish(true); await running;
  expect(turn).toHaveBeenCalledOnce(); expect(ended).not.toHaveBeenCalled();
});
