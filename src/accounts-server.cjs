const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { mkdirSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { createConversations } = require('./conversations.cjs');
const { createConversationMedia } = require('./conversation-media.cjs');

const deriveKey = promisify(scrypt);
const sessionLifetime = 30 * 24 * 60 * 60 * 1000;
const maxPhotoBytes = 96 * 1024;
const maxBodyBytes = 135 * 1024;
const maxRequestRate = 180;
const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const handlePattern = /^[a-z0-9_]{3,24}$/;
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(64);
const digestToken = (token) => createHash('sha256').update(token).digest('hex');

function fail(status, message, code) {
  throw Object.assign(new Error(message), { status, code });
}

function getName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length < 2 || name.length > 48 || /[\u0000-\u001f\u007f]/u.test(name)) {
    fail(400, 'Use de 2 a 48 caracteres no nome de exibição.');
  }
  return name;
}

function getHandle(value) {
  const handle = typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : '';
  if (!handlePattern.test(handle)) fail(400, 'Use de 3 a 24 letras sem acento, números ou _ no @.', 'INVALID_HANDLE');
  return handle;
}

function getEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail(400, 'Informe um e-mail válido.');
  }
  return email;
}

function getPassword(value, minimum) {
  if (typeof value !== 'string' || value.length < minimum || value.length > 128) {
    fail(400, minimum > 1 ? 'Use de 8 a 128 caracteres na senha.' : 'Informe sua senha.');
  }
  return value;
}

function getPhoto(value, invalidPhoto = 'Selecione uma foto de perfil válida.') {
  if (value === null || value === undefined) return null;
  const encoded = typeof value === 'string' ? /^data:image\/webp;base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value)?.[1] : '';
  if (!encoded || encoded.length > Math.ceil(maxPhotoBytes / 3) * 4) fail(400, invalidPhoto);
  const photo = Buffer.from(encoded, 'base64');
  if (photo.length < 20 || photo.length > maxPhotoBytes ||
      photo.toString('ascii', 0, 4) !== 'RIFF' || photo.toString('ascii', 8, 12) !== 'WEBP' ||
      photo.readUInt32LE(4) + 8 !== photo.length) {
    fail(400, invalidPhoto);
  }
  return photo;
}

function photoData(photo) {
  return photo ? 'data:image/webp;base64,' + Buffer.from(photo).toString('base64') : null;
}

function publicProfile(row) {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    photo: photoData(row.photo),
  };
}

async function readObject(request, limit = maxBodyBytes, tooLarge = 'A foto é grande demais.') {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
    fail(415, 'Formato de dados inválido.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      fail(413, tooLarge);
    }
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); } catch { fail(400, 'Dados inválidos.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Dados inválidos.');
  return data;
}

