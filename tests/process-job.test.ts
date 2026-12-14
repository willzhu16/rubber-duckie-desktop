import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

it.skipIf(process.platform !== 'win32')('does not keep an otherwise finished host alive', async () => {
  const host = spawn(process.execPath, [resolve('tests/fixtures/process-owner.cjs'), '--natural-exit'],
    { windowsHide: true, stdio: 'ignore' });
  try {
    await expect.poll(() => host.exitCode, { timeout: 3000 }).toBe(0);
  } finally { host.kill(); }
}, 5000);

it.skipIf(process.platform !== 'win32')('kills children and grandchildren after a hard host kill', async () => {
  const host = spawn(process.execPath, [resolve('tests/fixtures/process-owner.cjs')],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const unrelated = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'],
    { windowsHide: true, stdio: 'ignore' });
  let descendants: { child: number; grandchild: number } | undefined;
  try {
    descendants = await new Promise<{ child: number; grandchild: number }>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Process fixture did not become ready.')), 15000);
      host.once('error', reject);
      host.once('exit', () => { clearTimeout(timer); reject(new Error('Process fixture exited early.')); });
      host.stdout.on('data', (chunk) => {
        output += chunk.toString();
        if (!output.includes('\n')) return;
        clearTimeout(timer); resolve(JSON.parse(output.trim()));
      });
    });
    expect(alive(descendants.child)).toBe(true); expect(alive(descendants.grandchild)).toBe(true);
    host.kill('SIGKILL');
    await expect.poll(() => alive(descendants!.child), { timeout: 5000 }).toBe(false);
    await expect.poll(() => alive(descendants!.grandchild), { timeout: 5000 }).toBe(false);
    expect(alive(unrelated.pid!)).toBe(true);
  } finally {
    unrelated.kill();
    host.kill();
    for (const pid of Object.values(descendants ?? {})) {
      try { process.kill(pid); } catch { /* Already reaped by the job. */ }
    }
  }
}, 20000);
