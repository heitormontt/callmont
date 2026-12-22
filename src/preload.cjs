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
  // Keep the error metadata in the reply until the renderer creates the Error.
  accounts: (operation, data) => ipcRenderer.invoke('accounts:run', { operation, data }),
  setLocale: (language) => call('locale:set', language),
  openSupportEmail: (subject) => call('support:email', subject),
  copySupportEmail: () => call('support:copy-email'),
  openChatCall: (data) => call('rooms:open-chat', data),
  showCallAlert: (incoming) => call('rooms:alert', incoming),
  dismissCallAlert: (callId) => call('rooms:dismiss-alert', callId),
  onCallAlertAnswer: (listener) => ipcRenderer.on('rooms:alert-answer', (_event, answer) => listener(answer)),
});
