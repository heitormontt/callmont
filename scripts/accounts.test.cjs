const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { createAccountsServer } = require('../src/accounts-server.cjs');

const photo = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQ36JUuv+BiOh/AAA=';
const author = { name: 'Ana Lima', handle: '@analima', email: 'ana@example.test', password: 'uma-senha-longa', photo };
const guest = { name: 'Bia Souza', handle: '@biasouza', email: 'bia@example.test', password: 'outra-senha-longa' };

async function start(database) {
  const media = { credentials: () => ({ url: 'ws://127.0.0.1:8901', token: 'teste' }), remove: async () => {}, close: async () => {} };
  const server = createAccountsServer({ database, media });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

test('accounts, avatars, sessions and reciprocal friendships persist in SQLite', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'callmont-accounts-'));
  const database = join(folder, 'accounts.sqlite');
  let service;
  async function send(path, { method = 'GET', token, body, expected = 200 } = {}) {
    const response = await fetch(service.origin + '/v1/' + path, {
      method, headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }

  try {
    service = await start(database);
    assert.equal((await send('connections', { expected: 401 })).code, 'SESSION_EXPIRED');
    const ana = await send('accounts', { method: 'POST', body: author });
    const bia = await send('accounts', { method: 'POST', body: guest });
    assert.equal(ana.profile.photo, photo);
    assert.equal(bia.profile.photo, null);
    assert.deepEqual(Object.keys(ana.profile).sort(), ['handle', 'id', 'name', 'photo']);
    await send('accounts', { method: 'POST', body: { ...guest, handle: 'ANALIMA' }, expected: 409 });
    await send('session', { method: 'POST', body: { email: author.email, password: 'incorreta' }, expected: 401 });
    await send('people?handle=analima', { token: ana.token, expected: 400 });
    await send('people?handle=ninguem', { token: ana.token, expected: 404 });
    const result = await send('people?handle=%40BIASOUZA', { token: ana.token });
    assert.equal(result.profile.id, bia.profile.id);
    assert.equal(result.status, 'none');

    const add = (from, to, expected = 200) => send('requests', { method: 'POST', token: from.token, body: { id: to.profile.id }, expected });
    const act = (from, to, action, expected = 200) => send('requests/' + to.profile.id, { method: 'PATCH', token: from.token, body: { action }, expected });
    await add(ana, ana, 400);
    const [first, second] = await Promise.allSettled([add(ana, bia), add(bia, ana)]);
    assert.equal([first, second].filter(({ status }) => status === 'fulfilled').length, 1);
    const sender = first.status === 'fulfilled' ? ana : bia;
    const recipient = sender === ana ? bia : ana;
    assert.deepEqual((await send('connections', { token: sender.token })).sent.map(({ id }) => id), [recipient.profile.id]);
    assert.deepEqual((await send('connections', { token: recipient.token })).received.map(({ id }) => id), [sender.profile.id]);
    await add(sender, recipient, 409);
    await act(sender, recipient, 'accept', 409);
    await act(recipient, sender, 'cancel', 409);
    await act(recipient, sender, 'decline');
    await add(ana, bia);
    await act(ana, bia, 'cancel');
    await add(ana, bia);
    await act(bia, ana, 'accept');
    await add(bia, ana, 409);
    await act(ana, bia, 'cancel', 409);

    const open = (from, to) => send('conversations/direct', { method: 'POST', token: from.token, body: { friendId: to.profile.id } });
    const [{ id: chat }, reciprocal] = await Promise.all([open(ana, bia), open(bia, ana)]);
    assert.equal(chat, reciprocal.id);
    const path = 'conversations/' + chat;
    const initial = await send('conversations', { token: bia.token });
    assert.equal(initial.conversations[0].peer.photo, photo);
    const notification = send('conversations?since=' + encodeURIComponent(initial.version), { token: bia.token });
    const body = { clientId: randomUUID(), text: 'Oi, Bia!' };
    const { message } = await send(path + '/messages', { method: 'POST', token: ana.token, body });
    assert.equal((await notification).conversations[0].unread, 1);
    assert.equal((await send(path + '/messages', { method: 'POST', token: ana.token, body })).message.seq, message.seq);
    await send(path + '/read', { method: 'POST', token: bia.token, body: { seq: message.seq } });
    assert.equal((await send('conversations', { token: bia.token })).conversations[0].unread, 0);
    const outsider = await send('accounts', { method: 'POST', body: { ...guest, name: 'Cris Santos', email: 'cris@example.test', handle: 'crissantos' } });
    const groupBody = { name: 'Amigos da noite', memberIds: [bia.profile.id], photo };
    const { id: groupId } = await send('conversations/groups', { method: 'POST', token: ana.token, body: groupBody });
    const group = 'conversations/' + groupId;
    await send(group, { token: outsider.token, expected: 404 });
    await send(group + '/messages', { method: 'POST', token: outsider.token, body, expected: 404 });
    await send(group, { method: 'PATCH', token: bia.token, body: groupBody, expected: 403 });
    let details = await send(group, { token: bia.token });
    assert.equal(details.creatorId, ana.profile.id);
    assert.equal(details.photo, photo);
    assert.equal(details.members.find(({ id }) => id === ana.profile.id).role, 'owner');
    await send(group, { method: 'PATCH', token: bia.token, body: { photo: null }, expected: 403 });
    await send(group, { method: 'PATCH', token: ana.token, body: { ...groupBody, adminIds: [outsider.profile.id] }, expected: 400 });
    const promoted = { ...groupBody, adminIds: [bia.profile.id] };
    await send(group, { method: 'PATCH', token: ana.token, body: promoted });
    details = await send(group, { token: bia.token });
    assert.equal(details.members.find(({ id }) => id === bia.profile.id).role, 'admin');
    await send(group, { method: 'PATCH', token: bia.token, body: { ...groupBody, adminIds: [] }, expected: 403 });
    await send(group, { method: 'PATCH', token: bia.token, body: { photo: 'imagem inválida' }, expected: 400 });
    const beforePhotoChange = await send('conversations', { token: ana.token });
    const photoNotification = send('conversations?since=' + encodeURIComponent(beforePhotoChange.version), { token: ana.token });
    await send(group, { method: 'PATCH', token: bia.token, body: { photo: null } });
    assert.equal((await photoNotification).conversations.find(({ id }) => id === groupId).photo, null);
    await send(group, { method: 'PATCH', token: bia.token, body: { photo } });
    await send(group, { method: 'PATCH', token: ana.token, body: { ...groupBody, adminIds: [] } });
    await send(group, { method: 'PATCH', token: bia.token, body: { photo: null }, expected: 403 });
    await send(group, { method: 'PATCH', token: ana.token, body: promoted });
    const groupMessage = await send(group + '/messages', { method: 'POST', token: bia.token, body });
    assert.equal((await send(group, { token: ana.token })).messages[0].seq, groupMessage.message.seq);
    const dial = { method: 'POST', token: ana.token, body: { action: 'start' } };
    const { call } = await send(path + '/calls', dial);
    assert.equal(call.state, 'ringing');
    await send(path + '/calls', { ...dial, body: { action: 'accept', callId: call.id }, expected: 409 });
    const beforeMissed = await send('conversations', { token: bia.token });
    const db = new DatabaseSync(database);
    try { db.prepare('UPDATE conversation_calls SET expires_at = 0 WHERE id = ?').run(call.id); }
    finally { db.close(); }
    await send('conversations?since=' + encodeURIComponent(beforeMissed.version), { token: bia.token });
    const missed = await send(path, { token: bia.token });
    assert.equal(missed.call, null);
    assert.equal(missed.messages.at(-1).text, 'Chamada perdida');
    const incoming = await send(path + '/calls', dial);
    await send(path + '/calls', { method: 'POST', token: bia.token, body: { action: 'decline', callId: incoming.call.id } });
    assert.equal((await send(path, { token: ana.token })).messages.at(-1).text, 'Chamada recusada');
    assert.equal((await send('conversations', { token: ana.token })).conversations.find((entry) => entry.id === chat).lastKind, 'call');
    const active = await send(group + '/calls', dial);
    await send(group + '/calls', { method: 'POST', token: outsider.token, body: { action: 'join', callId: active.call.id }, expected: 404 });

    const changeIdentity = (handle, expected = 200) => send('profile/identity', {
      method: 'PATCH', token: ana.token, body: { name: 'Ana Atualizada', handle }, expected,
    });
    assert.equal((await changeIdentity('@bia.souza', 400)).code, 'INVALID_HANDLE');
    assert.equal((await changeIdentity('@BIASOUZA', 409)).code, 'HANDLE_TAKEN');
    assert.equal((await send('profile', { token: ana.token })).name, author.name);
    const updated = await changeIdentity('@Ana_Atualizada');
    assert.deepEqual([updated.id, updated.handle, updated.photo], [ana.profile.id, 'ana_atualizada', photo]);
    await send('people?handle=analima', { token: bia.token, expected: 404 });
    assert.equal((await send('people?handle=ana_atualizada', { token: bia.token })).profile.id, ana.profile.id);
    const updatedThread = await send(path, { token: bia.token });
    assert.equal(updatedThread.members.find(({ id }) => id === ana.profile.id).handle, 'ana_atualizada');
    assert.equal(updatedThread.messages[0].seq, message.seq);
    const change = await send('profile', { method: 'PATCH', token: bia.token, body: { name: 'Bia Souza', photo } });
    assert.equal(change.photo, photo);
    await new Promise((resolve) => service.server.close(resolve));
    service = await start(database);
    const anaNew = await send('session', { method: 'POST', body: { email: 'ANA@EXAMPLE.TEST', password: author.password } });
    assert.equal(anaNew.profile.handle, 'ana_atualizada');
    assert.equal((await send(path, { token: anaNew.token })).messages[0].seq, message.seq);
    assert.equal((await send(group, { token: bia.token })).name, groupBody.name);
    details = await send(group, { token: bia.token });
    assert.equal(details.photo, photo);
    assert.equal(details.members.find(({ id }) => id === bia.profile.id).role, 'admin');
    await send(group + '/members', { method: 'DELETE', token: anaNew.token });
    details = await send(group, { token: bia.token });
    assert.equal(details.ownerId, bia.profile.id);
    assert.equal(details.creatorId, ana.profile.id);
    await send(group, { token: ana.token, expected: 404 });
    assert.deepEqual((await send('connections', { token: anaNew.token })).friends.map(({ id, photo: image }) => [id, image]), [[bia.profile.id, photo]]);
    assert.deepEqual((await send('connections', { token: bia.token })).friends.map(({ name }) => name), ['Ana Atualizada']);
    await send('session', { method: 'DELETE', token: bia.token });
    await send('profile', { token: bia.token, expected: 401 });
  } finally {
    if (service?.server.listening) await new Promise((resolve) => service.server.close(resolve));
    assert.equal(dirname(folder), tmpdir());
    await rm(folder, { recursive: true, force: true });
  }
});
