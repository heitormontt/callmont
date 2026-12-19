const { randomUUID } = require('node:crypto');

const identifier = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const pageSize = 50;

function createConversations({ db, fail, readObject, publicProfile, relationship }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
      name TEXT, owner_id TEXT REFERENCES users(id),
      first_id TEXT REFERENCES users(id), second_id TEXT REFERENCES users(id),
      created_at INTEGER NOT NULL, UNIQUE (first_id, second_id),
      CHECK ((kind = 'direct' AND first_id IS NOT NULL AND second_id IS NOT NULL
        AND first_id < second_id AND name IS NULL AND owner_id IS NULL)
        OR (kind = 'group' AND name IS NOT NULL AND owner_id IS NOT NULL AND first_id IS NULL AND second_id IS NULL))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id TEXT NOT NULL REFERENCES conversations(id), user_id TEXT NOT NULL REFERENCES users(id),
      last_read INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (conversation_id, user_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS conversation_members_user ON conversation_members(user_id, conversation_id);
    CREATE TABLE IF NOT EXISTS conversation_messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES conversations(id),
      author_id TEXT NOT NULL REFERENCES users(id), client_id TEXT NOT NULL, body TEXT NOT NULL,
      created_at INTEGER NOT NULL, UNIQUE (conversation_id, author_id, client_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS conversation_messages_history ON conversation_messages(conversation_id, seq);
  `);

  const direct = db.prepare('SELECT id FROM conversations WHERE first_id = ? AND second_id = ?');
  const insertDirect = db.prepare("INSERT INTO conversations (id, kind, first_id, second_id, created_at) VALUES (?, 'direct', ?, ?, ?)");
  const addMember = db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)');
  const memberConversation = db.prepare(`SELECT c.* FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
    WHERE c.id = ? AND m.user_id = ?`);
  const memberProfiles = db.prepare(`SELECT u.id, u.name, u.handle, u.photo FROM conversation_members m JOIN users u ON u.id = m.user_id
    WHERE m.conversation_id = ? ORDER BY u.name, u.id`);
  const memberIds = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?');
  const historyBefore = db.prepare(`SELECT * FROM conversation_messages WHERE conversation_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?`);
  const historyAfter = db.prepare(`SELECT * FROM conversation_messages WHERE conversation_id = ? AND seq > ? ORDER BY seq LIMIT ?`);
  const insertMessage = db.prepare(`INSERT INTO conversation_messages (conversation_id, author_id, client_id, body, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (conversation_id, author_id, client_id) DO NOTHING`);
  const messageByClient = db.prepare('SELECT * FROM conversation_messages WHERE conversation_id = ? AND author_id = ? AND client_id = ?');
  const markRead = db.prepare(`UPDATE conversation_members SET last_read = ? WHERE conversation_id = ? AND user_id = ? AND last_read < ?`);
  const messageExists = db.prepare('SELECT seq FROM conversation_messages WHERE conversation_id = ? AND seq = ?');
  const forUser = db.prepare(`
    SELECT c.*, peer.name AS peer_name, peer.handle AS peer_handle, peer.id AS peer_id,
      latest.body AS last_body, latest.created_at AS last_at,
      (SELECT COUNT(*) FROM conversation_messages msg WHERE msg.conversation_id = c.id
        AND msg.seq > m.last_read AND msg.author_id <> m.user_id) AS unread
    FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
    LEFT JOIN users peer ON c.kind = 'direct' AND peer.id = CASE WHEN c.first_id = m.user_id THEN c.second_id ELSE c.first_id END
    LEFT JOIN conversation_messages latest ON latest.seq = (SELECT MAX(seq) FROM conversation_messages WHERE conversation_id = c.id)
    WHERE m.user_id = ? ORDER BY COALESCE(latest.created_at, c.created_at) DESC, c.id
  `);

  const instance = randomUUID();
  const revisions = new Map();
  const waiting = new Map();
  let revision = 0;

  function version(userId) { return `${instance}:${revisions.get(userId) || 0}`; }

  function notifyUsers(userIds) {
    revision += 1;
    for (const id of userIds) {
      revisions.set(id, revision);
      for (const wake of waiting.get(id) || []) wake();
    }
  }

  function members(id) { return memberIds.all(id).map(({ user_id: userId }) => userId); }

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function waitForChange(userId, response) {
    const pending = waiting.get(userId) || new Set();
    if (pending.size >= 6) fail(429, 'Há muitas sessões abertas para esta conta.');
    waiting.set(userId, pending);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        pending.delete(done);
        if (!pending.size) waiting.delete(userId);
        response.off('close', done);
        resolve();
      };
      const timer = setTimeout(done, 18_000);
      pending.add(done);
      response.once('close', done);
    });
  }

  function directConversation(userId, friendId) {
    if (typeof friendId !== 'string' || !identifier.test(friendId) || friendId === userId) fail(400, 'Selecione um amigo.');
    const pair = [userId, friendId].sort();
    const result = transaction(() => {
      if (relationship.get(...pair)?.status !== 'accepted') fail(403, 'Adicione essa pessoa como amiga primeiro.');
      const existing = direct.get(...pair);
      if (existing) return existing;
      const id = randomUUID();
      insertDirect.run(id, ...pair, Date.now());
      for (const member of pair) addMember.run(id, member);
      return { id, created: true };
    });
    if (result.created) notifyUsers(pair);
    return { id: result.id };
  }

  function publicMessage(row) {
    return { seq: row.seq, authorId: row.author_id, clientId: row.client_id, text: row.body, createdAt: row.created_at };
  }

  function requireConversation(id, userId) {
    const conversation = memberConversation.get(id, userId);
    if (!conversation) fail(404, 'Conversa indisponível.');
    return conversation;
  }

  function messagePage(conversation, params) {
    const id = conversation.id;
    const after = params.has('after');
    const raw = params.get(after ? 'after' : 'before');
    const cursor = raw === null ? Number.MAX_SAFE_INTEGER : Number(raw);
    if (!Number.isSafeInteger(cursor) || cursor < 0 || (raw !== null && !/^\d+$/.test(raw))) fail(400, 'Página de mensagens inválida.');
    const query = after ? historyAfter : historyBefore;
    const rows = query.all(id, cursor, pageSize + 1);
    const messages = rows.slice(0, pageSize).map(publicMessage);
    if (!after) messages.reverse();
    return {
      id,
      kind: conversation.kind,
      name: conversation.name,
      ownerId: conversation.owner_id,
      members: memberProfiles.all(id).map(publicProfile),
      messages,
      hasMore: rows.length > pageSize,
    };
  }

  async function route({ method, pathname, searchParams, request, response, user, sessionActive }) {
    const userId = user.id;
    if (method === 'GET' && pathname === '/v1/conversations') {
      const known = searchParams.get('since');
      if (known === version(userId)) {
        await waitForChange(userId, response);
        if (response.destroyed) return {};
        if (!sessionActive()) fail(401, 'Sua sessão expirou. Entre novamente.');
        if (known === version(userId)) return { version: known };
      }
      return {
        version: version(userId),
        conversations: forUser.all(userId).map((row) => ({
          id: row.id, kind: row.kind, name: row.name || row.peer_name,
          peer: row.peer_id ? { id: row.peer_id, name: row.peer_name, handle: row.peer_handle } : null,
          lastText: row.last_body, lastAt: row.last_at, unread: row.unread,
        })),
      };
    }
    if (method === 'POST' && pathname === '/v1/conversations/direct') {
      const { friendId } = await readObject(request);
      return directConversation(userId, friendId);
    }
    const target = /^\/v1\/conversations\/([0-9a-f-]+)(?:\/(messages|read))?$/.exec(pathname);
    if (!target || !identifier.test(target[1])) fail(404, 'Endereço indisponível.');
    const [, id, action] = target;
    if (method === 'GET' && !action) return messagePage(requireConversation(id, userId), searchParams);
    if (method === 'POST' && action === 'messages') {
      const { clientId, text } = await readObject(request);
      if (typeof clientId !== 'string' || !identifier.test(clientId) || typeof text !== 'string' || !text.trim() || text.length > 4000) {
        fail(400, 'Escreva uma mensagem de até 4.000 caracteres.');
      }
      requireConversation(id, userId);
      const result = insertMessage.run(id, userId, clientId, text.trim(), Date.now());
      const saved = messageByClient.get(id, userId, clientId);
      if (result.changes) notifyUsers(members(id));
      else if (saved.body !== text.trim()) fail(409, 'Essa identificação já pertence a outra mensagem.');
      return { message: publicMessage(saved) };
    }
    if (method === 'POST' && action === 'read') {
      const { seq } = await readObject(request);
      requireConversation(id, userId);
      if (!Number.isSafeInteger(seq) || seq < 1 || !messageExists.get(id, seq)) fail(400, 'Mensagem indisponível.');
      if (markRead.run(seq, id, userId, seq).changes) notifyUsers([userId]);
      return {};
    }
    fail(404, 'Endereço indisponível.');
  }

  return route;
}

module.exports = { createConversations };
