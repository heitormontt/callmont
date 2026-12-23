const { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } = require('electron');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const { createAccountsClient } = require('./accounts-client.cjs');
const { createCallAlert } = require('./call-alert.cjs');
const { leaseTime } = require('./conversation-calls.cjs');
const { sameWindow, supportsWindowAudio, windowAudioDevice } = require('./window-audio.cjs');

if (process.platform === 'win32') {
  // Let Windows Graphics Capture pass a GPU texture to Chromium when it can.
  const features = app.commandLine.getSwitchValue('enable-features').split(',').filter(Boolean);
  features.push('WebRtcAllowWgcUsingTexture');
  app.commandLine.appendSwitch('enable-features', [...new Set(features)].join(','));
}

const socialFile = path.join(__dirname, '..', 'app', 'social.html');
const socialUrl = pathToFileURL(socialFile).href;
const supportEmail = 'callmont.app@gmail.com';
const profile = app.commandLine.getSwitchValue('user-data-dir');
// Reuse the original profile so existing settings survive the name change.
app.setPath('userData', profile ? path.resolve(profile) : path.join(app.getPath('appData'), 'TeleMont'));

const accounts = createAccountsClient(path.join(app.getPath('userData'), 'accounts.json'), process.env.CALLMONT_ACCOUNTS_URL);

let window;
let callAlert;
let tray;
let roomOpening;
let chatCall;
let endingChatCall;
let selectedSource;
let quitRequested = false;
let quitting = false;

function restoreWindow() {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

const trayLabels = {
  'pt-BR': ['Abrir Callmont', 'Sair do Callmont'],
  'pt-PT': ['Abrir Callmont', 'Sair do Callmont'],
  'en-US': ['Open Callmont', 'Quit Callmont'],
  'es-ES': ['Abrir Callmont', 'Salir de Callmont'],
  'fr-FR': ['Ouvrir Callmont', 'Quitter Callmont'],
  'de-DE': ['Callmont öffnen', 'Callmont beenden'],
};

function updateTray(language = 'pt-BR') {
  if (!tray) return;
  const [open, quit] = trayLabels[language] || trayLabels['pt-BR'];
  tray.setContextMenu(Menu.buildFromTemplate([
    { id: 'open-callmont', label: open, click: restoreWindow },
    { id: 'quit-callmont', label: quit, click: () => app.quit() },
  ]));
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'app', 'icon.png')).resize({ width: 32, height: 32 });
  tray = new Tray(icon);
  tray.setToolTip('Callmont');
  tray.on('click', restoreWindow);
  updateTray();
}

function handle(channel, callback) {
  ipcMain.handle(channel, async (event, data) => {
    if (!window || event.sender !== window.webContents || event.senderFrame?.url?.split('#', 1)[0] !== socialUrl) {
      return { error: 'Origem não autorizada.' };
    }
    try { return { value: await callback(data) }; }
    catch (error) { return { error: error.message, code: error.code, status: error.status }; }
  });
}

function matchesCall(active, access) {
  return active && (!access || (active.access.callId === access.callId && active.access.lease === access.lease));
}

async function releaseChatCall(active, abandon) {
  const deadline = Math.max(Date.now(), active.expiresAt) + 8000;
  for (let wait = 200; ; wait = Math.min(wait * 2, 2000)) {
    try {
      return await accounts('conversationCall', { ...active.access, action: 'leave', abandon }, active.session);
    } catch (error) {
      const retry = error.code === 'SERVICE_UNREACHABLE' || error.status === 408 ||
        error.status === 429 || error.status >= 500;
      if (!retry || Date.now() + wait >= deadline) throw error;
      await delay(wait);
    }
  }
}

function leaveChatCall(access) {
  if (matchesCall(endingChatCall, access)) return endingChatCall.result;
  const active = chatCall;
  if (!matchesCall(active, access)) return;
  chatCall = undefined;
  clearTimeout(active.heartbeat);
  clearTimeout(active.deadline);
  endingChatCall = active;
  active.result = releaseChatCall(active, access?.abandon === true).finally(() => {
    if (endingChatCall === active) endingChatCall = undefined;
  });
  return active.result;
}

function openChatCall({ id, callId }) {
  if (quitRequested || quitting || roomOpening || chatCall) throw new Error('Já existe uma chamada sendo aberta.');
  roomOpening = joinChatCall(id, callId).finally(() => { roomOpening = undefined; });
  return roomOpening;
}

