const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');

function createCallAlert({ mainWindow, accounts }) {
  let popup;
  let requested;
  let payload;
  let deadline;
  let language = 'pt-BR';

  function setLocale(value) {
    if (!['pt-BR', 'pt-PT', 'en-US', 'es-ES', 'fr-FR', 'de-DE'].includes(value)) return;
    language = value;
    if (popup && !popup.isDestroyed()) popup.webContents.send('call-alert:locale', language);
  }
  const fading = new Map();

  function dismiss(animate = false) {
    requested = undefined;
    payload = undefined;
    clearTimeout(deadline);
    const current = popup;
    popup = undefined;
    if (!current || current.isDestroyed()) return;
    if (!animate || !current.isVisible()) {
      current.destroy();
      return;
    }

    const contents = current.webContents;
    fading.set(contents, current);
    const timeout = setTimeout(() => current.destroy(), 420);
    current.once('closed', () => {
      clearTimeout(timeout);
      fading.delete(contents);
    });
    current.setIgnoreMouseEvents(true);
    contents.send('call-alert:dismiss');
  }

  function close() {
    dismiss();
    for (const current of fading.values()) current.destroy();
  }

  function dismissCall(callId) {
    if (requested && requested.callId === callId) dismiss(true);
  }

  async function show(incoming) {
    if (incoming?.callId && requested?.callId === incoming.callId) return payload;
    dismiss(!incoming);
    if (!incoming || !mainWindow()) return;
    requested = incoming;
    try {
      const thread = await accounts('conversation', { id: incoming.id, after: Number.MAX_SAFE_INTEGER });
      const group = thread.kind === 'group';
      if (requested !== incoming) return;
      if (!mainWindow() || thread.call?.id !== incoming.callId || thread.call.state !== (group ? 'active' : 'ringing')) {
        dismiss();
        return;
      }
      const person = thread.members.find(({ id }) => id === thread.call.callerId);
      if (!person || thread.call.expiresAt <= Date.now()) {
        dismiss();
        return;
      }
      payload = { name: person.name, handle: person.handle, photo: person.photo, group: group ? thread.name : undefined };
      const { workArea } = screen.getDisplayMatching(mainWindow().getBounds());
      const width = Math.min(414, workArea.width);
      const height = Math.min(group ? 222 : 204, workArea.height);
      for (const window of fading.values()) window.destroy();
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
      current.once('closed', () => { if (popup === current) dismiss(); });
      deadline = setTimeout(() => dismiss(true), Math.min(35000, thread.call.expiresAt - Date.now()));
      await current.loadFile(path.join(__dirname, '..', 'app', 'call-alert.html'));
      if (popup !== current || current.isDestroyed()) return;
      current.showInactive();
      return payload;
    } catch (error) {
      if (requested !== incoming) return;
      dismiss();
      throw error;
    }
  }

  ipcMain.handle('call-alert:details', (event) => event.sender === popup?.webContents && payload ? { ...payload, language } : undefined);
  ipcMain.on('call-alert:dismissed', ({ sender }) => fading.get(sender)?.destroy());
  ipcMain.handle('call-alert:answer', (event, action) => {
    if (event.sender !== popup?.webContents || !requested || !['accept', 'decline'].includes(action)) return;
    const incoming = requested;
    const window = mainWindow();
    dismiss(true);
    if (!window || window.isDestroyed()) return;
    if (action === 'accept') {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
    window.webContents.send('rooms:alert-answer', { ...incoming, action });
  });

  return { show, close, dismissCall, setLocale };
}

module.exports = { createCallAlert };
