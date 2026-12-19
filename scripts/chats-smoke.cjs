const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomInt } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('playwright-core');
const { createAccountsServer } = require('../src/accounts-server.cjs');
const { createConversationMedia } = require('../src/conversation-media.cjs');

const root = path.resolve(__dirname, '..');
const demo = [
  ['Ana Lima', 'analima'], ['Bia Souza', 'biasouza'], ['Cris Santos', 'crissantos'], ['Dani Melo', 'danimelo'],
].map(([name, handle]) => ({ name, handle, email: handle + '@example.test', password: 'senha-de-teste-local' }));

async function run() {
  const temp = await fs.realpath(tmpdir());
  const scratch = await fs.mkdtemp(path.join(temp, 'callmont-chat-'));
  const preview = process.env.CALLMONT_QA_SCREENSHOTS;
  const port = randomInt(32000, 50000);
  const local = '127.0.0.1:' + port;
  const mediaKey = 'callmont-local-test';
  const mediaSecret = 'segredo-local-apenas-para-testes-123456';
  const config = path.join(scratch, 'livekit.yaml');
  await fs.writeFile(config, [
    'port: ' + port, 'bind_addresses: ["127.0.0.1"]', 'rtc:', '  tcp_port: ' + (port + 1),
    '  udp_port: ' + (port + 2), '  use_external_ip: false', '  node_ip: "127.0.0.1"',
    '  enable_loopback_candidate: true', 'keys:', '  ' + mediaKey + ': ' + mediaSecret, 'logging:', '  level: error',
  ].join('\n'));
  const voice = spawn(path.join(root, 'vendor', 'livekit-server.exe'), ['--config', config], { windowsHide: true, stdio: 'ignore' });
  const voiceExit = once(voice, 'close');
  void voiceExit.catch(() => {});
  const media = createConversationMedia({ LIVEKIT_URL: 'ws://' + local, LIVEKIT_API_KEY: mediaKey, LIVEKIT_API_SECRET: mediaSecret });
  const server = createAccountsServer({ database: path.join(scratch, 'accounts.sqlite'), media });
  const windows = new Set();
  let failSend = false;
  const [handle] = server.listeners('request');
  server.removeListener('request', handle);
  server.on('request', (request, response) => {
    if (failSend && request.method === 'POST' && request.url.endsWith('/messages')) {
      failSend = false;
      response.writeHead(503, { 'Content-Type': 'application/json' });
      return response.end(JSON.stringify({ error: 'Indisponibilidade simulada.' }));
    }
    return handle(request, response);
  });

  async function screenshot(page, name) {
    if (!preview) return;
    await fs.mkdir(preview, { recursive: true });
    await page.screenshot({ path: path.join(preview, name + '.png') });
  }

  async function api(route, { method = 'GET', token, data, expected = 200 } = {}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/v1/' + route, {
      method, headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      }, body: data ? JSON.stringify(data) : undefined,
    });
    const body = await response.json();
    assert.equal(response.status, expected, route + ' ' + JSON.stringify(body));
    return body;
  }

  async function launch(profile, login = true) {
    const app = await electron.launch({ executablePath: require('electron'),
      args: [root, '--user-data-dir=' + path.join(scratch, profile.handle), '--use-fake-device-for-media-stream'],
      env: { ...process.env, TELEMONT_TEST_MULTI: '1', CALLMONT_ACCOUNTS_URL: 'http://127.0.0.1:' + server.address().port },
      timeout: 20000,
    });
    windows.add(app);
    const page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    if (login) {
      await page.locator('#auth-email').fill(profile.email);
      await page.locator('#auth-password').fill(profile.password);
      await page.locator('#auth-submit').click();
    }
    try { await page.locator('#nav-chats').waitFor(); }
    catch (error) {
      console.error(profile.handle, await page.evaluate(() => ({
        startup: document.querySelector('#startup')?.hidden,
        auth: document.querySelector('#auth')?.hidden,
        error: document.querySelector('#auth-error')?.textContent,
        workspace: document.querySelector('#workspace')?.hidden,
      })));
      throw error;
    }
    return { app, page };
  }

  async function openFriend(page, name) {
    await page.locator('#nav-friends').click();
    await page.locator('#friend-list').getByRole('button', { name: new RegExp(name) }).click();
    await page.locator('#friend-chat').click();
    await page.locator('#chat-thread').waitFor();
    assert.equal(await page.locator('#chat-name').innerText(), name);
  }

  async function openChat(page, name) {
    await page.locator('#nav-chats').click();
    await page.locator('#chat-list').getByRole('button', { name: new RegExp(name) }).click();
    await page.locator('#chat-thread').waitFor();
    assert.equal(await page.locator('#chat-name').innerText(), name);
  }

  async function send(page, text) {
    await page.locator('#chat-input').fill(text);
    await page.locator('#chat-input').press('Enter');
  }

  async function participants(num, ...pages) {
    await Promise.all(pages.map((page) => page.waitForFunction((n) =>
      document.getElementById('participant-count')?.textContent === String(n), num, { timeout: 24000 })));
  }

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50 && voice.exitCode === null; attempt += 1) {
      const response = await fetch('http://' + local + '/', { signal: AbortSignal.timeout(500) }).catch(() => null);
      if (response?.ok) { ready = true; break; }
      await delay(100);
    }
    assert(ready, 'O LiveKit local precisa estar em execução.');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const [ana, bia, cris, outsider] = await Promise.all(demo.map((data) => api('accounts', { method: 'POST', data })));
    for (const friend of [bia, cris]) {
      await api('requests', { method: 'POST', token: ana.token, data: { id: friend.profile.id } });
      await api('requests/' + ana.profile.id, { method: 'PATCH', token: friend.token, data: { action: 'accept' } });
    }
    const a = await launch(demo[0]);
    const b = await launch(demo[1]);
    let c = await launch(demo[2]);
    await openFriend(a.page, 'Bia Souza');
    await send(a.page, 'Oi, Bia! Vamos conversar à noite?');
    await b.page.locator('#chats-badge').getByText('1', { exact: true }).waitFor();
    await openChat(b.page, 'Ana Lima');
    await b.page.locator('#chat-messages').getByText('Oi, Bia! Vamos conversar à noite?').waitFor();
    failSend = true;
    await send(b.page, 'Sim, vou estar por aqui.');
    await b.page.getByRole('button', { name: 'Tentar novamente' }).click();
    await a.page.locator('#chat-messages').getByText('Sim, vou estar por aqui.').waitFor();
    assert.equal(await a.page.locator('#chat-messages').getByText('Sim, vou estar por aqui.').count(), 1);
    await screenshot(a.page, 'chat-individual');
    await a.page.locator('#chat-call').click();
    await b.page.locator('#chat-ring-name').getByText('Ana Lima', { exact: true }).waitFor();
    await a.page.locator('#chat-call-cancel').click();
    await b.page.locator('#chat-messages').getByText('Chamada cancelada').waitFor();
    await a.page.locator('#chat-call').click();
    await b.page.locator('#chat-ring').waitFor();
    await screenshot(b.page, 'chamada-recebida');
    await b.page.locator('#chat-ring-accept').click();
    await participants(2, a.page, b.page);
    await screenshot(a.page, 'chamada-individual');
    await a.page.locator('#leave-room').click();
    await a.page.locator('#chat-messages').getByText('Chamada encerrada').waitFor();
    await b.page.locator('#chat-thread').waitFor({ timeout: 18000 });

    await a.page.locator('#new-group').click();
    await a.page.locator('#group-name').fill('Amigos da noite');
    await a.page.getByRole('checkbox', { name: /Bia Souza/ }).check();
    await a.page.getByRole('checkbox', { name: /Cris Santos/ }).check();
    await a.page.locator('#group-save').click();
    await a.page.locator('#chat-name').getByText('Amigos da noite').waitFor();
    await send(a.page, 'Agora temos um lugar para conversar sempre.');
    await openChat(b.page, 'Amigos da noite');
    await openChat(c.page, 'Amigos da noite');
    await c.page.locator('#chat-messages').getByText('Agora temos um lugar para conversar sempre.').waitFor();
    const listing = await api('conversations', { token: ana.token });
    const group = listing.conversations.find((entry) => entry.kind === 'group');
    await api('conversations/' + group.id, { token: outsider.token, expected: 404 });
    await api('conversations/' + group.id + '/calls', { token: outsider.token, method: 'POST', data: { action: 'start' }, expected: 404 });
    await screenshot(a.page, 'chat-grupo');
    await a.page.locator('#chat-call').click();
    await a.page.locator('#in-call').waitFor();
    await b.page.getByRole('button', { name: 'Entrar na chamada' }).click();
    await participants(2, a.page, b.page);
    await c.page.locator('#chat-call-state').getByText(/Ana Lima/).waitFor();
    await c.page.getByRole('button', { name: 'Entrar na chamada' }).click();
    await participants(3, a.page, b.page, c.page);
    await screenshot(a.page, 'chamada-grupo');
    const activeCall = (await api('conversations/' + group.id, { token: ana.token })).call.id;
    await c.page.locator('#leave-room').click();
    await c.page.locator('#chat-thread').waitFor();
    await participants(2, a.page, b.page);
    await b.page.locator('#leave-room').click();
    await participants(1, a.page);
    await a.page.locator('#leave-room').click();
    await a.page.locator('#chat-messages').getByText('Chamada encerrada').waitFor();

    await c.app.close();
    windows.delete(c.app);
    c = await launch(demo[2], false);
    await openChat(c.page, 'Amigos da noite');
    await c.page.locator('#chat-messages').getByText('Agora temos um lugar para conversar sempre.').waitFor();
    const native = await c.app.browserWindow(c.page);
    const compact = await native.evaluate((window) => { window.setSize(760, 570); return window.getContentSize(); });
    await c.page.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, compact);
    assert(await c.page.locator('#chat-send').evaluate((button) => button.getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth));
    await screenshot(c.page, 'chat-grupo-760');
    await c.page.locator('#chat-call').click();
    await c.page.locator('#in-call').waitFor();
    const nextCall = (await api('conversations/' + group.id, { token: ana.token })).call.id;
    assert.notEqual(nextCall, activeCall);
    await c.page.locator('#leave-room').click();
    await c.page.locator('#chat-thread').waitFor();
    console.log('Três sessões Electron validadas: chat em tempo real, reenvio, chamada individual, grupo persistente, nova chamada e acesso bloqueado a terceiros.');
  } finally {
    await Promise.allSettled([...windows].map((app) => app.close()));
    if (server.listening) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    if (voice.exitCode === null) voice.kill();
    await voiceExit.catch(() => {});
    assert.equal(path.dirname(scratch), temp);
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5 });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
