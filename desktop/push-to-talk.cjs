const { ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');

/** @param {import('electron').BrowserWindow} win @param {string} origin */
function installShortcut(win, origin) {
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let active;
  function stop() {
    const child = active;
    active = undefined;
    child?.kill();
  }
  win.webContents.on('did-start-loading', stop);
  win.once('closed', () => { stop(); ipcMain.removeHandler('duckie:shortcut'); });
  ipcMain.handle('duckie:shortcut', (event, enabled) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame
      || new URL(event.senderFrame.url).origin !== origin || typeof enabled !== 'boolean') {
      throw new Error('Invalid shortcut request');
    }
    stop();
    if (!enabled) return;
    return new Promise((resolve, reject) => {
      const child = spawn(path.join(__dirname, 'bin', 'duckie-push-to-talk.exe'), [], { windowsHide: true });
      active = child;
      const timeout = setTimeout(() => child.kill(), 5000);
      child.on('error', reject);
      child.once('close', () => {
        clearTimeout(timeout);
        reject(new Error('Shortcut unavailable'));
        if (active !== child) return;
        active = undefined;
        if (!win.isDestroyed()) win.webContents.send('duckie:shortcut', 'lost');
      });
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (active !== child || win.isDestroyed()) return;
        if (line === 'ready') { clearTimeout(timeout); resolve(undefined); }
        if (line === 'press' || line === 'release') win.webContents.send('duckie:shortcut', line);
      });
    });
  });
}

module.exports = { installShortcut };