function createAccountsServer({ database, trustProxy = false, media = createConversationMedia() }) {
  const db = new DatabaseSync(database);
  db.exec(
    'PRAGMA foreign_keys = ON;' +
    'PRAGMA busy_timeout = 3000;' +
    'PRAGMA journal_mode = WAL;' +
    "CREATE TABLE IF NOT EXISTS users (" +
    " id TEXT PRIMARY KEY, name TEXT NOT NULL, handle TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE," +
    " salt BLOB NOT NULL, password_hash BLOB NOT NULL, photo BLOB" +
    ") STRICT;" +
    "CREATE TABLE IF NOT EXISTS sessions (" +
    " token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL" +
    ") STRICT;" +
    "CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);" +
    "CREATE TABLE IF NOT EXISTS relationships (" +
    " first_id TEXT NOT NULL REFERENCES users(id), second_id TEXT NOT NULL REFERENCES users(id)," +
    " sender_id TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL, created_at INTEGER NOT NULL," +
    " PRIMARY KEY (first_id, second_id), CHECK (first_id < second_id)," +
    " CHECK (sender_id IN (first_id, second_id)), CHECK (status IN ('pending', 'accepted'))" +
    ") STRICT;" +
    "CREATE INDEX IF NOT EXISTS relationships_second ON relationships(second_id);"
  );

  const userById = db.prepare('SELECT * FROM users WHERE id = ?');
  const userByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  const userByHandle = db.prepare('SELECT * FROM users WHERE handle = ?');
  const createUser = db.prepare('INSERT INTO users (id, name, handle, email, salt, password_hash, photo) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const updateUser = db.prepare(
    'UPDATE users SET name = ?, handle = ?, photo = ? WHERE id = ? ' +
    'AND NOT EXISTS (SELECT 1 FROM users WHERE handle = ? AND id <> ?) RETURNING id, name, handle, photo'
  );
  const userForSession = db.prepare('SELECT users.* FROM users JOIN sessions ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?');
  const createSession = db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)');
  const revokeSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const expireSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const relationship = db.prepare('SELECT sender_id, status FROM relationships WHERE first_id = ? AND second_id = ?');
  const createRelationship = db.prepare("INSERT INTO relationships VALUES (?, ?, ?, 'pending', ?) ON CONFLICT DO NOTHING");
  const acceptRelationship = db.prepare("UPDATE relationships SET status = 'accepted' WHERE first_id = ? AND second_id = ? AND status = 'pending' AND sender_id <> ?");
  const deleteRelationship = db.prepare("DELETE FROM relationships WHERE first_id = ? AND second_id = ? AND status = 'pending' AND sender_id = ?");
  const relationshipsFor = db.prepare(
    'SELECT users.id, users.name, users.handle, users.photo, r.status, r.sender_id FROM relationships r ' +
    'JOIN users ON users.id = CASE WHEN r.first_id = ? THEN r.second_id ELSE r.first_id END ' +
    'WHERE r.first_id = ? OR r.second_id = ? ORDER BY r.created_at DESC'
  );
  const conversations = createConversations({ db, fail, readObject, publicProfile, photoData, getPhoto, relationship, media });

  const limits = new Map();
  let passwordJobs = 0;
  const cleanup = setInterval(() => {
    const now = Date.now();
    expireSessions.run(now);
    for (const [key, limit] of limits) {
      if (limit.until <= now) limits.delete(key);
    }
  }, 60_000);
  cleanup.unref();

  async function hashPassword(password, salt) {
    if (passwordJobs >= 6) fail(503, 'Há muitos acessos agora. Tente novamente em instantes.');
    passwordJobs += 1;
    try { return await deriveKey(password, salt, 64); } finally { passwordJobs -= 1; }
  }

  function signIn(user) {
    const token = randomBytes(32).toString('base64url');
    createSession.run(digestToken(token), user.id, Date.now() + sessionLifetime);
    return { token, profile: publicProfile(user) };
  }

  function checkRate(request, isAuth, userId) {
    const forwarded = trustProxy && request.headers['x-forwarded-for'];
    const address = (typeof forwarded === 'string' && forwarded.split(',').at(-1).trim()) || request.socket.remoteAddress;
    const key = userId ? 'user:' + userId : (isAuth ? 'auth:' : 'api:') + address;
    const now = Date.now();
    let limit = limits.get(key);
    if (!limit || limit.until <= now) {
      if (!limit && limits.size >= 10000) fail(503, 'Tente novamente em instantes.');
      limit = { count: 0, until: now + 60_000 };
      limits.set(key, limit);
    }
    limit.count += 1;
    if (limit.count > (isAuth ? 20 : maxRequestRate)) fail(429, 'Muitas tentativas. Aguarde um minuto.');
  }

  async function route(request, response) {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost');
    const method = request.method;
    if (method === 'GET' && pathname === '/v1/health') return { service: 'Callmont Accounts', version: 1 };

    const register = method === 'POST' && pathname === '/v1/accounts';
    const login = method === 'POST' && pathname === '/v1/session';
    if (register || login) checkRate(request, true);
    if (register) {
      const body = await readObject(request);
      const name = getName(body.name);
      const handle = getHandle(body.handle);
      const email = getEmail(body.email);
      const password = getPassword(body.password, 8);
      const photo = getPhoto(body.photo);
      const salt = randomBytes(16);
      const hash = await hashPassword(password, salt);
      db.exec('BEGIN IMMEDIATE');
      try {
        if (userByHandle.get(handle)) fail(409, 'Esse @ já está em uso.', 'HANDLE_TAKEN');
        if (userByEmail.get(email)) fail(409, 'Já existe uma conta com esse e-mail.', 'EMAIL_TAKEN');
        const id = randomUUID();
        createUser.run(id, name, handle, email, salt, hash, photo);
        const session = signIn({ id, name, handle, photo });
        db.exec('COMMIT');
        return session;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    if (login) {
      const body = await readObject(request);
      const email = getEmail(body.email);
      const password = getPassword(body.password, 1);
      const user = userByEmail.get(email);
      const match = timingSafeEqual(await hashPassword(password, user?.salt || dummySalt), user?.password_hash || dummyHash);
      if (!user || !match) fail(401, 'E-mail ou senha incorretos.', 'INVALID_CREDENTIALS');
      return signIn(user);
    }

    const header = request.headers.authorization;
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(header || '')?.[1];
    const tokenHash = token && digestToken(token);
    const user = tokenHash && userForSession.get(tokenHash, Date.now());
    checkRate(request, false, user?.id);
    if (!user) fail(401, 'Sua sessão expirou. Entre novamente.', 'SESSION_EXPIRED');
    if (method === 'DELETE' && pathname === '/v1/session') {
      revokeSession.run(tokenHash);
      return {};
    }
    const changeHandle = pathname === '/v1/profile/identity';
    if (pathname === '/v1/profile' || changeHandle) {
      if (method === 'GET' && !changeHandle) return publicProfile(user);
      if (method === 'PATCH') {
        const body = await readObject(request);
        const latest = userById.get(user.id);
        const name = getName(body.name);
        const handle = changeHandle ? getHandle(body.handle) : latest.handle;
        const photo = body.photo === undefined ? latest.photo : getPhoto(body.photo);
        const updated = updateUser.get(name, handle, photo, user.id, handle, user.id);
        if (!updated) fail(409, 'Esse @ já está em uso.', 'HANDLE_TAKEN');
        conversations.notifyProfileChange(user.id);
        return publicProfile(updated);
      }
    }
    if (method === 'GET' && pathname === '/v1/people') {
      const found = userByHandle.get(getHandle(searchParams.get('handle')));
      if (!found) fail(404, 'Nenhuma conta com esse @ foi encontrada.', 'HANDLE_NOT_FOUND');
      if (found.id === user.id) fail(400, 'Esse é o seu próprio @.');
      const connection = relationship.get(...[user.id, found.id].sort());
      let status = connection?.status || 'none';
      if (status === 'pending') status = connection.sender_id === user.id ? 'sent' : 'received';
      return { profile: publicProfile(found), status };
    }
    if (method === 'GET' && pathname === '/v1/connections') {
      const result = { friends: [], received: [], sent: [] };
      for (const row of relationshipsFor.all(user.id, user.id, user.id)) {
        const group = row.status === 'accepted' ? 'friends' : row.sender_id === user.id ? 'sent' : 'received';
        result[group].push(publicProfile(row));
      }
      return result;
    }
    if (method === 'POST' && pathname === '/v1/requests') {
      const { id } = await readObject(request);
      if (typeof id !== 'string' || !accountId.test(id) || !userById.get(id)) fail(404, 'Perfil indisponível.');
      if (id === user.id) fail(400, 'Você não pode adicionar seu próprio perfil.');
      if (!createRelationship.run(...[user.id, id].sort(), user.id, Date.now()).changes) {
        fail(409, 'Já existe uma amizade ou solicitação entre vocês.');
      }
      return {};
    }
    const otherId = pathname.match(/^\/v1\/requests\/([^/]+)$/)?.[1];
    if (method === 'PATCH' && otherId && accountId.test(otherId) && otherId !== user.id) {
      const { action } = await readObject(request);
      const pair = [user.id, otherId].sort();
      let result;
      if (action === 'accept') result = acceptRelationship.run(...pair, user.id);
      else if (action === 'decline') result = deleteRelationship.run(...pair, otherId);
      else if (action === 'cancel') result = deleteRelationship.run(...pair, user.id);
      else fail(400, 'Ação inválida.');
      if (!result.changes) fail(409, 'Essa solicitação não está mais disponível.');
      return {};
    }
    if (pathname === '/v1/conversations' || pathname.startsWith('/v1/conversations/')) {
      return conversations.route({ method, pathname, searchParams, request, response, user,
        sessionActive: () => Boolean(userForSession.get(tokenHash, Date.now())) });
    }
    fail(404, 'Endereço indisponível.');
  }

  const server = http.createServer(async (request, response) => {
    let status = 200;
    let data;
    try {
      data = await route(request, response);
    } catch (error) {
      status = error.status || 500;
      if (!error.status) console.error('Callmont Accounts:', error.message);
      data = {
        error: error.status ? error.message : 'O serviço de contas está indisponível.',
        code: error.status ? error.code : 'SERVICE_UNAVAILABLE',
      };
    }
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(JSON.stringify(data));
  });
  server.requestTimeout = 60_000;
  server.on('close', () => {
    clearInterval(cleanup);
    conversations.close();
    db.close();
  });
  return server;
}

if (require.main === module) {
  const database = resolve(process.env.CALLMONT_ACCOUNTS_DB || 'data/accounts.sqlite');
  const host = process.env.CALLMONT_ACCOUNTS_HOST || '127.0.0.1';
  const port = Number(process.env.CALLMONT_ACCOUNTS_PORT || 8788);
  mkdirSync(dirname(database), { recursive: true });
  const server = createAccountsServer({ database, trustProxy: process.env.CALLMONT_ACCOUNTS_TRUST_PROXY === '1' });
  server.listen(port, host, () => console.log('Callmont Accounts em http://' + host + ':' + port));
}

module.exports = { createAccountsServer };
