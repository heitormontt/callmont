const { safeStorage } = require('electron');
const { readFile, writeFile, rename, mkdir } = require('node:fs/promises');
const { dirname } = require('node:path');

const hostedServer = 'https://callmont-convites.workspace-de-2878.chatgpt.site';

function serverOrigin(value) {
  let url;
  try { url = new URL(String(value).trim()); } catch { throw new Error('Informe um endereço válido para o serviço de contas.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Use o endereço HTTPS do serviço de contas. HTTP só está disponível neste computador.');
  }
  return url.origin;
}

async function request(server, pathname, { method = 'GET', data, token, timeout = 8000 } = {}) {
  let response;
  try {
    response = await fetch(server + pathname, {
      method,
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new Error('Não foi possível conectar ao serviço de contas. Confira o endereço e tente novamente.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || typeof result !== 'object') {
    throw Object.assign(new Error(result?.error || 'O endereço não respondeu como um serviço Callmont.'), { status: response.status });
  }
  return result;
}

function createAccountsClient(file, configuredServer = hostedServer) {
  let state;
  let queue = Promise.resolve();

  async function load() {
    if (state) return state;
    let server;
    try { server = serverOrigin(configuredServer); } catch { server = hostedServer; }
    let token;
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      server = serverOrigin(saved.server);
      if (saved.session && safeStorage.isEncryptionAvailable()) {
        const decrypted = safeStorage.decryptString(Buffer.from(saved.session, 'base64'));
        if (/^[A-Za-z0-9_-]{43}$/.test(decrypted)) token = decrypted;
      }
    } catch (error) {
      if (error.code && error.code !== 'ENOENT') throw error;
    }
    state = { server, token };
    return state;
  }

  async function save(server, token) {
    if (token && !safeStorage.isEncryptionAvailable()) throw new Error('O Windows não conseguiu proteger sua sessão.');
    const session = token ? safeStorage.encryptString(token).toString('base64') : undefined;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file + '.tmp', JSON.stringify({ server, session }), { mode: 0o600 });
    await rename(file + '.tmp', file);
    state = { server, token };
  }

  async function withSession(pathname, options) {
    const { server, token } = await load();
    if (token) {
      try { return await request(server, pathname, { ...options, token }); }
      catch (error) {
        if (error.status !== 401) throw error;
        await save(server);
      }
    }
    throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'), { code: 'SESSION_EXPIRED' });
  }

  async function execute(operation, data) {
    const conversation = '/v1/conversations/' + encodeURIComponent(data.id);
    switch (operation) {
      case 'bootstrap': {
        const { server, token } = await load();
        if (!token) return { server };
        try { return { server, profile: await withSession('/v1/profile') }; }
        catch (error) { return { server, reconnect: error.code !== 'SESSION_EXPIRED', error: error.message }; }
      }
      case 'register':
      case 'login': {
        const server = serverOrigin(data.server);
        const { server: previousServer, token: previousToken } = await load();
        const endpoint = operation === 'register' ? '/v1/accounts' : '/v1/session';
        const { name, handle, email, password, photo } = data;
        const credentials = operation === 'register' ? { name, handle, email, password, photo } : { email, password };
        const { token, profile } = await request(server, endpoint, { method: 'POST', data: credentials });
        if (!profile?.id || typeof token !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(token)) {
          throw new Error('O serviço de contas não retornou uma sessão válida.');
        }
        try { await save(server, token); } catch (error) {
          void request(server, '/v1/session', { method: 'DELETE', token }).catch(() => {});
          throw error;
        }
        if (previousToken) void request(previousServer, '/v1/session', { method: 'DELETE', token: previousToken }).catch(() => {});
        return profile;
      }
      case 'logout': {
        const { server, token } = await load();
        if (!token) return {};
        await save(server);
        await request(server, '/v1/session', { method: 'DELETE', token, timeout: 2000 }).catch(() => {});
        return {};
      }
      case 'profile':
        return withSession('/v1/profile', { method: 'PATCH', data: { name: data.name, photo: data.photo } });
      case 'connections':
        return withSession('/v1/connections');
      case 'openDirectConversation':
        return withSession('/v1/conversations/direct', { method: 'POST', data: { friendId: data.friendId } });
      case 'createGroup':
        return withSession('/v1/conversations/groups', { method: 'POST', data: { name: data.name, memberIds: data.memberIds } });
      case 'updateGroup':
        return withSession(conversation, { method: 'PATCH', data: { name: data.name, memberIds: data.memberIds } });
      case 'leaveGroup':
        return withSession(conversation + '/members', { method: 'DELETE' });
      case 'conversation': {
        const query = new URLSearchParams();
        if (data.before !== undefined) query.set('before', data.before);
        if (data.after !== undefined) query.set('after', data.after);
        return withSession(conversation + '?' + query);
      }
      case 'sendMessage':
        return withSession(conversation + '/messages', { method: 'POST', data: { clientId: data.clientId, text: data.text } });
      case 'readConversation':
        return withSession(conversation + '/read', { method: 'POST', data: { seq: data.seq } });
      case 'conversationCall':
        return withSession(conversation + '/calls', { method: 'POST', data: { action: data.action, callId: data.callId, lease: data.lease } });
      case 'roomInvites':
        return withSession('/v1/rooms/invites');
      case 'createManagedRoom':
        return withSession('/v1/rooms', { method: 'POST', data: { title: data.title } });
      case 'sendRoomInvite':
        return withSession('/v1/rooms/invites', { method: 'POST', data: { roomId: data.roomId, friendId: data.friendId } });
      case 'joinRoomInvite':
        return withSession('/v1/rooms/invites/' + encodeURIComponent(data.id), { method: 'POST' });
      case 'dismissRoomInvite':
        return withSession('/v1/rooms/invites/' + encodeURIComponent(data.id), { method: 'DELETE' });
      case 'search':
        return withSession('/v1/people?handle=' + encodeURIComponent(data.handle));
      case 'add':
        return withSession('/v1/requests', { method: 'POST', data: { id: data.id } });
      case 'respond':
        return withSession('/v1/requests/' + encodeURIComponent(data.id), { method: 'PATCH', data: { action: data.action } });
      default:
        throw new Error('Ação de conta inválida.');
    }
  }

  return (operation, data = {}) => {
    if (operation === 'conversations') {
      return (async () => {
        const { server, token } = await load();
        try {
          if (token) return await request(server, '/v1/conversations?since=' + encodeURIComponent(data.since || ''), { token, timeout: 23000 });
        } catch (error) {
          if (error.status !== 401) throw error;
        }
        throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'), { code: 'SESSION_EXPIRED' });
      })();
    }
    const result = queue.then(() => execute(operation, data));
    queue = result.catch(() => {});
    return result;
  };
}

module.exports = { createAccountsClient };
