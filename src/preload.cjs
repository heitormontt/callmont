const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, data) {
  const { value, error, code } = await ipcRenderer.invoke(channel, data);
  if (error) throw Object.assign(new Error(error), { code });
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

contextBridge.exposeInMainWorld('callmont', {
  accounts: (operation, data) => call('accounts:run', { operation, data }),
});
