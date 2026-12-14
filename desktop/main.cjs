const { app, dialog, Menu, Tray, nativeImage, screen } = require('electron');
const path = require('node:path');
const { existsSync } = require('node:fs');
const { createCompanionWindow, setCompanionOnTop } = require('./window.cjs');
const { startDesktopGateway } = require('./gateway.cjs');

const root = path.resolve(__dirname, '..');
process.chdir(root);
const testing = process.env.DUCKIE_DESKTOP_TEST === '1';
const fixture = testing && !app.isPackaged;
if (testing) app.setPath('userData', path.join(root, 'artifacts', `desktop-test-${process.pid}`));
app.setName('Rubber Duckie');
if (!testing && !app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start).catch(async (error) => {
  if (testing) console.error(error);
  else dialog.showErrorBox('Duckie could not start', error.message);
  try { await gateway?.close(); } finally { app.exit(1); }
});

/** @type {Awaited<ReturnType<typeof startDesktopGateway>> | undefined} */
let gateway;
/** @type {import('electron').BrowserWindow} */
let window;
/** @type {import('electron').Tray | undefined} */
let tray;
let quitting = false;
async function start() {
  if (!existsSync(path.join(root, 'dist/index.html'))) {
    throw new Error('The desktop client has not been built. Run npm run build before starting Duckie.');
  }
  const settings = path.join(app.isPackaged ? path.dirname(process.execPath) : root, '.env');
  if (!fixture && existsSync(settings)) process.loadEnvFile(settings);
  gateway = await startDesktopGateway(fixture, () => app.quit());
  secureSession(gateway.origin);
  window = createCompanionWindow(gateway.origin);
  tray = createTray();
  app.on('second-instance', () => window?.showInactive());
}

/** @param {string} origin */
function secureSession(origin) {
  const { session } = require('electron');
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(contents === window?.webContents && permission === 'media' && details.isMainFrame
      && new URL(details.requestingUrl).origin === origin
      && 'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio');
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, requestingOrigin, details) =>
    contents === window?.webContents && requestingOrigin === origin
    && permission === 'media' && details.mediaType === 'audio');
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => callback({
    responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; `
      + `connect-src 'self' ${origin.replace('http:', 'ws:')}; media-src 'self' blob:; object-src 'none'; `
      + `worker-src 'self' blob:; frame-src 'none'; base-uri 'none'; form-action 'none'`,
    ] },
  }));
}

function createTray() {
  const pixels = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const offset = (y * 32 + x) * 4;
    if ((x - 16) ** 2 + (y - 16) ** 2 < 196) {
      pixels[offset] = 79; pixels[offset + 1] = 190; pixels[offset + 2] = 242; pixels[offset + 3] = 255;
    }
  }
  const icon = nativeImage.createFromBitmap(pixels, { width: 32, height: 32 });
  const item = new Tray(icon);
  item.setToolTip('Rubber Duckie');
  item.setContextMenu(Menu.buildFromTemplate([
    { label: 'Bring Duckie here', click: () => {
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const bounds = window.getBounds();
      window.setBounds({ width: Math.min(bounds.width, area.width), height: Math.min(bounds.height, area.height),
        x: Math.max(area.x, area.x + area.width - bounds.width - 20),
        y: Math.max(area.y, area.y + area.height - bounds.height - 20) });
      window.showInactive();
    } },
    { label: 'Stay above other windows', type: 'checkbox', checked: true,
      click: (choice) => setCompanionOnTop(window, choice.checked) },
    { type: 'separator' }, { label: 'Quit Duckie', click: () => app.quit() },
  ]));
  item.on('click', () => window.showInactive());
  return item;
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault(); quitting = true;
  tray?.destroy();
  void Promise.resolve(gateway?.close()).finally(() => app.quit());
});
