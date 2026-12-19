const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, data) {
  const { value, error, code, status } = await ipcRenderer.invoke(channel, data);
  if (error) throw Object.assign(new Error(error), { code, status });
  return value;
}

contextBridge.exposeInMainWorld('telemont', {
  addresses: () => call('room:addresses'),
  chooseInstaller: () => call('room:installer'),
  createRoom: (data) => call('room:create', data),
  joinRoom: (data) => call('room:join', data),
  copyInvite: (invite) => call('invite:copy', invite),
  pendingInvite: () => call('invite:pending'),
  pendingRoom: () => call('rooms:pending'),
  roomFriends: () => call('rooms:friends'),
  sendRoomInvite: (friendId) => call('rooms:send', { friendId }),
  acknowledgeRoomInvite: (id) => call('rooms:ack', { id }),
  returnToRooms: () => call('rooms:return'),
  chatConnected: () => call('rooms:chat-connected'),
  onChatEnded: (listener) => ipcRenderer.on('rooms:chat-ended', () => listener()),
  onInvite: (listener) => ipcRenderer.on('invite:arrived', (_event, invite) => listener(invite)),
  microphoneSettings: () => call('system:audio'),
  sources: () => call('display:list'),
  selectSource: (data) => call('display:select', data),
});

contextBridge.exposeInMainWorld('callmont', {
  accounts: (operation, data) => call('accounts:run', { operation, data }),
  openRoom: (data) => call('rooms:open', data),
  openChatCall: (data) => call('rooms:open-chat', data),
  onRoomLink: (listener) => ipcRenderer.on('rooms:external-invite', (_event, invite) => listener(invite)),
});
