const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');

function createCallAlert({ mainWindow, accounts }) {
  let popup;
  let requested;
  let payload;
  let deadline;

  function close() {
    requested = undefined;
    payload = undefined;
    clearTimeout(deadline);
    const current = popup;
    popup = undefined;
    if (current && !current.isDestroyed()) current.destroy();
  }

  async function show(incoming) {
    if (incoming?.callId && requested?.callId === incoming.callId) return payload;
    close();
    if (!incoming || !mainWindow()) return;
    requested = incoming;
    try {
      const thread = await accounts('conversation', { id: incoming.id, after: Number.MAX_SAFE_INTEGER });
      const group = thread.kind === 'group';
      if (requested !== incoming || !mainWindow() || thread.call?.id !== incoming.callId ||
          thread.call.state !== (group ? 'active' : 'ringing')) return;
      const person = thread.members.find(({ id }) => id === thread.call.callerId);
      if (!person || thread.call.expiresAt <= Date.now()) return;
      payload = { name: person.name, handle: person.handle, photo: person.photo, group: group ? thread.name : undefined };
      const { workArea } = screen.getDisplayMatching(mainWindow().getBounds());
      const width = Math.min(414, workArea.width);
      const height = Math.min(group ? 222 : 204, workArea.height);
      const current = new BrowserWindow({ width, height,
        x: Math.max(workArea.x, workArea.x + workArea.width - width - 18),
        y: Math.max(workArea.y, workArea.y + workArea.height - height - 18),
        show: false, frame: false, transparent: true, hasShadow: false, thickFrame: false,
        paintWhenInitiallyHidden: false, resizable: false, alwaysOnTop: true, skipTaskbar: true,
        backgroundColor: '#00000000', title: 'Chamada recebida no Callmont',
        webPreferences: { preload: path.join(__dirname, 'call-alert-preload.cjs'), sandbox: true,
          contextIsolation: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' },
      });
      popup = current;
      current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      current.webContents.on('will-navigate', (event) => event.preventDefault());
      current.once('closed', () => { if (popup === current) close(); });
      deadline = setTimeout(close, Math.min(35000, thread.call.expiresAt - Date.now()));
      await current.loadFile(path.join(__dirname, '..', 'app', 'call-alert.html'));
      if (popup !== current || current.isDestroyed()) return;
      current.showInactive();
      return payload;
    } catch (error) {
      if (requested === incoming) close();
      if (error.code !== 'ERR_ABORTED') throw error;
    }
  }

  ipcMain.handle('call-alert:details', (event) => event.sender === popup?.webContents ? payload : undefined);
  ipcMain.handle('call-alert:answer', (event, action) => {
    if (event.sender !== popup?.webContents || !requested || !['accept', 'decline'].includes(action)) return;
    const incoming = requested;
    const window = mainWindow();
    close();
    if (!window || window.isDestroyed()) return;
    if (action === 'accept') {
      if (window.isMinimized()) window.restore();
      window.show();
    }
    window.webContents.send('rooms:alert-answer', { ...incoming, action });
  });

  return { show, close };
}

module.exports = { createCallAlert };
