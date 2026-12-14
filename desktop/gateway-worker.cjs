const path = require('node:path');
const { protectProcessTree } = require('./process-job.cjs');

const root = path.resolve(__dirname, '..');
process.chdir(root);
/** @type {Awaited<ReturnType<typeof import('../server/development.ts').startDevelopmentServer>> | undefined} */
let gateway;
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try { await gateway?.close(); } finally { process.exit(0); }
}
process.on('disconnect', () => { void close(); });
process.on('message', (message) => { if (message === 'close') void close(); });

async function start() {
  await protectProcessTree();
  const fixture = process.argv.includes('--fixture');
  const { startDevelopmentServer } = await import('../server/development.ts');
  gateway = await startDevelopmentServer(fixture ? { DUCKIE_PORT: '0',
    DUCKIE_PROVIDERS_MODULE: path.join(root, 'tests/browser/providers.ts'),
  } : { ...process.env, DUCKIE_PORT: '0' }, fixture, true);
  if (!process.connected) { await close(); return; }
  process.send?.({ type: 'ready', origin: gateway.origin });
}
void start().catch(() => {
  if (process.connected) process.send?.({ type: 'error' }, () => process.exit(1));
  else process.exit(1);
});
