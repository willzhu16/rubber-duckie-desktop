const { spawn } = require('node:child_process');
const { protectProcessTree } = require('../../desktop/process-job.cjs');

void protectProcessTree().then(() => {
  if (process.argv.includes('--natural-exit')) {
    console.log('READY');
    return;
  }
  spawn(process.execPath, [require.resolve('./process-descendant.cjs')],
    { windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] });
  setInterval(() => {}, 1000);
}).catch(() => { process.exitCode = 1; });