async function joinChatCall(id, callId) {
  const source = window;
  let active;
  try {
    if (endingChatCall) await endingChatCall.result;
    const accountSession = await accounts.session();
    const requestedAt = Date.now();
    const { connection, lease } = await accounts('conversationCall', { id, callId, action: 'join' }, accountSession);
    const access = { id, callId, lease };
    active = chatCall = { access, session: accountSession };
    watchChatLease(active, requestedAt);
    const address = new URL(connection.url);
    if (!(address.protocol === 'wss:' || (address.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname))) ||
      address.username || address.password || typeof connection.token !== 'string') throw new Error('O serviço retornou uma chamada inválida.');
    if (quitRequested || window !== source || !window || window.webContents.getURL().split('#', 1)[0] !== socialUrl) {
      throw new Error('A conversa foi fechada antes de conectar.');
    }
    return { ...connection, lease };
  } catch (error) {
    if (active) await leaveChatCall(active.access)?.catch(() => {});
    throw error;
  }
}

function expireChatLease(active) {
  if (chatCall !== active) return;
  void leaveChatCall(active.access)?.catch(() => {});
  if (window && !window.isDestroyed()) window.webContents.send('rooms:chat-ended', active.access);
}

function watchChatLease(active, requestedAt) {
  clearTimeout(active.deadline);
  active.expiresAt = requestedAt + leaseTime;
  active.deadline = setTimeout(() => expireChatLease(active), Math.max(0, active.expiresAt - Date.now()));
}

function callEnded() {
  return Object.assign(new Error('Esta chamada já terminou.'), { code: 'CALL_ENDED' });
}

async function renewChatPresence(active) {
  const requestedAt = Date.now();
  await accounts('conversationCall', { ...active.access, action: 'presence' }, active.session);
  if (chatCall !== active) throw callEnded();
  watchChatLease(active, requestedAt);
}

async function heartbeatChatCall(active) {
  if (chatCall !== active) return;
  try { await renewChatPresence(active); }
  catch (error) {
    if (error.status === 404 || error.status === 409 || ['SESSION_EXPIRED', 'SESSION_CHANGED'].includes(error.code)) {
      expireChatLease(active);
      return;
    }
  }
  if (chatCall === active) active.heartbeat = setTimeout(() => void heartbeatChatCall(active), 9000);
}

function startChatPresence(access) {
  const active = chatCall;
  if (!matchesCall(active, access)) throw callEnded();
  active.connected ??= renewChatPresence(active).then(() => {
    active.heartbeat = setTimeout(() => void heartbeatChatCall(active), 9000);
  });
  return active.connected;
}

function setupHandlers() {
  handle('accounts:run', ({ operation, data }) => accounts(operation, data));
  handle('chat:save-attachment', async (data) => {
    const owner = window;
    const accountSession = await accounts.session();
    const { name, bytes } = await accounts('chatAttachment', data, accountSession);
    if (accountSession !== await accounts.session() || window !== owner) return false;
    const { canceled, filePath } = await dialog.showSaveDialog(owner, {
      defaultPath: path.join(app.getPath('downloads'), name),
    });
    if (canceled || !filePath || accountSession !== await accounts.session() || window !== owner) return false;
    try { await writeFile(filePath, bytes); }
    catch { throw new Error('Não foi possível salvar o arquivo.'); }
    return true;
  });
  callAlert = createCallAlert({ mainWindow: () => window, accounts });
  handle('locale:set', (language) => {
    callAlert.setLocale(language);
    updateTray(language);
  });
  handle('rooms:alert', (incoming) => callAlert.show(incoming));
  handle('rooms:dismiss-alert', (callId) => callAlert.dismissCall(callId));
  handle('rooms:open-chat', openChatCall);
  handle('rooms:chat-connected', (access) => access && startChatPresence(access));
  handle('rooms:leave-chat', (access) => access && leaveChatCall(access));
  handle('system:audio', () => shell.openExternal('ms-settings:privacy-microphone'));
  handle('support:email', (subject) => {
    const title = typeof subject === 'string' && subject.length <= 80 ? subject : 'Problema no Callmont';
    const draft = new URL('https://mail.google.com/mail/');
    draft.search = new URLSearchParams({ view: 'cm', fs: '1', to: supportEmail, su: title });
    return shell.openExternal(draft.href);
  });
  handle('support:copy-email', () => clipboard.writeText(supportEmail));
  const audioModeFor = (source) => {
    if (source.id.startsWith('screen:')) return 'system';
    const ownWindow = BrowserWindow.getAllWindows().some((candidate) => sameWindow(candidate.getMediaSourceId(), source.id));
    return supportsWindowAudio() && !ownWindow ? 'application' : null;
  };
  handle('display:list', async () => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
    return sources.map((source) => ({
      id: source.id, name: source.name, screen: source.id.startsWith('screen:'),
      audioMode: audioModeFor(source),
      thumbnail: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL(),
    }));
  });
  handle('display:select', async ({ id, audio }) => {
    selectedSource = undefined;
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
    const source = sources.find((candidate) => candidate.id === id);
    if (!source) throw new Error('A fonte escolhida foi fechada. Selecione outra tela ou janela.');
    selectedSource = { source, audioMode: audio === true ? audioModeFor(source) : null, expires: Date.now() + 10_000 };
  });
}

