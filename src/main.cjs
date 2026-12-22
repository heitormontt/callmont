const { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, session, shell } = require('electron');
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
let roomOpening = false;
let chatCall;
let endingChatCall;
let selectedSource;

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

async function releaseChatCall(active) {
  const deadline = Date.now() + leaseTime + 8000;
  for (let wait = 200; ; wait = Math.min(wait * 2, 2000)) {
    try {
      return await accounts('conversationCall', { ...active.access, action: 'leave' }, active.session);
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
  clearInterval(active.timer);
  endingChatCall = active;
  active.result = releaseChatCall(active).finally(() => { endingChatCall = undefined; });
  return active.result;
}

async function openChatCall({ id, callId }) {
  if (roomOpening || chatCall) throw new Error('Já existe uma chamada sendo aberta.');
  roomOpening = true;
  const source = window;
  let active;
  try {
    if (endingChatCall) await endingChatCall.result;
    const accountSession = await accounts.session();
    const { connection, lease } = await accounts('conversationCall', { id, callId, action: 'join' }, accountSession);
    const access = { id, callId, lease };
    active = chatCall = { access, session: accountSession };
    const address = new URL(connection.url);
    if (!(address.protocol === 'wss:' || (address.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname))) ||
      address.username || address.password || typeof connection.token !== 'string') throw new Error('O serviço retornou uma chamada inválida.');
    if (window !== source || !window || window.webContents.getURL().split('#', 1)[0] !== socialUrl) {
      throw new Error('A conversa foi fechada antes de conectar.');
    }
    return { ...connection, lease };
  } catch (error) {
    if (active) await leaveChatCall(active.access)?.catch(() => {});
    throw error;
  } finally { roomOpening = false; }
}

async function startChatPresence(access) {
  const active = chatCall;
  if (!matchesCall(active, access) || active.timer) return;
  const update = () => accounts('conversationCall', { ...active.access, action: 'presence' }, active.session);
  await update();
  if (chatCall !== active) return;
  active.timer = setInterval(() => {
    void update().catch((error) => {
      if (chatCall === active && (error.status === 404 || error.status === 409 || error.code === 'SESSION_EXPIRED')) {
        clearInterval(active.timer);
        if (window && !window.isDestroyed()) window.webContents.send('rooms:chat-ended', active.access);
      }
    });
  }, 9000);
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
  handle('locale:set', (language) => callAlert.setLocale(language));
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
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false, backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required', spellcheck: false,
    },
  });
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => { window = undefined; callAlert?.close(); void leaveChatCall()?.catch(() => {}); });
  void window.loadFile(socialFile);
}

const isolatedInstance = !app.isPackaged && process.env.TELEMONT_TEST_MULTI === '1';
if (!isolatedInstance && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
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
    createWindow();
  });
}

app.on('window-all-closed', () => app.quit());
