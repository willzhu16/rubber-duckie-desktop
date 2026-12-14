const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('duckieDesktop', Object.freeze({
  quit: () => ipcRenderer.send('duckie:quit'),
  interactive: (/** @type {unknown} */ value) => ipcRenderer.send('duckie:interactive', value === true),
  expand: (/** @type {unknown} */ value) => ipcRenderer.send('duckie:expand', value === true),
  resize: (/** @type {unknown} */ value) => ipcRenderer.send('duckie:resize', value),
  beginMove: () => ipcRenderer.send('duckie:begin-move'),
  endMove: () => ipcRenderer.send('duckie:end-move'),
  setPushToTalk: (/** @type {boolean} */ enabled) => ipcRenderer.invoke('duckie:shortcut', enabled),
  onPushToTalk: (/** @type {(value: string) => void} */ callback) => {
    const listener = (/** @type {unknown} */ _, /** @type {string} */ value) => callback(value);
    ipcRenderer.on('duckie:shortcut', listener);
    return () => ipcRenderer.removeListener('duckie:shortcut', listener);
  },
  onInterrupt: (/** @type {() => void} */ callback) => {
    const listener = () => callback();
    ipcRenderer.on('duckie:interrupt', listener);
    return () => ipcRenderer.removeListener('duckie:interrupt', listener);
  },
}));
