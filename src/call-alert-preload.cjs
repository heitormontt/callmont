const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('callAlert', {
  details: () => ipcRenderer.invoke('call-alert:details'),
  answer: (action) => ipcRenderer.invoke('call-alert:answer', action),
  onDismiss: (listener) => { ipcRenderer.on('call-alert:dismiss', () => listener()); },
  dismissed: () => ipcRenderer.send('call-alert:dismissed'),
});
