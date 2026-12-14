import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process';

/** Controllable child process, with real streams and lifecycle events but no native executable. */
export function childProcess() {
  const events = new EventEmitter();
  const child = Object.assign(events, {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), killed: false,
    kill() { this.killed = true; queueMicrotask(() => events.emit('close', null)); return true; },
  });
  return { child, process: child as unknown as ChildProcess,
    piped: child as unknown as ChildProcessWithoutNullStreams };
}
