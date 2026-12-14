const { app, powerMonitor } = require('electron');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

/** Records bounded startup evidence without changing native window behavior or storing conversation data. */
/** @param {import('electron').BrowserWindow} win */
function installWindowDiagnostics(win) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  win.once('show', () => {
    timer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const snapshot = { recordedAt: new Date().toISOString(), topmost: win.isAlwaysOnTop(),
        visible: win.isVisible(), focusable: win.isFocusable(), bounds: win.getBounds(),
        idle: powerMonitor.getSystemIdleState(60), electron: process.versions.electron,
        windows: os.release(), version: app.getVersion() };
      void saveSnapshot(snapshot).catch(() => {
        // Diagnostics must not prevent the companion from running if its profile cannot be written.
        console.error('Duckie could not save native startup diagnostics.');
      });
    }, 250);
  });
  win.once('closed', () => clearTimeout(timer));
}

/** @param {{ topmost: boolean }} snapshot */
async function saveSnapshot(snapshot) {
  const directory = path.join(app.getPath('userData'), 'diagnostics');
  await mkdir(directory, { recursive: true });
  const content = JSON.stringify(snapshot, null, 2);
  await writeFile(path.join(directory, 'window-startup.json'), content);
  if (!snapshot.topmost) await writeFile(path.join(directory, 'window-topmost-failure.json'), content);
}

module.exports = { installWindowDiagnostics };