function createWindow() {
  window = new BrowserWindow({
    width: 1180, height: 790, minWidth: 760, minHeight: 570, show: false,
    backgroundColor: '#0e131c', autoHideMenuBar: true, title: 'Callmont',
    icon: path.join(__dirname, '..', 'app', 'icon.png'),
    ...(process.platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#00000000', symbolColor: '#a6b5ca', height: 50 },
    } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false, backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required', spellcheck: false,
    },
  });
  const owner = window;
  for (const event of ['show', 'hide', 'minimize', 'restore']) {
    owner.on(event, () => {
      if (!owner.webContents.isDestroyed()) {
        owner.webContents.send('window:visibility', owner.isVisible() && !owner.isMinimized());
      }
    });
  }
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => {
    if (process.platform === 'win32') window.maximize();
    window.show();
  });
  window.on('close', (event) => {
    if (!tray || quitting) return;
    event.preventDefault();
    window.hide();
  });
  window.on('session-end', () => {
    quitting = true;
    void leaveChatCall()?.catch(() => {});
  });
  window.on('closed', () => { window = undefined; callAlert?.close(); void leaveChatCall()?.catch(() => {}); });
  void window.loadFile(socialFile);
}

const isolatedInstance = !app.isPackaged && process.env.TELEMONT_TEST_MULTI === '1';
if (!isolatedInstance && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', restoreWindow);
  app.whenReady().then(() => {
    const allowed = (contents, permission) => contents === window?.webContents &&
      ['media', 'display-capture', 'speaker-selection', 'fullscreen', 'local-network',
        'local-network-access', 'loopback-network'].includes(permission);
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      callback(allowed(contents, permission) &&
        (permission !== 'media' || !details?.mediaTypes?.includes('video')));
    });
    session.defaultSession.setPermissionCheckHandler((contents, permission) => allowed(contents, permission));
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      const chosen = selectedSource;
      selectedSource = undefined;
      if (!chosen || chosen.expires < Date.now() || request.frame !== window?.webContents.mainFrame) {
        callback({});
        return;
      }
      const video = chosen.source;
      if (!request.audioRequested || !chosen.audioMode) {
        callback({ video });
      } else if (chosen.audioMode === 'system') {
        callback({ video, audio: 'loopback' });
      } else {
        void windowAudioDevice(video).catch(() => undefined).then((audio) => {
          if (request.frame !== window?.webContents.mainFrame) callback({});
          else callback(audio ? { video, audio } : { video });
        });
      }
    });
    setupHandlers();
    if (process.platform === 'win32') createTray();
    createWindow();
  });
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (event) => {
  if (quitting) return;
  if (!quitRequested && !roomOpening && !chatCall && !endingChatCall) {
    quitting = true;
    return;
  }
  event.preventDefault();
  if (quitRequested) return;
  quitRequested = true;
  callAlert?.close();
  void (async () => {
    await roomOpening?.catch(() => {});
    await leaveChatCall();
  })().catch((error) => {
    console.error('Callmont ao sair:', error.message);
  }).finally(() => {
    quitting = true;
    app.quit();
  });
});
app.on('will-quit', () => tray?.destroy());
