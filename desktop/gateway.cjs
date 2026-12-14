const { fork } = require('node:child_process');
const path = require('node:path');

/** Owns an isolated engine worker so native Chromium jobs do not participate in engine cleanup. */
/** @param {boolean} fixture @param {() => void} exited */
async function startDesktopGateway(fixture, exited) {
  const child = fork(path.join(__dirname, 'gateway-worker.cjs'), fixture ? ['--fixture'] : [], {
    execPath: process.execPath, execArgv: [], windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const origin = await waitForOrigin(child);
  child.once('exit', exited);
  return { origin, close: () => closeWorker(child) };
}

/** @param {import('node:child_process').ChildProcess} child @returns {Promise<string>} */
function waitForOrigin(child) {
  return new Promise((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer); child.kill();
      reject(new Error('Duckie could not start its protected local gateway. Rebuild and check local setup.'));
    };
    const timer = setTimeout(fail, 20000);
    child.once('error', fail); child.once('exit', fail);
    const messageReceived = (/** @type {import('node:child_process').Serializable} */ message) => {
      if (!message || typeof message !== 'object' || !('type' in message)) return;
      if (message.type === 'error') { fail(); return; }
      if (message.type !== 'ready' || !('origin' in message) || typeof message.origin !== 'string'
        || !/^http:\/\/127\.0\.0\.1:\d+$/.test(message.origin)) return;
      clearTimeout(timer); child.removeListener('exit', fail);
      child.removeListener('message', messageReceived);
      resolve(message.origin);
    };
    child.on('message', messageReceived);
  });
}

/** @param {import('node:child_process').ChildProcess} child @returns {Promise<void>} */
function closeWorker(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill(), 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    if (child.connected) child.send('close', () => {});
    else child.kill();
  });
}

module.exports = { startDesktopGateway };
