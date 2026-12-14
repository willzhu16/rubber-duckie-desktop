const { spawn } = require('node:child_process');
const path = require('node:path');

/** Establishes crash cleanup before providers may launch any engine; failure prevents desktop startup. */
function protectProcessTree() {
  if (process.platform !== 'win32') return Promise.resolve();
  const executable = path.join(__dirname, 'bin', 'duckie-process-job.exe');
  const helper = spawn(executable, [String(process.pid)],
  // Detached keeps the guardian outside libuv's kill-on-parent-exit job, avoiding circular job teardown.
  { detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => { helper.kill(); fail(); }, 15000);
    const fail = () => {
      clearTimeout(timer);
      reject(new Error('Could not establish Windows process cleanup. Duckie cannot start safely.'));
    };
    helper.once('error', fail);
    helper.once('exit', fail);
    helper.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (output.length > 1024) { helper.kill(); fail(); return; }
      if (output.trim() !== 'READY') return;
      clearTimeout(timer);
      helper.stdout.removeAllListeners('data');
      // Do not kill the helper on normal quit: it must outlive the host to close the job handle.
      helper.stdout.destroy();
      helper.unref();
      resolve(undefined);
    });
  });
}

module.exports = { protectProcessTree };
