const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { runInNewContext } = require('node:vm');
const { _electron: electron } = require('playwright-core');
const { createAccountsServer } = require('../src/accounts-server.cjs');

const root = path.resolve(__dirname, '..');
const expected = [
  ['pt-BR', 'Configurações', 'Conversas', 'Idioma do aplicativo', 'br'],
  ['pt-PT', 'Definições', 'Conversas', 'Idioma da aplicação', 'pt'],
  ['en-US', 'Settings', 'Chats', 'App language', 'us'],
  ['es-ES', 'Ajustes', 'Chats', 'Idioma de la aplicación', 'es'],
  ['fr-FR', 'Paramètres', 'Conversations', 'Langue de l’application', 'fr'],
  ['de-DE', 'Einstellungen', 'Chats', 'App-Sprache', 'de'],
];
const ana = { name: 'Ana Lima', handle: 'analima', email: 'ana@example.test', password: 'senha-de-teste-ana' };
const bia = { name: 'Bia Souza', handle: 'biasouza', email: 'bia@example.test', password: 'senha-de-teste-bia' };

async function validateCatalog() {
  const source = await fs.readFile(path.join(root, 'app', 'locale-catalog.js'), 'utf8');
  const rows = runInNewContext(source + '\ntranslationRows').trim().split('\n');
  const sources = new Set();
  for (const row of rows) {
    const [key, ...translations] = row.split('|');
    assert(!sources.has(key), 'Chave duplicada: ' + key);
    sources.add(key);
    assert.equal(translations.length, expected.length - 1, key);
    const names = (text) => [...text.matchAll(/\{([a-zA-Z]\w*)\}/g)].map((match) => match[1]).sort();
    for (const value of translations) {
      assert(value.trim(), 'Tradução vazia: ' + key);
      if (value !== '=') assert.deepEqual(names(value), names(key), key);
    }
  }
}

async function run() {
  await validateCatalog();
  const temp = await fs.realpath(os.tmpdir());
  const scratch = await fs.mkdtemp(path.join(temp, 'callmont-locale-'));
  const server = createAccountsServer({ database: path.join(scratch, 'accounts.sqlite') });
  let app;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    async function request(endpoint, data, token, method = 'POST') {
      const response = await fetch(origin + '/v1/' + endpoint, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify(data),
      });
      assert(response.ok, endpoint + ': ' + response.status);
      return response.json();
    }
    const a = await request('accounts', ana);
    const b = await request('accounts', bia);
    await request('requests', { id: b.profile.id }, a.token);
    await request('requests/' + a.profile.id, { action: 'accept' }, b.token, 'PATCH');
    const { id } = await request('conversations/direct', { friendId: b.profile.id }, a.token);
    await request('conversations/' + id + '/messages', { text: 'Chamada encerrada', clientId: randomUUID() }, b.token);

    async function launch() {
      app = await electron.launch({
        executablePath: require('electron'),
        args: [root, '--user-data-dir=' + path.join(scratch, 'profile'), '--disk-cache-size=1048576'],
        env: { ...process.env, TELEMONT_TEST_MULTI: '1', CALLMONT_ACCOUNTS_URL: origin },
      });
      const page = await app.firstWindow();
      page.setDefaultTimeout(10000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      return page;
    }

    let page = await launch();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.locator('#auth-enter').click();
    await page.locator('#auth-email').fill(ana.email);
    await page.locator('#auth-password').fill(ana.password);
    await page.locator('#auth-submit').click();
    const native = await app.browserWindow(page);
    await native.evaluate((win) => {
      win.unmaximize();
      win.setSize(760, 570);
    });
    await page.waitForFunction(() => innerWidth < 930);
    await page.locator('#nav-chats').click();
    await page.locator('#chat-list button').filter({ hasText: bia.name }).click();
    await page.locator('#chat-messages').getByText('Chamada encerrada', { exact: true }).waitFor();
    await page.locator('#chat-input').fill('Rascunho em português');
    await page.locator('#nav-settings').click();
    await page.locator('#settings-nav-profile').click();
    await page.locator('#settings-name').fill('Rascunho no perfil');
    await page.locator('#settings-nav-language').click();

    for (const [code, settings, chats, label, flag] of expected) {
      const option = page.locator('#language-options button[data-language="' + code + '"]');
      await option.click();
      const view = await option.evaluate(async (button) => {
        const image = button.querySelector('img');
        await image.decode();
        return {
          language: document.documentElement.lang, selected: button.getAttribute('aria-pressed'),
          selectedCount: document.querySelectorAll('#language-options [aria-pressed="true"]').length,
          title: document.getElementById('page-title').textContent,
          chats: document.querySelector('#nav-chats span').textContent,
          label: document.getElementById('language-settings-title').textContent,
          flag: image.getAttribute('src'), radius: getComputedStyle(image).borderRadius,
          fits: document.documentElement.scrollWidth <= innerWidth &&
            button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight,
        };
      });
      assert.deepEqual(view, { language: code, selected: 'true', selectedCount: 1,
        title: settings, chats, label, flag: 'flags/' + flag + '.png', radius: '50%', fits: true });
    }
    await page.locator('#settings-nav-profile').click();
    assert.equal(await page.locator('#settings-name').inputValue(), 'Rascunho no perfil');
    await page.locator('#settings-handle').fill('');
    await page.locator('#save-profile').click();
    assert.equal(await page.locator('#settings-handle').evaluate((field) => field.validationMessage), 'Fülle dieses Feld aus.');
    await page.locator('#settings-handle').fill('@biasouza');
    await page.locator('#save-profile').click();
    await page.getByText('Dieser Benutzername ist bereits vergeben.', { exact: true }).waitFor();
    await page.locator('#cancel-profile').click();
    await page.locator('#close-settings').click();
    await page.locator('#chat-messages').getByText('Chamada encerrada', { exact: true }).waitFor();
    assert.equal(await page.locator('#chat-input').inputValue(), 'Rascunho em português');
    const now = Date.now();
    assert.equal(await page.evaluate((value) => locale.date(value), now),
      new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' }).format(now));
    assert.deepEqual(errors, []);
    if (process.env.CALLMONT_LOCALE_SCREENSHOT) {
      await page.locator('#nav-settings').click();
      await page.locator('#settings-nav-language').click();
      await page.screenshot({ path: process.env.CALLMONT_LOCALE_SCREENSHOT });
    }

    await app.close();
    app = undefined;
    page = await launch();
    await page.locator('#auth-continue').waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'de-DE');
    assert.match(await page.locator('#auth-continue').innerText(), /Weiter als/);
    await page.locator('#auth-continue').click();
    await page.locator('#nav-settings').click();
    await page.locator('#settings-nav-language').click();
    assert.equal(await page.locator('#language-options button[data-language="de-DE"]').getAttribute('aria-pressed'), 'true');
    await page.locator('#language-options button[data-language="pt-BR"]').click();
    assert.equal(await page.locator('#page-title').textContent(), 'Configurações');
    console.log('Seis idiomas validados no Electron, incluindo bandeiras, janela mínima, erros, rascunhos e reabertura.');
  } finally {
    await app?.close();
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    }
    assert.equal(path.dirname(await fs.realpath(scratch)), temp);
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
