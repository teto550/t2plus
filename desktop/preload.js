const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('t2', {
  desktop: true,
  printers: () => ipcRenderer.invoke('t2:printers'),
  print: o => ipcRenderer.invoke('t2:print', o),
  drawer: printer => ipcRenderer.invoke('t2:drawer', printer),
  backup: json => ipcRenderer.invoke('t2:backup', json),
  saveAs: (name, text) => ipcRenderer.invoke('t2:saveas', name, text),
  openBackups: () => ipcRenderer.invoke('t2:openbackups'),
  version: () => ipcRenderer.invoke('t2:version'),
  onQuit: fn => ipcRenderer.on('t2:before-quit', () => fn()),
  onUpdate: fn => ipcRenderer.on('t2:update', (_e, info) => fn(info)),
  installUpdate: () => ipcRenderer.invoke('t2:installupdate')
});
