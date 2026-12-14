const path = require('node:path');
const { existsSync } = require('node:fs');
const readline = require('node:readline');

process.chdir(path.resolve(__dirname, '..'));
const commands = readline.createInterface({ input: process.stdin });
/** @type {Awaited<ReturnType<typeof import('../server/development.ts').startDevelopmentServer>> | undefined} */
let gateway;
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try { await gateway?.close(); } finally { process.exit(0); }
}
commands.once('close', () => { void close(); });
commands.once('line', async (command) => {
  if (command !== 'start') { await close(); return; }
  try {
    const settings = process.env.DUCKIE_SETTINGS_FILE;
    if (settings && existsSync(settings)) process.loadEnvFile(settings);
    const { startDevelopmentServer } = await import('../server/development.ts');
    gateway = await startDevelopmentServer({ ...process.env, DUCKIE_PORT: '0' }, false, true);
    if (closing) { await gateway.close(); return; }
    process.stdout.write(JSON.stringify({ origin: gateway.origin }) + '\n');
    commands.on('line', () => { void close(); });
  } catch {
    process.stderr.write('Duckie gateway startup failed. Check local engine settings.\n');
    await close();
  }
});
