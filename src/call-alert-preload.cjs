const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('callAlert', {
  details: () => ipcRenderer.invoke('call-alert:details'),
  answer: (action) => ipcRenderer.invoke('call-alert:answer', action),
});
