const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, data) {
  const { value, error } = await ipcRenderer.invoke(channel, data);
  if (error) throw new Error(error);
  return value;
}

contextBridge.exposeInMainWorld('telemont', {
  addresses: () => call('room:addresses'),
  chooseInstaller: () => call('room:installer'),
  createRoom: (data) => call('room:create', data),
  joinRoom: (data) => call('room:join', data),
  copyInvite: (invite) => call('invite:copy', invite),
  pendingInvite: () => call('invite:pending'),
  onInvite: (listener) => ipcRenderer.on('invite:arrived', (_event, invite) => listener(invite)),
  microphoneSettings: () => call('system:audio'),
  sources: () => call('display:list'),
  selectSource: (data) => call('display:select', data),
});
