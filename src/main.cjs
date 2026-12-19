const { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { networkInterfaces } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { mkdir, mkdtemp, writeFile, rm, access } = require('node:fs/promises');
const { createBroker, mediaRoomCreator, ROOM_ID, INSTALLER_NAME } = require('./server.cjs');

const { createAccountsClient } = require('./accounts-client.cjs');

const appFile = path.join(__dirname, '..', 'app', 'index.html');
const appUrl = pathToFileURL(appFile).href;
const socialFile = path.join(__dirname, '..', 'app', 'social.html');
const socialUrl = pathToFileURL(socialFile).href;
const protocol = 'telemont';
const profile = app.commandLine.getSwitchValue('user-data-dir');
// Reuse the original profile so existing settings survive the name change.
app.setPath('userData', profile ? path.resolve(profile) : path.join(app.getPath('appData'), 'TeleMont'));

const accounts = createAccountsClient(path.join(app.getPath('userData'), 'accounts.json'), process.env.CALLMONT_ACCOUNTS_URL);

let window;
let pendingInvite;
let pendingRoom;
let roomOpening = false;
let hostedRoom;
let chatCall;
let selectedSource;
let localHost;
let startingHost;
let stopping = false;
let localInstaller;

function localAddresses() {
  return Object.entries(networkInterfaces()).flatMap(([name, list]) => list
    .filter(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith('169.254.'))
    .map(({ address }) => ({ name, address })));
}

function isLocalHost(host) {
  if (host === 'localhost') return true;
  const parts = host.split('.').map(Number);
  return parts.length === 4 && (parts[0] === 10 || parts[0] === 127 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) ||
    (parts[0] === 169 && parts[1] === 254));
}

function parseServer(value) {
  const address = new URL(String(value).trim());
  if (address.username || address.password || (address.protocol !== 'https:' &&
      !(address.protocol === 'http:' && isLocalHost(address.hostname)))) {
    throw new Error('Use HTTPS para servidores na internet ou um endereço HTTP da sua rede local.');
  }
  return address;
}

function parseInvite(value) {
  const url = new URL(String(value).trim());
  if (url.protocol === 'telemont:') {
    const id = url.searchParams.get('room');
    if (url.hostname !== 'join' || !id || !ROOM_ID.test(id)) throw new Error('Convite inválido.');
    return { origin: parseServer(url.searchParams.get('server')).origin, room: id };
  }
  const id = url.pathname.match(/^\/r\/([\da-f]{32})\/?$/)?.[1];
  if (!id) throw new Error('Use o link completo do convite Callmont.');
  return { origin: parseServer(url).origin, room: id };
}

function acceptInvite(argv) {
  const invite = argv.find((value) => value.startsWith('telemont://'));
  if (!invite) return;
  try { parseInvite(invite); } catch { return; }
  pendingInvite = invite;
  if (!window) return;
  const currentPage = window.webContents.getURL().split('#', 1)[0];
  if (currentPage === socialUrl && !window.webContents.isLoading()) {
    window.webContents.send('rooms:external-invite', invite);
    pendingInvite = undefined;
  } else if (currentPage !== appUrl) {
    void window.loadFile(appFile);
  } else if (!window.webContents.isLoading()) {
    window.webContents.send('invite:arrived', invite);
    pendingInvite = undefined;
  }
}

async function post(origin, endpoint, data, credentials) {
  let response;
  try {
    response = await fetch(`${origin}/api/${endpoint}`, {
      method: 'POST', signal: AbortSignal.timeout(12_000), redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(credentials ? { Authorization: `Bearer ${credentials}` } : {}) },
      body: JSON.stringify(data),
    });
  } catch {
    throw new Error('O servidor da sala não respondeu. Confira o endereço e a conexão.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.token || !body?.url) {
    throw new Error(body?.error || 'O servidor não retornou uma sala Callmont.');
  }
  const media = new URL(body.url);
  if (media.protocol !== 'wss:' && !(media.protocol === 'ws:' && new URL(origin).protocol === 'http:')) {
    throw new Error('O servidor retornou um endereço de mídia inválido.');
  }
  return body;
}

