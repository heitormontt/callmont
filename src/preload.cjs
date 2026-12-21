const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, data) {
  const { value, error, code, status } = await ipcRenderer.invoke(channel, data);
  if (error) throw Object.assign(new Error(error), { code, status });
  return value;
}

contextBridge.exposeInMainWorld('telemont', {
  leaveChatCall: () => call('rooms:leave-chat'),
  chatConnected: () => call('rooms:chat-connected'),
  onChatEnded: (listener) => ipcRenderer.on('rooms:chat-ended', () => listener()),
  microphoneSettings: () => call('system:audio'),
  sources: () => call('display:list'),
  selectSource: (data) => call('display:select', data),
});

contextBridge.exposeInMainWorld('callmont', {
  accounts: (operation, data) => call('accounts:run', { operation, data }),
  openSupportEmail: () => call('support:email'),
  openChatCall: (data) => call('rooms:open-chat', data),
  showCallAlert: (incoming) => call('rooms:alert', incoming),
  dismissCallAlert: (callId) => call('rooms:dismiss-alert', callId),
  onCallAlertAnswer: (listener) => ipcRenderer.on('rooms:alert-answer', (_event, answer) => listener(answer)),
});
