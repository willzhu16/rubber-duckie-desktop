const { app, BrowserWindow, ipcMain, screen, powerMonitor } = require('electron');
const path = require('node:path');
const { fitWindow } = require('./geometry.cjs');
const { installWindowDiagnostics } = require('./window-diagnostics.cjs');
const { installShortcut } = require('./push-to-talk.cjs');

/** Creates only the transparent pet surface; the page cannot access Node or arbitrary native APIs. */
/** @param {string} origin */
function createCompanionWindow(origin) {
  const area = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({ width: 204, height: 164,
    x: area.x + area.width - 224, y: area.y + area.height - 184,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false,
    resizable: false, maximizable: false, fullscreenable: false,
    show: false, title: 'Rubber Duckie',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  setCompanionOnTop(win, true);
  const trusted = (/** @type {import('electron').IpcMainEvent} */ event) => event.sender === win.webContents
    && event.senderFrame === win.webContents.mainFrame && new URL(event.senderFrame.url).origin === origin;
  const removeInteractions = installInteractions(win, trusted);
  const removePowerEvents = installPowerEvents(win);
  installShortcut(win, origin);
  installWindowDiagnostics(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.on('render-process-gone', () => win.close());
  win.once('closed', removeInteractions);
  win.once('closed', removePowerEvents);
  win.once('ready-to-show', () => { win.setIgnoreMouseEvents(true, { forward: true }); win.showInactive(); });
  void win.loadURL(origin).catch(() => win.close());
  return win;
}

/** @param {import('electron').BrowserWindow} win */
function installPowerEvents(win) {
  const interrupt = () => {
    if (!win.isDestroyed()) win.webContents.send('duckie:interrupt');
  };
  // Resume also interrupts in case the renderer was suspended before it processed the earlier event.
  powerMonitor.on('suspend', interrupt);
  powerMonitor.on('lock-screen', interrupt);
  powerMonitor.on('resume', interrupt);
  return () => {
    powerMonitor.removeListener('suspend', interrupt);
    powerMonitor.removeListener('lock-screen', interrupt);
    powerMonitor.removeListener('resume', interrupt);
  };
}

/** @param {import('electron').BrowserWindow} win
 * @param {(event: import('electron').IpcMainEvent) => boolean} trusted */
function installInteractions(win, trusted) {
  let expanded = false;
  let scale = 1;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let movement;
  const stopMoving = () => { clearInterval(movement); movement = undefined; };
  /** @type {Record<string, (event: import('electron').IpcMainEvent, value?: unknown) => void>} */
  const handlers = {
    'duckie:quit': (event) => { if (trusted(event)) app.quit(); },
    'duckie:interactive': (event, value) => {
      if (trusted(event) && typeof value === 'boolean' && !movement) {
        win.setIgnoreMouseEvents(!value, { forward: true });
      }
    },
    'duckie:expand': (event, value) => {
      if (!trusted(event) || typeof value !== 'boolean') return;
      expanded = value;
      const bounds = win.getBounds();
      win.setBounds(fitWindow(bounds, screen.getDisplayMatching(bounds).workArea, expanded, scale));
      win.setFocusable(expanded);
      if (expanded) win.focus();
    },
    'duckie:resize': (event, value) => {
      if (!trusted(event) || typeof value !== 'number' || !Number.isFinite(value)) return;
      scale = Math.max(.6, Math.min(1.8, value));
      const bounds = win.getBounds();
      win.setBounds(fitWindow(bounds, screen.getDisplayMatching(bounds).workArea, expanded, scale));
    },
    'duckie:begin-move': (event) => {
      if (!trusted(event)) return;
      stopMoving(); win.setIgnoreMouseEvents(false);
      const start = screen.getCursorScreenPoint(), bounds = win.getBounds();
      movement = setInterval(() => {
        const point = screen.getCursorScreenPoint();
        win.setPosition(bounds.x + point.x - start.x, bounds.y + point.y - start.y);
      }, 16);
    },
    'duckie:end-move': (event) => { if (trusted(event)) stopMoving(); },
  };
  for (const [name, handler] of Object.entries(handlers)) ipcMain.on(name, handler);
  win.on('blur', stopMoving);
  return () => {
    stopMoving();
    for (const [name, handler] of Object.entries(handlers)) ipcMain.removeListener(name, handler);
  };
}

/** Keeps pinning independent of the Windows taskbar's current topmost state.
 * @param {import('electron').BrowserWindow} win
 * @param {boolean} enabled */
function setCompanionOnTop(win, enabled) {
  win.setAlwaysOnTop(enabled, process.platform === 'win32' ? 'pop-up-menu' : 'floating');
}

module.exports = { createCompanionWindow, setCompanionOnTop };
