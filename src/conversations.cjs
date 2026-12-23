const { randomUUID } = require('node:crypto');
const { createConversationCalls } = require('./conversation-calls.cjs');
const { readAttachment, maxAttachmentBase64 } = require('./chat-attachments.cjs');

const identifier = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const pageSize = 50;
const maxGroupMembers = 24;
const maxMessageBody = maxAttachmentBase64 + 32 * 1024;

function createConversations({ db, fail, readObject, publicProfile, photoData, getPhoto, relationship, media }) {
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
    CREATE TABLE IF NOT EXISTS conversation_attachments (
      message_seq INTEGER PRIMARY KEY REFERENCES conversation_messages(seq) ON DELETE CASCADE,
      name TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT, bytes BLOB NOT NULL
    ) STRICT;
  `);
  if (!(db.prepare('PRAGMA table_info(conversation_messages)').all().some(({ name }) => name === 'kind'))) {
    db.exec("ALTER TABLE conversation_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'call'))");
  }

  transaction(() => {
    const messageColumns = db.prepare('PRAGMA table_info(conversation_messages)').all();
    for (const column of ['edited_at', 'deleted_at']) {
      if (!messageColumns.some(({ name }) => name === column)) db.exec('ALTER TABLE conversation_messages ADD COLUMN ' + column + ' INTEGER');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS conversation_message_changes (
        version INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        message_seq INTEGER NOT NULL UNIQUE REFERENCES conversation_messages(seq) ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX IF NOT EXISTS conversation_message_changes_cursor ON conversation_message_changes(conversation_id, version);
      CREATE TRIGGER IF NOT EXISTS conversation_message_changed AFTER UPDATE OF edited_at, deleted_at ON conversation_messages
      BEGIN
        INSERT OR REPLACE INTO conversation_message_changes (conversation_id, message_seq) VALUES (NEW.conversation_id, NEW.seq);
      END;
    `);
    const columns = db.prepare('PRAGMA table_info(conversations)').all();
    if (!columns.some(({ name }) => name === 'photo')) db.exec('ALTER TABLE conversations ADD COLUMN photo BLOB');
    if (!columns.some(({ name }) => name === 'creator_id')) {
      // Older groups only recorded the current owner, who may have inherited the role.
      db.exec('ALTER TABLE conversations ADD COLUMN creator_id TEXT REFERENCES users(id)');
    }
    if (!db.prepare('PRAGMA table_info(conversation_members)').all().some(({ name }) => name === 'is_admin')) {
      db.exec('ALTER TABLE conversation_members ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1))');
    }
  });

  const direct = db.prepare('SELECT id FROM conversations WHERE first_id = ? AND second_id = ?');
  const insertDirect = db.prepare("INSERT INTO conversations (id, kind, first_id, second_id, created_at) VALUES (?, 'direct', ?, ?, ?)");
  const addMember = db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)');
  const insertGroup = db.prepare("INSERT INTO conversations (id, kind, name, owner_id, creator_id, photo, created_at) VALUES (?, 'group', ?, ?, ?, ?, ?)");
  const renameGroup = db.prepare('UPDATE conversations SET name = ? WHERE id = ?');
  const setGroupPhoto = db.prepare('UPDATE conversations SET photo = ? WHERE id = ?');
  const setAdmin = db.prepare('UPDATE conversation_members SET is_admin = ? WHERE conversation_id = ? AND user_id = ?');
  const setOwner = db.prepare('UPDATE conversations SET owner_id = ? WHERE id = ?');
  const removeMember = db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?');
  const memberConversation = db.prepare(`SELECT c.*, m.is_admin FROM conversations c JOIN conversation_members m ON m.conversation_id = c.id
    WHERE c.id = ? AND m.user_id = ?`);
  const memberProfiles = db.prepare(`SELECT u.id, u.name, u.handle, u.photo, m.is_admin FROM conversation_members m JOIN users u ON u.id = m.user_id
    WHERE m.conversation_id = ? ORDER BY u.name, u.id`);
  const memberIds = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? ORDER BY rowid');
  const conversationPeers = db.prepare(`SELECT DISTINCT peer.user_id FROM conversation_members own
    JOIN conversation_members peer ON peer.conversation_id = own.conversation_id WHERE own.user_id = ?`);
  const messagesWithAttachments = `SELECT m.*, COALESCE(ch.version, 0) AS change_version,
    a.name AS attachment_name, a.size AS attachment_size, a.mime AS attachment_mime
    FROM conversation_messages m LEFT JOIN conversation_attachments a ON a.message_seq = m.seq
    LEFT JOIN conversation_message_changes ch ON ch.message_seq = m.seq`;
  const historyBefore = db.prepare(`${messagesWithAttachments} WHERE m.conversation_id = ? AND m.seq < ? ORDER BY m.seq DESC LIMIT ?`);
  const historyAfter = db.prepare(`${messagesWithAttachments} WHERE m.conversation_id = ? AND m.seq > ? ORDER BY m.seq LIMIT ?`);
  const changesAfter = db.prepare(`${messagesWithAttachments} WHERE ch.conversation_id = ? AND ch.version > ?
    ORDER BY ch.version LIMIT ?`);
  const latestChange = db.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM conversation_message_changes WHERE conversation_id = ?');
  const messageBySeq = db.prepare(`${messagesWithAttachments} WHERE m.conversation_id = ? AND m.seq = ?`);
  const editMessage = db.prepare('UPDATE conversation_messages SET body = ?, edited_at = ? WHERE seq = ?');
  const deleteMessage = db.prepare("UPDATE conversation_messages SET body = '', deleted_at = ? WHERE seq = ?");
  const deleteAttachment = db.prepare('DELETE FROM conversation_attachments WHERE message_seq = ?');
  const insertMessage = db.prepare(`INSERT INTO conversation_messages (conversation_id, author_id, client_id, body, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (conversation_id, author_id, client_id) DO NOTHING`);
  const insertCallEvent = db.prepare(`INSERT INTO conversation_messages (conversation_id, author_id, client_id, body, created_at, kind)
    VALUES (?, ?, ?, ?, ?, 'call')`);
  const messageByClient = db.prepare(`${messagesWithAttachments} WHERE m.conversation_id = ? AND m.author_id = ? AND m.client_id = ?`);
  const insertAttachment = db.prepare('INSERT INTO conversation_attachments (message_seq, name, size, mime, bytes) VALUES (?, ?, ?, ?, ?)');
  const attachmentForConversation = db.prepare(`SELECT a.name, a.size, a.bytes FROM conversation_attachments a
    JOIN conversation_messages m ON m.seq = a.message_seq WHERE m.conversation_id = ? AND m.seq = ? AND m.deleted_at IS NULL`);
  const markRead = db.prepare(`UPDATE conversation_members SET last_read = ? WHERE conversation_id = ? AND user_id = ? AND last_read < ?`);
  const messageExists = db.prepare('SELECT seq FROM conversation_messages WHERE conversation_id = ? AND seq = ?');
  const authorProfile = db.prepare('SELECT name, photo FROM users WHERE id = ?');
  const forUser = db.prepare(`
    SELECT c.*, peer.name AS peer_name, peer.handle AS peer_handle, peer.id AS peer_id, peer.photo AS peer_photo,
      CASE WHEN latest.deleted_at IS NOT NULL THEN 'Mensagem excluída' ELSE COALESCE(NULLIF(latest.body, ''), attachment.name) END AS last_body,
      CASE WHEN latest.deleted_at IS NOT NULL THEN 'deleted' ELSE latest.kind END AS last_kind, latest.created_at AS last_at,
      (SELECT COUNT(*) FROM conversation_messages msg WHERE msg.conversation_id = c.id
        AND msg.seq > m.last_read AND msg.author_id <> m.user_id AND msg.deleted_at IS NULL) AS unread
    FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
    LEFT JOIN users peer ON c.kind = 'direct' AND peer.id = CASE WHEN c.first_id = m.user_id THEN c.second_id ELSE c.first_id END
    LEFT JOIN conversation_messages latest ON latest.seq = (SELECT MAX(seq) FROM conversation_messages WHERE conversation_id = c.id)
    LEFT JOIN conversation_attachments attachment ON attachment.message_seq = latest.seq
    WHERE m.user_id = ? ORDER BY COALESCE(latest.created_at, c.created_at) DESC, c.id
  `);

  const instance = randomUUID();
  const revisions = new Map();
  const waiting = new Map();
  let revision = 0;
  const calls = createConversationCalls({ db, media, fail, transaction, members, notifyUsers,
    recordEvent: (id, userId, text) => insertCallEvent.run(id, userId, randomUUID(), text, Date.now()) });
  const callSweep = setInterval(calls.sweep, 2500);
  callSweep.unref();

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

  function groupDetails(body, owner, current = []) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 64 || /[\u0000-\u001f\u007f]/u.test(name)) fail(400, 'Use de 1 a 64 caracteres no nome do grupo.');
    const requested = body.memberIds;
    if (!Array.isArray(requested) || requested.length >= maxGroupMembers ||
      requested.some((id) => typeof id !== 'string' || !identifier.test(id) || id === owner)) {
      fail(400, 'Selecione até 23 participantes para o grupo.');
    }
    const desired = [...new Set(requested)];
    for (const id of desired) {
      if (!current.includes(id) && relationship.get(...[owner, id].sort())?.status !== 'accepted') {
        fail(403, 'Você só pode adicionar amigos ao grupo.');
      }
    }
    return { name, desired };
  }

  function createGroup(owner, body) {
    const id = randomUUID();
    const added = transaction(() => {
      const { name, desired } = groupDetails(body, owner);
      if (!desired.length) fail(400, 'Adicione pelo menos um amigo ao grupo.');
      const groupMembers = [owner, ...desired];
      insertGroup.run(id, name, owner, owner, getPhoto(body.photo, 'Selecione uma imagem de grupo válida.'), Date.now());
      for (const member of groupMembers) addMember.run(id, member);
      return groupMembers;
    });
    notifyUsers(added);
    return { id };
  }

  function updateGroup(id, userId, body) {
    const { affected, removed } = transaction(() => {
      const group = requireGroup(id, userId);
      const isOwner = group.owner_id === userId;
      const editingMembers = body.name !== undefined || body.memberIds !== undefined || body.adminIds !== undefined;
      if (!isOwner && (editingMembers || !group.is_admin)) {
        fail(403, 'Sua função no grupo não permite esta alteração.');
      }
      const current = members(id);
      if (body.photo !== undefined) setGroupPhoto.run(getPhoto(body.photo, 'Selecione uma imagem de grupo válida.'), id);
      if (!editingMembers) return { affected: current, removed: [] };

      const { name, desired } = groupDetails(body, userId, current);
      const admins = body.adminIds;
      if (admins !== undefined && (!Array.isArray(admins) || admins.length > desired.length ||
          admins.some((member) => !desired.includes(member)))) {
        fail(400, 'Selecione administradores entre os membros do grupo.');
      }

      renameGroup.run(name, id);
      const removed = current.filter((member) => member !== userId && !desired.includes(member));
      for (const member of removed) removeMember.run(id, member);
      for (const member of desired) {
        if (!current.includes(member)) addMember.run(id, member);
        if (admins !== undefined) setAdmin.run(Number(admins.includes(member)), id, member);
      }
      return { affected: new Set([...current, ...desired]), removed };
    });
    calls.invalidateMembers(id, removed);
    notifyUsers(affected);
    return {};
  }

  function leaveGroup(id, userId) {
    const remaining = transaction(() => {
      const group = requireGroup(id, userId);
      removeMember.run(id, userId);
      const next = members(id);
      if (group.owner_id === userId && next.length) setOwner.run(next[0], id);
      return next;
    });
    calls.invalidateMembers(id, [userId]);
    notifyUsers([userId, ...remaining]);
    return {};
  }

  function publicMessage(row) {
    const message = { seq: row.seq, authorId: row.author_id, clientId: row.client_id, text: row.body, kind: row.kind, createdAt: row.created_at };
    if (row.change_version) message.changeVersion = row.change_version;
    if (row.deleted_at !== null) {
      message.deleted = true;
      message.text = '';
      return message;
    }
    if (row.edited_at !== null) message.edited = true;
    if (row.attachment_name) {
      message.attachment = { name: row.attachment_name, size: row.attachment_size, mime: row.attachment_mime };
    }
    return message;
  }

  function requireConversation(id, userId) {
    const conversation = memberConversation.get(id, userId);
    if (!conversation) fail(404, 'Conversa indisponível.', 'CONVERSATION_NOT_FOUND');
    return conversation;
  }

  function requireGroup(id, userId) {
    const conversation = requireConversation(id, userId);
    if (conversation.kind !== 'group') fail(400, 'Esta conversa é individual.');
    return conversation;
  }

  function changeMessage(conversation, userId, seq, deleting, { text, version }) {
    if (!Number.isSafeInteger(seq) || seq < 1) fail(404, 'Mensagem indisponível.');
    if (!Number.isSafeInteger(version) || version < 0) fail(400, 'Versão de mensagem inválida.');
    if (!deleting && (typeof text !== 'string' || text.length > 4000)) fail(400, 'Escreva uma mensagem de até 4.000 caracteres.');
    const result = transaction(() => {
      const current = messageBySeq.get(conversation.id, seq);
      if (!current) fail(404, 'Mensagem indisponível.');
      if (current.author_id !== userId || current.kind !== 'text') fail(403, 'Você só pode alterar suas próprias mensagens.');
      if (deleting && current.deleted_at !== null) return { changed: false, message: publicMessage(current) };
      if (current.deleted_at !== null || current.change_version !== version) {
        fail(409, 'A mensagem mudou. Abra as ações da mensagem novamente.');
      }
      if (!deleting && !text.trim() && !current.attachment_name) fail(400, 'Escreva uma mensagem de até 4.000 caracteres.');
      if (!deleting && text.trim() === current.body) return { changed: false, message: publicMessage(current) };
      if (deleting) {
        deleteMessage.run(Date.now(), seq);
        deleteAttachment.run(seq);
      } else editMessage.run(text.trim(), Date.now(), seq);
      return { changed: true, message: publicMessage(messageBySeq.get(conversation.id, seq)) };
    });
    if (result.changed) notifyUsers(members(conversation.id));
    return { message: result.message };
  }

  function messagePage(conversation, params) {
    const id = conversation.id;
    const after = params.has('after');
    const raw = params.get(after ? 'after' : 'before');
    const cursor = raw === null ? Number.MAX_SAFE_INTEGER : Number(raw);
    if (!Number.isSafeInteger(cursor) || cursor < 0 || (raw !== null && !/^\d+$/.test(raw))) fail(400, 'Página de mensagens inválida.');
    const query = after ? historyAfter : historyBefore;
    const rows = query.all(id, cursor, pageSize + 1);
    const changeCursor = params.get('changesAfter');
    if (changeCursor !== null && (!/^\d+$/.test(changeCursor) || !Number.isSafeInteger(Number(changeCursor)))) {
      fail(400, 'Página de mensagens inválida.');
    }
    const changed = changeCursor === null ? [] : changesAfter.all(id, Number(changeCursor), pageSize + 1);
    const profiles = memberProfiles.all(id);
    const byAuthor = new Map(profiles.map((author) => [author.id, author]));
    const authors = [];
    function withAuthor(row) {
      let author = byAuthor.get(row.author_id);
      if (!author) {
        author = authorProfile.get(row.author_id);
        byAuthor.set(row.author_id, author);
        authors.push({ id: row.author_id, name: author.name, photo: photoData(author.photo) });
      }
      return { ...publicMessage(row), authorName: author.name };
    }
    const messages = rows.slice(0, pageSize).map(withAuthor);
    const changes = changed.slice(0, pageSize).map(withAuthor);
    if (!after) messages.reverse();
    return {
      id,
      kind: conversation.kind,
      name: conversation.name,
      ownerId: conversation.owner_id,
      creatorId: conversation.creator_id,
      photo: photoData(conversation.photo),
      members: profiles.map((row) => ({
        ...publicProfile(row),
        role: row.id === conversation.owner_id ? 'owner' : row.is_admin ? 'admin' : 'member',
      })),
      authors,
      call: calls.state(id),
      messages,
      hasMore: rows.length > pageSize,
      changes,
      changesThrough: changeCursor === null ? latestChange.get(id).version : changes.at(-1)?.changeVersion ?? Number(changeCursor),
      changesHasMore: changed.length > pageSize,
    };
  }

  async function route({ method, pathname, searchParams, request, response, user, sessionActive }) {
    const userId = user.id;
    if (method === 'GET' && pathname === '/v1/conversations') {
      const known = searchParams.get('since');
      if (known === version(userId)) {
        await waitForChange(userId, response);
        if (response.destroyed) return {};
        if (!sessionActive()) fail(401, 'Sua sessão expirou. Entre novamente.', 'SESSION_EXPIRED');
        if (known === version(userId)) return { version: known };
      }
      return {
        version: version(userId),
        conversations: forUser.all(userId).map((row) => ({
          id: row.id, kind: row.kind, name: row.name || row.peer_name,
          photo: photoData(row.photo),
          peer: row.peer_id ? publicProfile({ id: row.peer_id, name: row.peer_name, handle: row.peer_handle, photo: row.peer_photo }) : null,
          lastText: row.last_body, lastKind: row.last_kind, lastAt: row.last_at, unread: row.unread, call: calls.state(row.id),
        })),
      };
    }
    if (method === 'POST' && pathname === '/v1/conversations/direct') {
      const { friendId } = await readObject(request);
      return directConversation(userId, friendId);
    }
    if (method === 'POST' && pathname === '/v1/conversations/groups') return createGroup(userId, await readObject(request));
    const target = /^\/v1\/conversations\/([0-9a-f-]+)(?:\/(messages(?:\/(\d+))?|read|members|calls|attachments\/(\d+)))?$/.exec(pathname);
    if (!target || !identifier.test(target[1])) fail(404, 'Endereço indisponível.');
    const [, id, action, messageSeq, attachmentSeq] = target;
    if ((method === 'PATCH' || method === 'DELETE') && messageSeq) {
      requireConversation(id, userId);
      const body = await readObject(request);
      if (!sessionActive()) fail(401, 'Sua sessão expirou. Entre novamente.', 'SESSION_EXPIRED');
      return changeMessage(requireConversation(id, userId), userId, Number(messageSeq), method === 'DELETE', body);
    }
    if (method === 'GET' && attachmentSeq) {
      requireConversation(id, userId);
      const seq = Number(attachmentSeq);
      const attachment = Number.isSafeInteger(seq) && attachmentForConversation.get(id, seq);
      if (!attachment) fail(404, 'Anexo indisponível.');
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': attachment.size,
        'Content-Disposition': 'attachment',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Callmont-Filename': encodeURIComponent(attachment.name),
      });
      response.end(attachment.bytes);
      return;
    }
    if (method === 'GET' && !action) return messagePage(requireConversation(id, userId), searchParams);
    if (method === 'PATCH' && !action) return updateGroup(id, userId, await readObject(request));
    if (method === 'DELETE' && action === 'members') return leaveGroup(id, userId);
    if (method === 'POST' && action === 'calls') {
      const body = await readObject(request);
      return calls.change(requireConversation(id, userId), user, body.action, body);
    }
    if (method === 'POST' && action === 'messages') {
      requireConversation(id, userId);
      const { clientId, text, attachment: upload } = await readObject(request, maxMessageBody, 'O arquivo deve ter até 10 MB.');
      if (typeof clientId !== 'string' || !identifier.test(clientId) || typeof text !== 'string' || text.length > 4000 ||
          (!text.trim() && upload == null)) {
        fail(400, 'Escreva uma mensagem de até 4.000 caracteres.');
      }
      if (!sessionActive()) fail(401, 'Sua sessão expirou. Entre novamente.', 'SESSION_EXPIRED');
      requireConversation(id, userId);
      const attachment = upload == null ? null : readAttachment(upload, fail);
      const body = text.trim();
      const { created, saved } = transaction(() => {
        const result = insertMessage.run(id, userId, clientId, body, Date.now());
        if (result.changes && attachment) {
          insertAttachment.run(result.lastInsertRowid, attachment.name, attachment.size, attachment.mime, attachment.bytes);
        }
        const row = messageByClient.get(id, userId, clientId);
        if (!result.changes && !row.change_version) {
          const known = row.attachment_name ? attachmentForConversation.get(id, row.seq) : null;
          const sameFile = known ? attachment && known.name === attachment.name &&
            attachment.bytes.equals(known.bytes) : !attachment;
          if (row.body !== body || !sameFile) fail(409, 'Essa identificação já pertence a outra mensagem.');
        }
        return { created: result.changes, saved: row };
      });
      if (created) notifyUsers(members(id));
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

  return {
    route,
    notifyProfileChange: (id) => notifyUsers(conversationPeers.all(id).map(({ user_id }) => user_id)),
    close: () => { clearInterval(callSweep); calls.close(); },
  };
}

module.exports = { createConversations };