function defaultAddress(requestedAddress) {
  const adapters = localAddresses();
  if (requestedAddress && adapters.some(({ address }) => address === requestedAddress)) return requestedAddress;
  const primary = adapters.find(({ name }) => !/virtual|vethernet|vmware|hyper-v|vbox|wsl/i.test(name));
  return primary?.address || adapters[0]?.address || '127.0.0.1';
}

async function startLocalHost(requestedAddress) {
  const address = defaultAddress(requestedAddress);
  const internal = 'http://127.0.0.1:17879';
  const publicUrl = `http://${address}:17879`;
  const livekitUrl = `ws://${address}:17880`;
  const key = 'telemont-local';
  const secret = randomBytes(32).toString('hex');
  const authorization = randomBytes(32).toString('hex');
  const root = app.isPackaged ? path.join(process.resourcesPath, 'media') : path.join(__dirname, '..', 'vendor');
  const executable = path.join(root, 'livekit-server.exe');
  try { await access(executable); } catch { throw new Error('O servidor de mídia está ausente. Reinstale o Callmont.'); }
  await mkdir(app.getPath('userData'), { recursive: true });
  const temp = await mkdtemp(path.join(app.getPath('userData'), 'media-'));
  const config = path.join(temp, 'livekit.yaml');
  await writeFile(config, [
    'port: 17880', 'bind_addresses: ["0.0.0.0"]', 'rtc:',
    '  tcp_port: 17881', '  udp_port: 17882', '  use_external_ip: false',
    `  node_ip: "${address}"`, '  enable_loopback_candidate: true',
    'room:', '  max_participants: 24', '  empty_timeout: 600', '  departure_timeout: 120',
    'keys:', `  ${key}: "${secret}"`, 'logging:', '  level: warn', '',
  ].join('\n'));
  const child = spawn(executable, ['--config', config], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  let exitError;
  child.on('error', (error) => { exitError = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { logs = (logs + chunk).slice(-2400); });
  const createMediaRoom = mediaRoomCreator({ livekitUrl: 'ws://127.0.0.1:17880', key, secret });
  const installer = path.join(path.dirname(process.execPath), INSTALLER_NAME);
  const downloadable = await access(installer).then(() => installer, () => undefined);
  const server = createBroker({ key, secret, livekitUrl, publicUrl, installer: () => localInstaller || downloadable,
    localHostOnly: authorization, createMediaRoom });
  const close = async () => {
    server.close();
    if (child.exitCode === null) child.kill();
    await rm(temp, { recursive: true, force: true }).catch(() => {});
  };

  try {
    let ready = false;
    for (let i = 0; i < 40; i += 1) {
      if (exitError || child.exitCode !== null) break;
      try {
        const response = await fetch('http://127.0.0.1:17880/', { signal: AbortSignal.timeout(450) });
        if (response.ok && (await response.text()).trim() === 'OK') { ready = true; break; }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    if (!ready) throw new Error('O servidor local não iniciou. Verifique se as portas 17880 a 17882 estão disponíveis.');
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(17879, '0.0.0.0', resolve);
    });
  } catch (error) {
    console.error('Callmont media:', exitError?.message || error.message, logs);
    await close();
    if (error.code === 'EADDRINUSE') throw new Error('A porta local 17879 já está em uso.');
    throw error;
  }
  const host = { internal, address, authorization, close };
  child.once('exit', () => {
    if (localHost === host) localHost = undefined;
    void close();
  });
  return host;
}

async function getLocalHost(address) {
  if (localHost) return localHost;
  startingHost ??= startLocalHost(address).finally(() => { startingHost = undefined; });
  localHost = await startingHost;
  return localHost;
}

function handle(channel, callback, origin = appUrl) {
  ipcMain.handle(channel, async (event, data) => {
    if (!window || event.sender !== window.webContents || event.senderFrame?.url?.split('#', 1)[0] !== origin) {
      return { error: 'Origem não autorizada.' };
    }
    try { return { value: await callback(data) }; }
    catch (error) { return { error: error.message, code: error.code, status: error.status }; }
  });
}

async function joinRoom({ name, invite }) {
  const { origin, room } = parseInvite(invite);
  return post(origin, 'join', { name, room });
}

function verifyHostedRoom(call) {
  try {
    const mediaUrl = new URL(call?.url);
    const invitation = parseInvite(call?.invite);
    if (mediaUrl.protocol === 'wss:' && ROOM_ID.test(call?.id) && invitation.room === call.id &&
        typeof call.token === 'string' && call.token && typeof call.title === 'string') return call;
  } catch {}
  throw new Error('O serviço retornou uma sala inválida.');
}

async function openRoomFromWorkspace(data) {
  if (roomOpening) throw new Error('A sala está sendo aberta.');
  roomOpening = true;
  try {
    let call;
    const name = typeof data.name === 'string' ? data.name.trim().slice(0, 32) : '';
    const creating = data.action === 'create';
    const receiving = data.action === 'accept';
    if (creating) call = verifyHostedRoom(await accounts('createManagedRoom', { title: data.title }));
    else if (receiving) call = verifyHostedRoom(await accounts('joinRoomInvite', { id: data.id }));
    else if (data.action === 'join' && name) call = await joinRoom({ name, invite: data.invite });
    else throw new Error('Informe um convite de sala válido.');
    if (!window || window.webContents.getURL().split('#', 1)[0] !== socialUrl) return;
    hostedRoom = creating ? call.id : undefined;
    pendingRoom = { call, host: creating, invitationId: receiving ? data.id : undefined, name };
    void window.loadFile(appFile);
  } finally { roomOpening = false; }
}

async function leaveChatCall() {
  const active = chatCall;
  if (!active) return;
  chatCall = undefined;
  clearInterval(active.timer);
  await accounts('conversationCall', { ...active.access, action: 'leave' }).catch(() => {});
}

async function openChatCall({ id, callId }) {
  if (roomOpening || chatCall) throw new Error('Já existe uma chamada sendo aberta.');
  roomOpening = true;
  const source = window;
  try {
    const { connection, lease } = await accounts('conversationCall', { id, callId, action: 'join' });
    const access = { id, callId, lease };
    chatCall = { access };
    const address = new URL(connection.url);
    if (!(address.protocol === 'wss:' || (address.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname))) ||
      address.username || address.password || typeof connection.token !== 'string') throw new Error('O serviço retornou uma chamada inválida.');
    if (window !== source || !window || window.webContents.getURL().split('#', 1)[0] !== socialUrl) {
      await leaveChatCall();
      return;
    }
    pendingRoom = { call: connection, conversation: true };
    await window.loadFile(appFile);
  } catch (error) {
    pendingRoom = undefined;
    await leaveChatCall();
    throw error;
  } finally { roomOpening = false; }
}

async function startChatPresence() {
  const active = chatCall;
  if (!active || active.timer) return;
  const update = () => accounts('conversationCall', { ...active.access, action: 'presence' });
  await update();
  if (chatCall !== active) return;
  active.timer = setInterval(() => {
    void update().catch((error) => {
      if (chatCall === active && (error.status === 404 || error.status === 409 || error.code === 'SESSION_EXPIRED')) {
        clearInterval(active.timer);
        if (window && !window.isDestroyed()) window.webContents.send('rooms:chat-ended');
      }
    });
  }, 9000);
}

function setupHandlers() {
  handle('accounts:run', ({ operation, data }) => accounts(operation, data), socialUrl);
  handle('rooms:open', openRoomFromWorkspace, socialUrl);
  handle('rooms:open-chat', openChatCall, socialUrl);
  handle('rooms:chat-connected', startChatPresence);
  handle('rooms:pending', () => { const entry = pendingRoom; pendingRoom = undefined; return entry; });
  handle('rooms:friends', () => accounts('connections').then(({ friends }) => friends));
  handle('rooms:send', ({ friendId }) => {
    if (!hostedRoom) throw new Error('Crie uma sala para convidar amigos.');
    return accounts('sendRoomInvite', { roomId: hostedRoom, friendId });
  });
  handle('rooms:ack', ({ id }) => accounts('dismissRoomInvite', { id }));
  handle('rooms:return', async () => {
    const conversation = chatCall?.access.id;
    await leaveChatCall();
    pendingRoom = undefined;
    hostedRoom = undefined;
    if (window && !window.isDestroyed()) void window.loadFile(socialFile, { hash: conversation ? 'conversa=' + conversation : 'salas' });
  });
  handle('room:addresses', () => localAddresses());
  handle('room:installer', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: 'Selecione o instalador do Callmont',
      properties: ['openFile'],
      filters: [{ name: 'Instalador do Windows', extensions: ['exe'] }],
    });
    if (canceled) return '';
    const installer = filePaths[0];
    const basename = path.basename(installer);
    const normalized = basename.replace(/ \(\d+\)(?=\.exe$)/i, '').toLowerCase();
    if (normalized !== INSTALLER_NAME.toLowerCase()) {
      throw new Error(`Selecione o arquivo ${INSTALLER_NAME}.`);
    }
    localInstaller = installer;
    return basename;
  });
  handle('room:create', async ({ name, title, server, address }) => {
    if (server) return post(parseServer(server).origin, 'rooms', { name, title });
    const host = await getLocalHost(address);
    return post(host.internal, 'rooms', { name, title }, host.authorization);
  });
  handle('room:join', joinRoom);
  handle('invite:copy', (invite) => { parseInvite(invite); clipboard.writeText(invite); });
  handle('invite:pending', () => { const invite = pendingInvite; pendingInvite = undefined; return invite; });
  handle('system:audio', () => shell.openExternal('ms-settings:privacy-microphone'));
  handle('display:list', async () => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
    return sources.map((source) => ({
      id: source.id, name: source.name, screen: source.id.startsWith('screen:'),
      thumbnail: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL(),
    }));
  });
  handle('display:select', async ({ id, audio }) => {
    selectedSource = undefined;
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
    const source = sources.find((candidate) => candidate.id === id);
    if (!source) throw new Error('A fonte escolhida foi fechada. Selecione outra tela ou janela.');
    selectedSource = { source, audio: Boolean(audio && id.startsWith('screen:')), expires: Date.now() + 10_000 };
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
  window.on('closed', () => { window = undefined; pendingRoom = undefined; hostedRoom = undefined; void leaveChatCall(); });
  const openRooms = pendingInvite || app.commandLine.hasSwitch('salas');
  void window.loadFile(openRooms ? appFile : socialFile);
}

const isolatedInstance = !app.isPackaged && process.env.TELEMONT_TEST_MULTI === '1';
if (!isolatedInstance && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  acceptInvite(process.argv);
  app.on('second-instance', (_event, args) => {
    acceptInvite(args);
    if (window && args.includes('--salas') && window.webContents.getURL() !== appUrl) void window.loadFile(appFile);
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(() => {
    if (app.isPackaged) app.setAsDefaultProtocolClient(protocol);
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
      callback({ video: chosen.source, ...(request.audioRequested && chosen.audio ? { audio: 'loopback' } : {}) });
    });
    setupHandlers();
    createWindow();
  });
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (event) => {
  if (localHost && !stopping) {
    event.preventDefault();
    stopping = true;
    void localHost.close().finally(() => app.quit());
  }
});
