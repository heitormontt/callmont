const { safeStorage } = require('electron');
const { readFile, writeFile, rename, mkdir } = require('node:fs/promises');
const { dirname } = require('node:path');
const { attachmentName, maxAttachmentBytes } = require('./chat-attachments.cjs');

const concurrentOperations = new Set(['connections', 'conversation', 'search', 'readConversation']);
const sessionOperations = new Set(['register', 'login', 'logout']);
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

async function receiveAttachment(response) {
  try {
    const parts = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > maxAttachmentBytes) throw new RangeError();
      parts.push(chunk);
    }
    const name = attachmentName(decodeURIComponent(response.headers.get('x-callmont-filename') || 'anexo'));
    return { name, bytes: Buffer.concat(parts, length) };
  } catch {
    throw new Error('Não foi possível baixar o arquivo.');
  }
}

async function request(server, pathname, { method = 'GET', data, token, timeout = 8000, attachment = false } = {}) {
  let response;
  try {
    response = await fetch(server + pathname, {
      method,
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
      headers: {
        Accept: attachment ? 'application/octet-stream, application/json' : 'application/json',
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw Object.assign(new Error('Não foi possível conectar ao serviço de contas. Verifique sua conexão e tente novamente.'),
      { code: 'SERVICE_UNREACHABLE' });
  }
  if (attachment && response.ok) {
    if (response.headers.get('content-type') !== 'application/octet-stream') throw new Error('Anexo indisponível.');
    return receiveAttachment(response);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || typeof result !== 'object') {
    throw Object.assign(new Error(result?.error || 'O endereço não respondeu como um serviço Callmont.'),
      { status: response.status, code: result?.code });
  }
  return result;
}

function createAccountsClient(file, configuredServer = hostedServer) {
  let state;
  let loading;
  let queue = Promise.resolve();
  let sessionQueue = Promise.resolve();
  let writes = Promise.resolve();
  const messageQueues = new Map();

  async function readState() {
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

  function load() {
    return state || (loading ??= readState().finally(() => { loading = undefined; }));
  }

  function save(server, token, expected) {
    const result = writes.then(async () => {
      if (expected && state !== expected) return;
      if (token && !safeStorage.isEncryptionAvailable()) throw new Error('O Windows não conseguiu proteger sua sessão.');
      const session = token ? safeStorage.encryptString(token).toString('base64') : undefined;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file + '.tmp', JSON.stringify({ server, session }), { mode: 0o600 });
      await rename(file + '.tmp', file);
      state = { server, token };
    });
    writes = result.catch(() => {});
    return result;
  }

  async function withSession(pathname, options, expected) {
    const current = await load();
    const changed = () => Object.assign(new Error('A conta mudou durante esta ação. Tente novamente.'), { code: 'SESSION_CHANGED' });
    if (expected && current !== expected) throw changed();
    const { server, token } = current;
    if (token) {
      try {
        const result = await request(server, pathname, { ...options, token });
        if (state === current) return result;
      } catch (error) {
        if (error.status === 401) await save(server, undefined, current);
        else if (state === current) throw error;
      }
      if (state.token) {
        throw changed();
      }
    }
    throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'), { code: 'SESSION_EXPIRED' });
  }

  async function execute(operation, data, expected) {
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
        const { server: previousServer, token: previousToken } = await load();
        const server = data.server === undefined ? previousServer : serverOrigin(data.server);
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
      case 'profile': {
        const { name, handle, photo } = data;
        const endpoint = handle === undefined ? '/v1/profile' : '/v1/profile/identity';
        return withSession(endpoint, { method: 'PATCH', data: { name, handle, photo } });
      }
      case 'connections':
        return withSession('/v1/connections', undefined, expected);
      case 'openDirectConversation':
        return withSession('/v1/conversations/direct', { method: 'POST', data: { friendId: data.friendId } });
      case 'createGroup':
        return withSession('/v1/conversations/groups', { method: 'POST', data: { name: data.name, memberIds: data.memberIds, photo: data.photo } });
      case 'updateGroup': {
        const { name, memberIds, adminIds, photo } = data;
        return withSession(conversation, { method: 'PATCH', data: { name, memberIds, adminIds, photo } });
      }
      case 'leaveGroup':
        return withSession(conversation + '/members', { method: 'DELETE' });
      case 'conversation': {
        const query = new URLSearchParams();
        if (data.before !== undefined) query.set('before', data.before);
        if (data.after !== undefined) query.set('after', data.after);
        if (data.changesAfter !== undefined) query.set('changesAfter', data.changesAfter);
        return withSession(conversation + '?' + query, undefined, expected);
      }
      case 'sendMessage':
        return withSession(conversation + '/messages', {
          method: 'POST',
          data: { clientId: data.clientId, text: data.text, attachment: data.attachment },
          timeout: data.attachment ? 60_000 : undefined,
        }, expected);
      case 'editMessage':
      case 'deleteMessage':
        return withSession(conversation + '/messages/' + encodeURIComponent(data.seq), {
          method: operation === 'editMessage' ? 'PATCH' : 'DELETE',
          data: { version: data.version, text: data.text },
        }, expected);
      case 'chatAttachment':
        return withSession(conversation + '/attachments/' + encodeURIComponent(data.seq), {
          attachment: true, timeout: 60_000,
        }, expected);
      case 'readConversation':
        return withSession(conversation + '/read', { method: 'POST', data: { seq: data.seq } }, expected);
      case 'conversationCall':
        return withSession(conversation + '/calls', {
          method: 'POST', data: { action: data.action, callId: data.callId, lease: data.lease, abandon: data.abandon },
          timeout: expected && data.action === 'leave' ? 2500 : undefined,
        }, expected);
      case 'search':
        return withSession('/v1/people?handle=' + encodeURIComponent(data.handle), undefined, expected);
      case 'add':
        return withSession('/v1/requests', { method: 'POST', data: { id: data.id } });
      case 'respond':
        return withSession('/v1/requests/' + encodeURIComponent(data.id), { method: 'PATCH', data: { action: data.action } });
      default:
        throw new Error('Ação de conta inválida.');
    }
  }

  const run = (operation, data = {}, expected) => {
    if (operation === 'conversations') {
      const since = encodeURIComponent(data.since || '');
      return run.session().then((origin) => withSession('/v1/conversations?since=' + since, { timeout: 23000 }, origin));
    }
    if (concurrentOperations.has(operation) || operation === 'chatAttachment') {
      return (expected ? Promise.resolve(expected) : run.session()).then((origin) => execute(operation, data, origin));
    }
    if (operation === 'sendMessage') {
      // Keep each chat ordered without letting other writes block this session's messages.
      const current = run.session();
      const prior = messageQueues.get(data.id);
      const result = Promise.all([current, prior]).then(([origin]) => execute(operation, data, origin));
      const settled = result.catch(() => {}).finally(() => {
        if (messageQueues.get(data.id) === settled) messageQueues.delete(data.id);
      });
      messageQueues.set(data.id, settled);
      return result;
    }
    if (operation === 'conversationCall' || operation === 'editMessage' || operation === 'deleteMessage') {
      return (expected ? Promise.resolve(expected) : run.session()).then((origin) => execute(operation, data, origin));
    }
    const result = queue.then(() => execute(operation, data, expected));
    queue = result.catch(() => {});
    if (sessionOperations.has(operation)) {
      sessionQueue = queue;
      messageQueues.clear();
    }
    return result;
  };
  run.session = () => sessionQueue.then(load);
  return run;
}

module.exports = { createAccountsClient };
