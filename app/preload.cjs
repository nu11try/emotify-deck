'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Only the bundled control bar has a preload. The remote site has no IPC bridge.
contextBridge.exposeInMainWorld('deck', {
  act: (action, value) => ipcRenderer.send('deck:act', action, value),
  listen: handle => ipcRenderer.on('deck:state', (_, data) => handle(data))
});
