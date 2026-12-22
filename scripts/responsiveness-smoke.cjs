const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { createAccountsServer } = require('../src/accounts-server.cjs');

const root = path.resolve(__dirname, '..');
const measuring = process.env.CALLMONT_QA_MEASURE_ONLY === '1';
const ana = { name: 'Ana Silva', handle: 'anaperf', email: 'ana@example.test', password: 'senha-de-teste-ana' };
const bia = { name: 'Bia Silva', handle: 'biaperf', email: 'bia@example.test', password: 'senha-de-teste-bia' };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'callmont-responsiveness-'));
  const server = createAccountsServer({ database: path.join(scratch, 'accounts.sqlite') });
  const [handle] = server.listeners('request');
  let connections = 0;
  let chats = 0;
  let slowConnections = false;
  let holdConnections;
  let expireConnections = false;
  let dropThread = false;
  let holdThread;
  let threadDelay = 0;
  let threadRequests = 0;
  let holdReadReceipt;
  let holdProfile;
  server.off('request', handle);
  server.on('request', async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname === '/v1/connections') {
      connections += 1;
      if (expireConnections) {
        response.writeHead(401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: 'Sessão expirada no teste.' }));
        return;
      }
      if (holdConnections) {
        const held = holdConnections;
        holdConnections = undefined;
        held.started();
        await held.wait;
      }
      if (slowConnections) await delay(600);
    }
    if (pathname === '/v1/conversations') chats += 1;
    if (holdReadReceipt && request.method === 'POST' && /^\/v1\/conversations\/[0-9a-f-]+\/read$/.test(pathname)) {
      const receipt = holdReadReceipt;
      holdReadReceipt = undefined;
      receipt.started();
      await receipt.wait;
    }
    if (holdProfile && request.method === 'PATCH' && pathname === '/v1/profile') {
      const held = holdProfile;
      holdProfile = undefined;
      held.started();
      await held.wait;
    }
    const isThreadRead = request.method === 'GET' && /^\/v1\/conversations\/[0-9a-f-]+$/.test(pathname);
    if (isThreadRead) {
      if (pathname === holdThread?.pathname) {
        response.once('finish', holdThread.delivered);
        holdThread.started();
        await holdThread.wait;
      }
      if (!request.url.includes('after=')) {
        threadRequests += 1;
        if (dropThread) {
          await delay(300);
          response.destroy();
          return;
        }
      }
      if (threadDelay) await delay(threadDelay);
    }
    if (!response.destroyed) await handle(request, response);
  });

  let app;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    async function request(endpoint, body, token, method = 'POST') {
      const response = await fetch(url + '/v1/' + endpoint, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify(body),
      });
      assert(response.ok, endpoint + ': ' + response.status);
      return response.json();
    }
    const a = await request('accounts', ana);
    const b = await request('accounts', bia);
    await request('requests', { id: b.profile.id }, a.token);
    await request('requests/' + a.profile.id, { action: 'accept' }, b.token, 'PATCH');
    const { id } = await request('conversations/direct', { friendId: b.profile.id }, a.token);
    const { id: groupId } = await request('conversations/groups', { name: 'Grupo de teste', memberIds: [b.profile.id] }, a.token);
    async function send(id, text, token) {
      return request('conversations/' + id + '/messages', { text, clientId: randomUUID() }, token);
    }
    const { message: firstMessage } = await send(id, 'Olá do teste', b.token);

    const start = performance.now();
    app = await electron.launch({
      executablePath: require('electron'),
      args: [root, '--user-data-dir=' + path.join(scratch, 'profile')],
      env: { ...process.env, TELEMONT_TEST_MULTI: '1', CALLMONT_ACCOUNTS_URL: url },
      timeout: 20000,
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#auth-enter').waitFor();
    const startup = await page.evaluate(() => ({
      sdk: Boolean(window.LivekitClient),
      domMs: performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd,
    }));
    console.log('METRICA abertura', JSON.stringify({ ...startup, readyMs: Math.round(performance.now() - start) }));
    async function login(user) {
      await page.locator('#auth-enter').evaluate((button) => button.click());
      await page.locator('#auth-email').fill(user.email);
      await page.locator('#auth-password').fill(user.password);
      await page.locator('#auth-form').evaluate((form) => form.requestSubmit());
      await page.locator('#nav-chats').waitFor();
    }
    await login(ana);
    const chat = page.locator('#chat-list button[data-chat="' + id + '"]');
    const group = page.locator('#chat-list button[data-chat="' + groupId + '"]');
    await chat.waitFor();
    await page.locator('#nav-friends').evaluate((button) => button.click());
    await page.locator('#friend-list button').first().waitFor();
    const previousConnections = connections;
    slowConnections = true;
    const { searchMs, connectionsMs } = await page.evaluate(async (handle) => {
      const started = performance.now();
      const connection = account('connections').then(() => Math.round(performance.now() - started));
      const search = account('search', { handle }).then(() => Math.round(performance.now() - started));
      const [connectionsMs, searchMs] = await Promise.all([connection, search]);
      return { searchMs, connectionsMs };
    }, bia.handle);
    console.log('METRICA leituras', JSON.stringify({ searchMs, connectionsMs }));
    assert(connections > previousConnections);

    const beforeSwitch = connections;
    await page.evaluate(() => {
      for (const id of ['nav-requests', 'nav-friends', 'nav-requests', 'nav-friends', 'nav-requests', 'nav-chats']) {
        document.getElementById(id).click();
      }
    });
    await delay(measuring ? 3200 : 800);
    const switchRequests = connections - beforeSwitch;
    console.log('METRICA 6 trocas de aba', JSON.stringify({ requests: switchRequests }));
    assert(chats > 0);
    if (measuring) {
      slowConnections = false;
      const tabTimes = [];
      const tabRequests = connections;
      for (const tab of ['friends', 'requests', 'friends', 'requests', 'friends', 'chats']) {
        const started = performance.now();
        await page.locator('#nav-' + tab).evaluate((button) => button.click());
        await page.locator('#' + tab + '-view').waitFor();
        tabTimes.push(Math.round(performance.now() - started));
        await page.waitForFunction(() => !connectionsRefresh);
      }
      console.log('METRICA abas com dados já carregados', JSON.stringify({
        medianMs: tabTimes.sort((a, b) => a - b)[Math.floor(tabTimes.length / 2)], requests: connections - tabRequests,
      }));
      threadDelay = 500;
      await send(groupId, 'Histórico do grupo', b.token);
      async function openTime(button, text) {
        const started = performance.now();
        await button.evaluate((element) => element.click());
        await page.locator('#chat-messages').getByText(text, { exact: true }).waitFor();
        return Math.round(performance.now() - started);
      }
      const firstMs = await openTime(chat, 'Olá do teste');
      await openTime(group, 'Histórico do grupo');
      const revisits = [];
      for (let index = 0; index < 3; index++) {
        revisits.push(await openTime(chat, 'Olá do teste'));
        revisits.push(await openTime(group, 'Histórico do grupo'));
      }
      revisits.sort((a, b) => a - b);
      console.log('METRICA histórico com 500 ms de rede', JSON.stringify({
        firstMs, revisitMedianMs: revisits[Math.floor(revisits.length / 2)],
      }));
      return;
    }

    assert.equal(startup.sdk, false, 'A abertura não deve carregar o SDK de voz.');
    assert(searchMs < connectionsMs, 'A busca deve concluir antes da resposta lenta de amigos.');
    assert(switchRequests <= 1, 'A troca rápida de abas deve compartilhar a atualização de amigos.');
    const friend = page.locator('#friend-list button').first();
    await page.locator('#nav-friends').evaluate((button) => button.click());
    await friend.click();
    await page.locator('#nav-requests').evaluate((button) => button.click());
    await page.locator('#nav-friends').evaluate((button) => button.click());
    assert.equal(await friend.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#friend-name').textContent(), bia.name);
    await page.locator('#nav-chats').evaluate((button) => button.click());
    slowConnections = false;
    dropThread = true;
    const beforeThread = threadRequests;
    await chat.evaluate((button) => { button.click(); button.click(); });
    await page.locator('#chat-idle-status').filter({ hasText: 'Carregando conversa' }).waitFor();
    await page.locator('#chat-retry-load').waitFor();
    assert.equal(threadRequests - beforeThread, 1, 'Dois cliques durante o carregamento devem compartilhar a mesma leitura.');
    dropThread = false;
    await page.locator('#chat-retry-load').evaluate((button) => button.click());
    await page.locator('#chat-messages').getByText('Olá do teste', { exact: true }).waitFor();
    await page.locator('#nav-requests').evaluate((button) => button.click());
    await page.locator('#nav-chats').evaluate((button) => button.click());
    await page.locator('#chat-messages').getByText('Olá do teste', { exact: true }).waitFor();

    await request('conversations/' + id + '/read', { seq: firstMessage.seq }, a.token);
    await chat.locator('.badge').waitFor({ state: 'detached' });
    await chat.evaluate((button) => { window.qaChatButton = button; });
    await send(groupId, 'Mensagem no grupo', b.token);
    await group.getByText('Mensagem no grupo').waitFor();
    assert(await chat.evaluate((button) => button === window.qaChatButton), 'Atualizar o grupo deve preservar o botão da outra conversa.');

    const started = Promise.withResolvers();
    const response = Promise.withResolvers();
    const delivered = Promise.withResolvers();
    holdThread = { pathname: '/v1/conversations/' + groupId, started: started.resolve, wait: response.promise, delivered: delivered.resolve };
    await group.evaluate((button) => button.click());
    try {
      await Promise.race([started.promise, wait(5000, undefined, { ref: false }).then(() => { throw new Error('A leitura do grupo não começou.'); })]);
      await chat.evaluate((button) => button.click());
      await page.locator('#chat-messages').getByText('Olá do teste', { exact: true }).waitFor();
    } finally {
      holdThread = undefined;
      response.resolve();
    }
    await Promise.race([delivered.promise, wait(5000, undefined, { ref: false }).then(() => { throw new Error('A leitura atrasada do grupo não terminou.'); })]);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    assert.equal(await page.locator('#chat-name').textContent(), bia.name);

    for (let number = 1; number <= 22; number++) await send(id, 'Linha para rolagem ' + number, b.token);
    await page.locator('#chat-messages').getByText('Linha para rolagem 22', { exact: true }).waitFor();
    await page.locator('#chat-messages').evaluate((list) => { window.qaFirstMessage = list.firstElementChild; });
    const draft = 'Rascunho preservado ao navegar';
    await page.locator('#chat-input').fill(draft);
    const scroll = page.locator('#chat-scroll');
    const position = await scroll.evaluate((element) => {
      element.scrollTop = 140;
      return element.scrollTop;
    });
    assert(position > 0);
    await page.locator('#nav-requests').evaluate((button) => button.click());
    await page.locator('#nav-chats').evaluate((button) => button.click());
    assert.equal(await scroll.evaluate((element) => element.scrollTop), position);
    await group.evaluate((button) => button.click());
    await page.locator('#chat-messages').getByText('Mensagem no grupo', { exact: true }).waitFor();
    await send(id, 'Histórico atualizado enquanto a outra conversa estava aberta', b.token);
    await chat.getByText('Histórico atualizado enquanto a outra conversa estava aberta').waitFor();
    const cachedRead = Promise.withResolvers();
    const resumeRead = Promise.withResolvers();
    const cachedDelivered = Promise.withResolvers();
    holdThread = { pathname: '/v1/conversations/' + id, started: cachedRead.resolve, wait: resumeRead.promise, delivered: cachedDelivered.resolve };
    try {
      await chat.evaluate((button) => button.click());
      await page.locator('#chat-messages').getByText('Linha para rolagem 22', { exact: true }).waitFor();
      assert.equal(await page.locator('#chat-input').inputValue(), draft);
      assert(await page.locator('#chat-messages').evaluate((list) => list.firstElementChild === window.qaFirstMessage),
        'O histórico já montado deve ser reinserido sem recriar as linhas.');
      assert.equal(await scroll.evaluate((element) => element.scrollTop), position);
      await Promise.race([cachedRead.promise, wait(5000, undefined, { ref: false }).then(() => { throw new Error('O cache não foi revalidado.'); })]);
      await send(id, 'Mensagem recebida durante a revalidação', b.token);
    } finally {
      holdThread = undefined;
      resumeRead.resolve();
    }
    await cachedDelivered.promise;
    await page.locator('#chat-messages').getByText('Mensagem recebida durante a revalidação', { exact: true }).waitFor();
    assert.equal(await scroll.evaluate((element) => element.scrollTop), position);

    const receiptStarted = Promise.withResolvers();
    const resumeReceipt = Promise.withResolvers();
    holdReadReceipt = { started: receiptStarted.resolve, wait: resumeReceipt.promise };
    const receipt = page.evaluate(({ id, seq }) => account('readConversation', { id, seq }), { id, seq: firstMessage.seq });
    void receipt.catch(() => {});
    try {
      await Promise.race([receiptStarted.promise, wait(5000, undefined, { ref: false }).then(() => { throw new Error('A confirmação de leitura não começou.'); })]);
      const lookupStarted = performance.now();
      const lookup = page.evaluate((handle) => account('search', { handle }), bia.handle);
      const result = await Promise.race([lookup, wait(1500, undefined, { ref: false })]);
      assert.equal(result?.profile.handle, bia.handle, 'Confirmar leitura em rede lenta não deve bloquear uma busca.');
      console.log('METRICA busca com confirmação de leitura retida', JSON.stringify({ searchMs: Math.round(performance.now() - lookupStarted) }));
    } finally {
      holdReadReceipt = undefined;
      resumeReceipt.resolve();
      await receipt;
    }
    const profileStarted = Promise.withResolvers();
    const resumeProfile = Promise.withResolvers();
    holdProfile = { started: profileStarted.resolve, wait: resumeProfile.promise };
    const saveProfile = page.evaluate((name) => account('profile', { name }), ana.name);
    void saveProfile.catch(() => {});
    try {
      await Promise.race([profileStarted.promise, wait(5000, undefined, { ref: false }).then(() => {
        throw new Error('A gravação de perfil não começou.');
      })]);
      const history = page.evaluate((id) => account('conversation', { id }), id);
      const result = await Promise.race([history, wait(1500, undefined, { ref: false })]);
      assert.equal(result?.id, id, 'Abrir um histórico não deve aguardar uma gravação de perfil independente.');
    } finally {
      holdProfile = undefined;
      resumeProfile.resolve();
      await saveProfile;
    }

    const oldRequest = Promise.withResolvers();
    const oldResponse = Promise.withResolvers();
    holdConnections = { started: oldRequest.resolve, wait: oldResponse.promise };
    const oldRead = page.evaluate(async () => {
      try { await account('connections'); return 'success'; }
      catch (error) { return error.code; }
    });
    // Attach a rejection handler while the renderer is performing the account change.
    void oldRead.catch(() => {});
    try {
      await Promise.race([oldRequest.promise, wait(5000, undefined, { ref: false }).then(() => { throw new Error('A consulta da conta anterior não começou.'); })]);
      await page.locator('#open-profile').evaluate((button) => button.click());
      await page.locator('#logout').evaluate((button) => button.click());
      await page.locator('#auth-enter').waitFor();
      await login(bia);
    } finally {
      holdConnections = undefined;
      oldResponse.resolve();
    }
    assert.equal(await oldRead, 'SESSION_CHANGED');
    const current = await page.evaluate(() => account('bootstrap'));
    assert.equal(current.profile?.handle, bia.handle, 'A resposta 401 atrasada não deve invalidar a nova sessão.');
    const unknown = await page.evaluate(async () => {
      try { await account('search', { handle: 'containexistente' }); }
      catch (error) { return error.status; }
    });
    assert.equal(unknown, 404, 'O status HTTP deve chegar ao renderer.');
    expireConnections = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('#auth-enter').waitFor();
    assert.match(await page.locator('#auth-welcome-error').textContent(), /sessão expirou/i);
    assert.deepEqual(errors, []);
    console.log('OK carregamento, navegação rápida, rede lenta, nova tentativa e troca de conta');
  } finally {
    try { await app?.close(); }
    finally {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
      await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
