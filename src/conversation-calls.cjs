const { randomUUID } = require('node:crypto');

const ringTime = 35_000;
const leaseTime = 35_000;
const events = { missed: 'Chamada perdida', ended: 'Chamada encerrada', declined: 'Chamada recusada', canceled: 'Chamada cancelada' };

function createConversationCalls({ db, media, fail, transaction, members, notifyUsers, recordEvent }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversation_calls (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
      caller_id TEXT NOT NULL REFERENCES users(id), state TEXT NOT NULL CHECK (state IN ('ringing', 'active')),
      expires_at INTEGER NOT NULL, UNIQUE (conversation_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS conversation_call_members (
      call_id TEXT NOT NULL REFERENCES conversation_calls(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id), lease TEXT NOT NULL, expires_at INTEGER NOT NULL,
      connected INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (call_id, user_id), UNIQUE (user_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS conversation_media_cleanup (
      call_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (call_id, user_id)
    ) STRICT;
  `);
  const find = db.prepare('SELECT * FROM conversation_calls WHERE conversation_id = ?');
  const byId = db.prepare('SELECT * FROM conversation_calls WHERE id = ?');
  const conversationKind = db.prepare('SELECT kind FROM conversations WHERE id = ?');
  const start = db.prepare('INSERT INTO conversation_calls (id, conversation_id, caller_id, state, expires_at) VALUES (?, ?, ?, ?, ?)');
  const activate = db.prepare("UPDATE conversation_calls SET state = 'active', expires_at = ? WHERE id = ?");
  const removeCall = db.prepare('DELETE FROM conversation_calls WHERE id = ?');
  const roster = db.prepare('SELECT user_id, connected FROM conversation_call_members WHERE call_id = ?');
  const occupied = db.prepare('SELECT 1 FROM conversation_call_members WHERE user_id = ?');
  const claim = db.prepare('INSERT INTO conversation_call_members (call_id, user_id, lease, expires_at) VALUES (?, ?, ?, ?)');
  const renew = db.prepare('UPDATE conversation_call_members SET connected = 1, expires_at = ? WHERE call_id = ? AND user_id = ? AND lease = ?');
  const member = db.prepare('SELECT * FROM conversation_call_members WHERE call_id = ? AND user_id = ?');
  const removeMember = db.prepare('DELETE FROM conversation_call_members WHERE call_id = ? AND user_id = ?');
  const expiredMembers = db.prepare('SELECT call_id, user_id FROM conversation_call_members WHERE expires_at <= ?');
  const expiredCalls = db.prepare(`SELECT c.* FROM conversation_calls c JOIN conversations chat ON chat.id = c.conversation_id
    WHERE c.expires_at <= ? AND (c.state = 'ringing' OR
      (chat.kind = 'direct' AND (SELECT COUNT(*) FROM conversation_call_members m
        WHERE m.call_id = c.id AND m.connected = 1) < 2) OR
      (chat.kind = 'group' AND NOT EXISTS (SELECT 1 FROM conversation_call_members m WHERE m.call_id = c.id)))`);
  const addCleanup = db.prepare('INSERT OR IGNORE INTO conversation_media_cleanup (call_id, user_id) VALUES (?, ?)');
  const pendingCleanup = db.prepare('SELECT * FROM conversation_media_cleanup ORDER BY rowid LIMIT 50');
  const hasCleanup = db.prepare('SELECT 1 FROM conversation_media_cleanup WHERE call_id = ? AND user_id = ?');
  const removeCleanup = db.prepare('DELETE FROM conversation_media_cleanup WHERE call_id = ? AND user_id = ?');
  let cleaning;
  let closed = false;

  function state(id) {
    const call = find.get(id);
    return call ? { id: call.id, callerId: call.caller_id, state: call.state,
      expiresAt: call.expires_at,
      participantIds: roster.all(call.id).filter((entry) => entry.connected).map((entry) => entry.user_id) } : null;
  }

  function finish(call, outcome) {
    removeCall.run(call.id);
    if (call.state === 'active') addCleanup.run(call.id, '');
    recordEvent(call.conversation_id, call.caller_id, events[outcome]);
  }

  function depart(call, userId, provisional = false) {
    if (!removeMember.run(call.id, userId).changes) return false;
    if (!provisional && (conversationKind.get(call.conversation_id).kind === 'direct' || !roster.all(call.id).length)) finish(call, 'ended');
    else addCleanup.run(call.id, userId);
    return true;
  }

  function cleanMedia() {
    if (!media || closed) return;
    cleaning ??= Promise.resolve().then(async () => {
      if (closed) return;
      for (const job of pendingCleanup.all()) {
        try {
          if (job.user_id) await media.remove(job.call_id, job.user_id);
          else await media.close(job.call_id);
          if (closed) return;
          removeCleanup.run(job.call_id, job.user_id);
        } catch (error) { console.error('Callmont LiveKit:', error.message); }
      }
    }).finally(() => { cleaning = undefined; });
    return cleaning;
  }

  function sweep() {
    const changed = transaction(() => {
      const all = new Set();
      const now = Date.now();
      for (const row of expiredMembers.all(now)) {
        const call = byId.get(row.call_id);
        if (call && depart(call, row.user_id)) all.add(call.conversation_id);
      }
      for (const call of expiredCalls.all(now)) {
        finish(call, call.state === 'ringing' ? 'missed' : 'ended');
        all.add(call.conversation_id);
      }
      return all;
    });
    for (const id of changed) notifyUsers(members(id));
    void cleanMedia();
  }

  function invalidateMembers(id, removed) {
    if (!removed.length) return;
    transaction(() => {
      for (const userId of removed) {
        const active = find.get(id);
        if (active) depart(active, userId);
      }
    });
    void cleanMedia();
  }

  async function change(conversation, user, action, { callId, lease: previousLease, abandon }) {
    if (!media) fail(503, 'O serviço de voz ainda não foi configurado.');
    sweep();
    const id = conversation.id;
    const result = transaction(() => {
      const current = find.get(id);
      if (action === 'start') {
        if (current) fail(409, 'Já existe uma chamada nesta conversa.');
        if (occupied.get(user.id)) fail(409, 'Saia da chamada atual primeiro.');
        const created = randomUUID();
        start.run(created, id, user.id, conversation.kind === 'direct' ? 'ringing' : 'active', Date.now() + ringTime);
        return { changed: true, call: state(id) };
      }
      if (!current || current.id !== callId) {
        if (action === 'leave') return {};
        fail(409, 'Esta chamada já terminou.', 'CALL_ENDED');
      }
      const caller = current.caller_id === user.id;
      if (action === 'accept' || action === 'decline' || action === 'cancel') {
        if (action === 'accept' && !caller && conversation.kind === 'direct' && current.state === 'active') {
          return { call: state(id) };
        }
        if (current.state !== 'ringing' || (action === 'cancel' ? !caller : caller)) fail(409, 'Esta ação não está disponível.');
        if (action === 'accept') {
          if (occupied.get(user.id)) fail(409, 'Saia da chamada atual primeiro.');
          activate.run(Date.now() + ringTime, callId);
        } else finish(current, action === 'cancel' ? 'canceled' : 'declined');
        return { changed: true, call: state(id) };
      }
      if (current.state !== 'active') fail(409, 'A chamada ainda está tocando.');
      if (action === 'join') {
        if (occupied.get(user.id) || hasCleanup.get(callId, user.id)) fail(409, 'Aguarde a saída da chamada anterior.');
        const lease = randomUUID();
        claim.run(callId, user.id, lease, Date.now() + leaseTime);
        const title = conversation.name || 'Chamada individual';
        return { lease, connection: { id: callId, title, ...media.credentials(callId, user) } };
      }
      const previous = member.get(callId, user.id);
      if (action === 'leave') {
        const provisional = abandon === true && conversation.kind === 'direct' && !previous?.connected;
        const changed = Boolean(previous && previous.lease === previousLease && depart(current, user.id, provisional));
        return { changed, call: state(id) };
      }
      if (action === 'presence') {
        if (!previous || previous.lease !== previousLease) fail(409, 'A conexão com a chamada expirou.', 'CALL_ENDED');
        renew.run(Date.now() + leaseTime, callId, user.id, previousLease);
        return { changed: !previous.connected };
      }
      fail(400, 'Ação de chamada inválida.');
    });
    if (result.changed) notifyUsers(members(id));
    const cleanup = cleanMedia();
    if (action === 'leave' && typeof callId === 'string' && hasCleanup.get(callId, user.id)) {
      await cleanup;
      if (hasCleanup.get(callId, user.id)) fail(503, 'Aguarde a saída da chamada anterior.');
    }
    return result;
  }

  return { state, change, sweep, invalidateMembers, close: () => { closed = true; } };
}

module.exports = { createConversationCalls, leaseTime };
