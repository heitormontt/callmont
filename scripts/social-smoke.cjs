const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { createAccountsServer } = require('../src/accounts-server.cjs');

const root = path.resolve(__dirname, '..');
const accounts = [
  { name: 'Ana Lima', handle: 'analima', email: 'ana@example.test', password: 'uma-senha-longa' },
  { name: 'Bia Souza', handle: 'biasouza', email: 'bia@example.test', password: 'outra-senha-longa' },
];

async function status(page, selector, text) {
  await page.locator(selector).waitFor({ state: 'visible' });
  assert.equal((await page.locator(selector).innerText()).trim(), text);
}

async function openAccount(context, user, photo) {
  const page = context.page;
  await page.locator('#auth-enter:visible, #show-register:visible').first().waitFor();
  if (await page.locator('#auth-enter').isVisible()) await page.locator('#auth-enter').click();
  await page.locator('#show-register').click();
  await page.locator('#auth-name').fill(user.name);
  await page.locator('#auth-handle').fill('@' + user.handle);
  await page.locator('#auth-email').fill(user.email);
  await page.locator('#auth-password').fill(user.password);
  if (photo) {
    await page.locator('#register-file').setInputFiles(photo);
    await page.locator('#register-avatar img').waitFor();
  }
  await page.locator('#auth-submit').click();
  try { await status(page, '#page-title', 'Conversas'); }
  catch (error) {
    const reason = await page.evaluate(() => {
      const authError = document.getElementById('auth-error');
      if (!authError.hidden) return authError.textContent;
      return [...document.querySelectorAll('#auth-form :invalid')].map((field) => field.id).join(', ');
    });
    throw new Error('A conta de teste não abriu a tela de conversas. ' + reason, { cause: error });
  }
  await status(page, '#account-handle', '@' + user.handle);
  await page.locator('#nav-friends').click();
}

async function verifyLogin({ app, page }, screenshot) {
  const window = await app.browserWindow(page);
  const canvas = page.locator('#login-signal');
  const frame = () => canvas.evaluate((element) => element.toDataURL());
  const nextPaint = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  const wordmark = page.locator('#auth-welcome').getByRole('heading', { name: 'Callmont' }).locator('img');
  await wordmark.waitFor();
  await wordmark.evaluate((image) => image.decode());
  await canvas.waitFor();
  assert.equal(await page.locator('#toggle-login-motion').count(), 0);
  const firstFrame = await frame();
  await page.waitForFunction((initial) => document.getElementById('login-signal').toDataURL() !== initial, firstFrame);
  const mark = page.locator('#auth-mark');
  await mark.evaluate((element) => Promise.all(
    element.getAnimations({ subtree: true }).map((animation) => animation.finished),
  ));
  assert.equal(await mark.locator('.auth-mark-art').getAttribute('href'), 'brand-mark.png');
  assert.equal(await mark.locator('.auth-mark-handset').evaluate((element) => getComputedStyle(element).visibility), 'hidden');
  await screenshot(page, 'boas-vindas');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nextPaint();
  const accessibleFrame = await frame();
  assert.equal(await mark.locator('.auth-mark-art').evaluate((element) => getComputedStyle(element).opacity), '1');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 180)));
  assert.equal(await frame(), accessibleFrame, 'O modo de movimento reduzido deve ser estático.');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction((initial) => document.getElementById('login-signal').toDataURL() !== initial, accessibleFrame);
  assert.equal(await mark.evaluate((element) => element.getAnimations({ subtree: true }).length), 0,
    'A logo não deve tocar novamente ao reativar o movimento de fundo.');

  const enter = page.locator('#auth-enter');
  const email = page.locator('#auth-email');
  const password = page.locator('#auth-password');
  await email.waitFor({ state: 'hidden' });
  await enter.focus();
  await page.keyboard.press('Enter');
  await status(page, '#auth-title', 'Entrar');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'auth-email');
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition-type(auth-entry)'));
  await screenshot(page, 'login');

  await password.fill('senha-incorreta');
  await email.focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'auth-back');
  await page.keyboard.press('Enter');
  await email.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'auth-enter');
  await page.keyboard.press('Enter');
  await email.waitFor();
  assert.equal(await password.inputValue(), '');
  await page.keyboard.press('Tab');
  assert(await password.evaluate((input) => input === document.activeElement));
  await password.fill('senha-incorreta');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'toggle-auth-password');
  await page.keyboard.press('Space');
  assert.equal(await password.getAttribute('type'), 'text');
  await page.keyboard.press('Space');
  assert.equal(await password.getAttribute('type'), 'password');
  await email.fill('inexistente@example.test');
  await password.press('Enter');
  await status(page, '#auth-error', 'E-mail ou senha incorretos.');
  assert.equal(await page.locator('#service-options, #service-url').count(), 0);

  await page.locator('#show-register').click();
  await status(page, '#auth-title', 'Criar conta');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'auth-title');
  await email.fill('');
  await password.fill('');
  await screenshot(page, 'cadastro');
  await page.locator('#show-login').click();

  const size = await window.evaluate((nativeWindow) => {
    nativeWindow.unmaximize();
    nativeWindow.setSize(760, 570);
    return { outer: nativeWindow.getSize(), inner: nativeWindow.getContentSize() };
  });
  assert(Math.abs(size.outer[0] - 760) <= 4 && Math.abs(size.outer[1] - 570) <= 4, JSON.stringify(size));
  await page.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, size.inner);
  const layout = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
    createAccountBottom: document.getElementById('show-register').getBoundingClientRect().bottom,
    height: innerHeight,
  }));
  assert(layout.width <= layout.viewport, 'A janela mínima não deve rolar na horizontal.');
  assert(layout.createAccountBottom <= layout.height, 'O acesso ao cadastro deve estar visível na janela mínima.');
  await screenshot(page, 'login-760');
  await page.locator('#show-register').click();
  assert(await page.locator('#auth-submit').evaluate((button) => button.getBoundingClientRect().bottom <= innerHeight),
    'O botão de cadastro deve estar visível na janela mínima.');
  await screenshot(page, 'cadastro-760');
  await page.locator('#show-login').click();
  await window.evaluate((nativeWindow) => nativeWindow.setSize(1180, 790));

  await page.evaluate(() => {
    const start = document.startViewTransition;
    const waiting = new Promise(() => {});
    document.startViewTransition = () => {
      document.startViewTransition = start;
      return { ready: waiting, updateCallbackDone: waiting, finished: waiting, skipTransition() {} };
    };
  });
  await page.locator('#auth-back').click();
  await email.waitFor({ state: 'hidden', timeout: 2500 });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'auth-enter');
  await page.evaluate(() => {
    const start = document.startViewTransition;
    document.startViewTransition = () => {
      document.startViewTransition = start;
      throw new Error('Animação indisponível no teste.');
    };
  });
  await enter.press('Enter');
  await email.waitFor({ timeout: 2500 });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'auth-email');
}

async function verifySoundRouting(page) {
  const result = await page.evaluate(async () => {
    const prototype = HTMLMediaElement.prototype;
    const { play, setSinkId } = prototype;
    const routing = Promise.withResolvers();
    const ready = Promise.withResolvers();
    const ringStarted = Promise.withResolvers();
    const shareStarted = Promise.withResolvers();
    const sinks = new WeakMap();
    const rings = [];
    const afterTasks = () => new Promise((resolve) => setTimeout(resolve, 0));
    const name = (audio) => new URL(audio.src || location.href).pathname.split('/').at(-1);
    prototype.setSinkId = async function (sink) {
      if (sink === 'qa-headphones' && name(this) === 'ring.wav') {
        routing.resolve();
        await ready.promise;
      }
      if (sink === 'qa-unavailable') throw new Error('Saída indisponível no teste.');
      sinks.set(this, sink);
    };
    prototype.play = function () {
      if (name(this) === 'ring.wav') {
        rings.push(sinks.get(this) ?? 'default');
        ringStarted.resolve();
      }
      if (name(this) === 'screen-share.wav') shareStarted.resolve(sinks.get(this));
      return play.call(this);
    };
    try {
      callSounds.setOutput('qa-headphones');
      callSounds.ring('incoming', 'qa-cancelled', true);
      await routing.promise;
      callSounds.ring();
      ready.resolve();
      await afterTasks();
      const afterCancellation = rings.length;

      callSounds.ring('incoming', 'qa-active', true);
      await ringStarted.promise;
      callSounds.ring();
      callSounds.setOutput('qa-unavailable');
      callSounds.screenShare();
      return { afterCancellation, rings, shareSink: await shareStarted.promise };
    } finally {
      callSounds.ring();
      callSounds.setOutput('default');
      prototype.play = play;
      prototype.setSinkId = setSinkId;
    }
  });
  assert.deepEqual(result, { afterCancellation: 0, rings: ['qa-headphones'], shareSink: 'default' });
}

async function verifyHelpMotion(page) {
  const help = page.getByRole('button', { name: 'Ajuda', exact: true });
  const panel = page.locator('#help-panel');

  await help.press('Enter');
  await panel.waitFor();
  assert.match(await panel.innerText(), /callmont\.app@gmail\.com/);
  await panel.evaluate((menu) => Promise.all(menu.getAnimations().map((animation) => animation.finished)));
  const exit = await panel.evaluate((menu) => {
    menu.hidePopover();
    return menu.getAnimations().some(({ transitionProperty }) => transitionProperty === 'opacity');
  });
  assert(exit, 'Ajuda deve desaparecer com uma transição de opacidade.');
  await panel.waitFor({ state: 'hidden' });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await help.press('Enter');
  await panel.waitFor();
  assert.equal(await panel.evaluate((menu) => menu.getAnimations().length), 0);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert(await help.evaluate((button) => document.activeElement === button));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

async function verifyWindowChrome({ app, page }, scale, screenshot) {
  if (process.platform !== 'win32') return;
  const native = await app.browserWindow(page);
  await page.waitForFunction(() => navigator.windowControlsOverlay?.visible);
  const read = () => page.evaluate(() => {
    const overlay = navigator.windowControlsOverlay.getTitlebarAreaRect();
    const header = document.querySelector('.top');
    return {
      scale: devicePixelRatio,
      captionHeight: overlay.height,
      captionStart: overlay.right,
      width: innerWidth,
      helpEnd: document.querySelector('.help-trigger').getBoundingClientRect().right,
      drag: getComputedStyle(header).getPropertyValue('-webkit-app-region'),
      interactive: getComputedStyle(document.querySelector('.help-trigger')).getPropertyValue('-webkit-app-region'),
    };
  });
  const layout = await read();
  assert.equal(layout.scale, scale);
  assert(layout.captionHeight > 0 && layout.captionStart < layout.width);
  assert(layout.helpEnd <= layout.captionStart);
  assert.equal(layout.drag, 'drag');
  assert.equal(layout.interactive, 'no-drag');
  assert(await native.evaluate((window) => window.isMaximized()), 'O Callmont deve iniciar maximizado.');
  await native.evaluate((window) => window.unmaximize());
  assert.equal(await native.evaluate((window) => window.isMaximized()), false);
  await native.evaluate((window) => window.minimize());
  assert(await native.evaluate((window) => window.isMinimized()));
  await app.evaluate(({ app }) => app.emit('second-instance'));
  assert(await native.evaluate((window) => window.isVisible() && !window.isMinimized()));
  await screenshot(page, 'barra-windows-' + scale);
}

async function verifySupportEmail({ app, page }, screenshot) {
  await app.evaluate(({ shell, clipboard }) => {
    const openExternal = shell.openExternal;
    const writeText = clipboard.writeText;
    const result = { attempts: [], copied: '' };
    globalThis.supportEmailTest = {
      result,
      restore() {
        shell.openExternal = openExternal;
        clipboard.writeText = writeText;
        delete globalThis.supportEmailTest;
      },
    };
    shell.openExternal = async (url) => {
      result.attempts.push(url);
      if (result.attempts.length === 1) throw new Error('Navegador indisponível');
    };
    clipboard.writeText = (value) => { result.copied = value; };
  });

  try {
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    const open = page.getByRole('button', { name: 'Abrir no Gmail', exact: true });
    await open.click();
    await status(page, '#support-email-feedback', 'Não foi possível abrir o Gmail. Copie o endereço para usar seu e-mail.');

    await open.click();
    await page.locator('#support-email-feedback').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Copiar endereço de e-mail', exact: true }).click();
    await status(page, '#support-email-feedback', 'Endereço de e-mail copiado.');

    const { attempts, copied } = await app.evaluate(() => globalThis.supportEmailTest.result);
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
    const draft = new URL(attempts[1]);
    assert.equal(draft.origin + draft.pathname, 'https://mail.google.com/mail/');
    assert.equal(draft.searchParams.get('view'), 'cm');
    assert.equal(draft.searchParams.get('to'), 'callmont.app@gmail.com');
    assert.equal(draft.searchParams.get('su'), 'Problema no Callmont');
    assert.equal(copied, draft.searchParams.get('to'));
    await screenshot(page, 'ajuda-email');
    await page.keyboard.press('Escape');
    await page.locator('#help-panel').waitFor({ state: 'hidden' });
  } finally {
    await app.evaluate(() => globalThis.supportEmailTest.restore());
  }
}

async function run() {
  const parent = await fs.realpath(os.tmpdir());
  const scratch = await fs.mkdtemp(path.join(parent, 'callmont-desktop-'));
  const apps = new Set();
  const screenshotDirectory = process.env.CALLMONT_QA_SCREENSHOTS;
  const server = createAccountsServer({ database: path.join(scratch, 'accounts.sqlite') });
  let failProfileSave = false;
  const [handleRequest] = server.listeners('request');
  server.off('request', handleRequest);
  server.on('request', (request, response) => {
    if (failProfileSave && request.method === 'PATCH' && request.url === '/v1/profile/identity') {
      failProfileSave = false;
      response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Indisponibilidade simulada.' }));
      return;
    }
    return handleRequest(request, response);
  });

  async function screenshot(page, name) {
    if (!screenshotDirectory) return;
    await fs.mkdir(screenshotDirectory, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDirectory, name + '.png') });
  }

  async function launch(user, extraArgs = []) {
    const app = await electron.launch({
      executablePath: require('electron'),
      args: [root, '--user-data-dir=' + path.join(scratch, user.handle), '--use-fake-device-for-media-stream', '--disk-cache-size=1048576', ...extraArgs],
      env: {
        ...process.env, TELEMONT_TEST_MULTI: '1',
        CALLMONT_ACCOUNTS_URL: 'http://127.0.0.1:' + server.address().port,
      },
      timeout: 20000,
    });
    apps.add(app);
    const page = await app.firstWindow({ timeout: 12000 });
    page.setDefaultTimeout(10000);
    return { app, page };
  }

  async function close({ app }) {
    await app.close();
    apps.delete(app);
  }

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    if (process.env.CALLMONT_QA_WINDOW_SCALE === '1') {
      for (const [index, scale] of [1, 1.25].entries()) {
        const client = await launch(accounts[index], ['--force-device-scale-factor=' + scale]);
        await openAccount(client, accounts[index]);
        await verifyWindowChrome(client, scale, screenshot);
        await close(client);
      }
      console.log('Barra do Windows validada nas escalas de 100% e 125%.');
      return;
    }
    let ana = await launch(accounts[0]);
    assert.equal(await ana.page.title(), 'Callmont');
    await ana.page.locator('#auth-enter').waitFor();
    await ana.page.locator('.brand-mark[src="brand-mark.png"]').evaluate((image) => image.decode());
    await verifyLogin(ana, screenshot);
    let bia = await launch(accounts[1]);
    const photo = path.join(root, 'app', 'icon.png');
    await openAccount(ana, accounts[0], photo);
    await openAccount(bia, accounts[1]);
    await verifySoundRouting(bia.page);
    await ana.page.locator('#account-avatar img').waitFor();
    await status(bia.page, '#account-avatar', 'BS');
    await bia.page.locator('#friends-empty').waitFor();
    const signal = bia.page.locator('#workspace-signal');
    await signal.waitFor();
    const initialFrame = await signal.evaluate((canvas) => canvas.toDataURL());
    await bia.page.waitForFunction((initial) => document.getElementById('workspace-signal').toDataURL() !== initial, initialFrame, { timeout: 5000 });
    await screenshot(bia.page, 'amigos-vazio');
    await verifyHelpMotion(bia.page);
    await verifySupportEmail(bia, screenshot);
    const navigation = await bia.page.evaluate(() => ['requests', 'chats', 'friends'].map((destination) => {
      document.getElementById('nav-' + destination).click();
      const grid = document.querySelector('.workspace-grid');
      return [document.getElementById('workspace').dataset.page, grid.getAnimations().some(({ id }) => id === 'view-entry')];
    }));
    assert.deepEqual(navigation, [['requests', true], ['chats', true], ['friends', true]]);

    await ana.page.locator('#add-friend').focus();
    await ana.page.keyboard.press('Enter');
    assert.equal(await ana.page.evaluate(() => document.activeElement.id), 'friend-handle');
    await ana.page.locator('#friend-handle').fill('@analima');
    await ana.page.keyboard.press('Tab');
    assert.equal(await ana.page.evaluate(() => document.activeElement.id), 'search-submit');
    await ana.page.keyboard.press('Enter');
    await status(ana.page, '#search-error', 'Esse é o seu próprio @.');
    await ana.page.locator('#friend-handle').fill('@biasouza');
    await ana.page.locator('#search-submit').click();
    await ana.page.locator('#search-result').getByText('Bia Souza').waitFor();
    await ana.page.getByRole('button', { name: 'Enviar solicitação' }).click();
    await status(ana.page, '#search-result .selected-status', 'Solicitação enviada');
    await screenshot(ana.page, 'amigos-busca');
    await ana.page.locator('#nav-requests').click();
    assert.equal(await ana.page.locator('#workspace-signal').evaluate((canvas) => getComputedStyle(canvas).opacity), '0.52');
    await ana.page.locator('#sent-list').getByText('@biasouza').waitFor();

    await bia.page.locator('#nav-requests').click();
    await bia.page.locator('#received-list').getByText('@analima').waitFor({ timeout: 20000 });
    await screenshot(bia.page, 'solicitacoes');
    await bia.page.getByRole('button', { name: 'Aceitar', exact: true }).click();
    await status(bia.page, '#social-status', 'Amizade adicionada.');
    await bia.page.locator('#nav-friends').click();
    await bia.page.locator('#friend-list').getByText('@analima').click();
    await status(bia.page, '#friend-name', 'Ana Lima');
    await bia.page.locator('#friend-avatar img').waitFor();
    const profile = bia.page.locator('#friend-profile');
    assert.match(await profile.evaluate((panel) => getComputedStyle(panel).backdropFilter), /blur\(12px\)/);
    await screenshot(bia.page, 'amigos');
    await bia.page.locator('#add-friend').click();
    await bia.page.locator('#friend-handle').blur();
    await screenshot(bia.page, 'amigos-paineis');

    await bia.page.locator('#open-profile').click();
    await screenshot(bia.page, 'perfil');
    await bia.page.locator('#profile-file').setInputFiles(photo);
    await bia.page.locator('#settings-avatar img').waitFor();
    await bia.page.locator('#save-profile').click();
    await bia.page.locator('#account-avatar img').waitFor();
    await bia.page.locator('#nav-chats').click();
    await status(bia.page, '#page-title', 'Conversas');
    assert.equal(await bia.page.locator('#nav-rooms, #rooms-view').count(), 0);

    await close(ana);
    await close(bia);
    ana = await launch(accounts[0]);
    bia = await launch(accounts[1]);
    const continueAna = ana.page.getByRole('button', { name: 'Continuar como @analima', exact: true });
    await continueAna.waitFor();
    await ana.page.locator('#auth-email').waitFor({ state: 'hidden' });
    if (screenshotDirectory) await ana.page.waitForFunction(() => !document.querySelector('.auth-mark-intro'));
    await screenshot(ana.page, 'continuar-como');
    await ana.page.getByRole('button', { name: 'Usar outra conta' }).click();
    await ana.page.locator('#auth-email').waitFor();
    await ana.page.locator('#auth-back').click();
    await continueAna.waitFor();
    assert(await continueAna.evaluate((button) => button === document.activeElement));
    const enteredWithMotion = ana.page.evaluate(() => new Promise((resolve) => {
      const workspace = document.getElementById('workspace');
      const observer = new MutationObserver(() => {
        if (workspace.hidden) return;
        observer.disconnect();
        resolve(document.documentElement.matches(':active-view-transition-type(workspace-entry)'));
      });
      observer.observe(workspace, { attributeFilter: ['hidden'] });
    }));
    await continueAna.press('Enter');
    assert(await enteredWithMotion);
    await ana.page.locator('.top').getByRole('img', { name: 'Callmont' }).evaluate((image) => image.decode());
    await bia.page.getByRole('button', { name: 'Continuar como @biasouza', exact: true }).click();
    await ana.page.locator('#nav-friends').click();
    await bia.page.locator('#nav-friends').click();
    await ana.page.locator('#friend-list').getByText('@biasouza').click();
    await bia.page.locator('#friend-list').getByText('@analima').waitFor();
    await ana.page.locator('#friend-avatar img').waitFor();
    await bia.page.locator('#account-avatar img').waitFor();

    const oldSession = JSON.parse(await fs.readFile(path.join(scratch, 'analima', 'accounts.json'), 'utf8')).session;
    assert(oldSession && !/^[A-Za-z0-9_-]{43}$/.test(oldSession));
    await ana.page.locator('#open-profile').click();
    await ana.page.locator('#logout').click();
    await ana.page.locator('#auth-enter').waitFor();
    await continueAna.waitFor({ state: 'hidden' });
    await ana.page.locator('#auth-email').waitFor({ state: 'hidden' });
    await close(ana);
    ana = await launch(accounts[0]);
    await ana.page.locator('#auth-enter').click();
    await status(ana.page, '#auth-title', 'Entrar');
    await ana.page.locator('#auth-email').fill(accounts[0].email);
    await ana.page.locator('#auth-password').fill(accounts[0].password);
    await ana.page.locator('#auth-submit').click();
    await ana.page.locator('#nav-friends').click();
    await ana.page.locator('#friend-list').getByText('@biasouza').waitFor();

    const window = await bia.app.browserWindow(bia.page);
    const compact = await window.evaluate((browserWindow) => {
      browserWindow.unmaximize();
      browserWindow.setSize(760, 570);
      return { outer: browserWindow.getSize(), inner: browserWindow.getContentSize() };
    });
    assert(Math.abs(compact.outer[0] - 760) <= 4 && Math.abs(compact.outer[1] - 570) <= 4, JSON.stringify(compact));
    await bia.page.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, compact.inner);
    await bia.page.emulateMedia({ reducedMotion: 'reduce' });
    const friend = bia.page.locator('#friend-list button.person-core').filter({ hasText: '@analima' });
    await friend.focus();
    await bia.page.keyboard.press('Enter');
    await status(bia.page, '#friend-name', 'Ana Lima');
    assert.equal(await bia.page.evaluate(() => document.activeElement.id), 'friend-name');
    await bia.page.locator('#profile-reflection').waitFor({ state: 'hidden' });
    const compactProfile = bia.page.locator('#friend-profile');
    assert.match(await compactProfile.evaluate((panel) => getComputedStyle(panel).backdropFilter), /blur\(7px\)/);
    assert(await bia.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const reducedFrame = await bia.page.locator('#workspace-signal').evaluate(async (canvas) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const frame = canvas.toDataURL();
      await new Promise((resolve) => setTimeout(resolve, 220));
      return frame === canvas.toDataURL();
    });
    assert(reducedFrame, 'As ondas da tela Amigos devem respeitar a preferência por movimento reduzido.');
    await screenshot(bia.page, 'amigos-760');
    await bia.page.keyboard.press('Shift+Tab');
    assert.equal(await bia.page.evaluate(() => document.activeElement.id), 'close-friend-profile');
    await bia.page.keyboard.press('Enter');
    await compactProfile.waitFor({ state: 'hidden' });
    assert(await friend.evaluate((button) => button === document.activeElement));
    for (const [tag, title, capture] of [['requests', 'Solicitações', 'solicitacoes-760'], ['chats', 'Conversas', 'conversas-760']]) {
      await bia.page.locator('#nav-' + tag).click();
      await status(bia.page, '#page-title', title);
      assert(await bia.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(await bia.page.evaluate(() => document.getAnimations().every(({ id }) => id !== 'view-entry')));
      await screenshot(bia.page, capture);
    }
    await bia.page.locator('#open-profile').focus();
    await bia.page.keyboard.press('Enter');
    await status(bia.page, '#settings-title', 'Seu perfil');
    await screenshot(bia.page, 'perfil-760');
    await bia.page.keyboard.press('Escape');
    await bia.page.locator('#settings').waitFor({ state: 'hidden' });
    assert.equal(await bia.page.evaluate(() => document.activeElement.id), 'open-profile');
    const legacyInvite = 'telemont://join?server=https%3A%2F%2Fexample.test&room=' + 'a'.repeat(32);
    const legacy = await launch({ handle: 'legacy' }, ['--salas', legacyInvite]);
    await legacy.page.locator('#auth-enter').waitFor();
    assert.match(legacy.page.url(), /social\.html$/);
    assert.equal(await legacy.page.locator('#legacy-join, #tab-join').count(), 0);
    assert(await legacy.page.evaluate(() => ['createRoom', 'joinRoom', 'copyInvite', 'pendingInvite']
      .every((method) => !(method in window.telemont))));
    await bia.app.evaluate(({ app }, url) => app.emit('second-instance', {}, [url, '--salas']), legacyInvite);
    await status(bia.page, '#page-title', 'Conversas');
    assert.match(bia.page.url(), /social\.html$/);
    assert.equal(await bia.page.locator('#legacy-join, #tab-join').count(), 0);
    await bia.page.locator('#nav-settings').click();
    await status(bia.page, '#page-title', 'Configurações');
    assert(await bia.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot(bia.page, 'configuracoes-audio-760');
    await bia.page.locator('#mic-sensitivity').fill('145');
    await bia.page.locator('#test-microphone').click();
    await bia.page.waitForFunction(() => {
      const playback = document.getElementById('mic-test-playback');
      return document.getElementById('mic-level').value > 0 &&
        !playback.paused && playback.srcObject?.getAudioTracks().some((track) => track.readyState === 'live');
    });
    await status(bia.page, '#mic-test-note', 'Fale para ouvir sua voz na saída selecionada.');
    await bia.page.evaluate(() => { window.qaTestStream = document.getElementById('mic-test-playback').srcObject; });
    await bia.page.locator('#settings-nav-shortcuts').click();
    assert.equal(await bia.page.locator('#test-microphone').getAttribute('aria-pressed'), 'false');
    assert.equal(await bia.page.locator('#mic-level').evaluate((meter) => meter.value), 0);
    assert(await bia.page.locator('#mic-test-playback').evaluate((audio) => audio.paused && !audio.srcObject &&
      window.qaTestStream.getAudioTracks().every((track) => track.readyState === 'ended')));

    await bia.page.locator('#shortcut-output').click();
    await bia.page.keyboard.press('Control+Shift+KeyM');
    await status(bia.page, '#shortcut-error', 'Essa combinação já está em uso por outro atalho do Callmont.');
    await bia.page.keyboard.press('Control+Shift+KeyK');
    await status(bia.page, '#shortcut-output-value', 'Ctrl + Shift + K');
    await bia.page.keyboard.press('Control+Shift+KeyK');
    assert.equal(await bia.page.locator('#toggle-output-audio').getAttribute('aria-pressed'), 'true');
    assert.equal(await bia.page.locator('#toggle-mic').getAttribute('aria-pressed'), 'false');
    await bia.page.keyboard.press('Control+Shift+KeyK');
    await screenshot(bia.page, 'configuracoes-atalhos-760');

    await bia.page.locator('#settings-nav-audio').click();
    await bia.page.evaluate(() => {
      const original = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
      window.qaInputAvailable = true;
      const setSinkId = HTMLMediaElement.prototype.setSinkId;
      HTMLMediaElement.prototype.setSinkId = function (id) {
        if (id === 'qa-output-unavailable') return Promise.reject(new DOMException('Saída removida.', 'NotFoundError'));
        if (id === 'qa-output') {
          if (this.id === 'mic-test-playback') this.dataset.testSink = id;
          return Promise.resolve();
        }
        return setSinkId.call(this, id);
      };
      navigator.mediaDevices.enumerateDevices = async () => [
        ...await original(),
        { kind: 'audiooutput', deviceId: 'qa-output', label: 'Saída de teste' },
        { kind: 'audiooutput', deviceId: 'qa-output-unavailable', label: 'Saída indisponível' },
        ...(window.qaInputAvailable ? [{ kind: 'audioinput', deviceId: 'qa-input', label: 'Microfone de teste' }] : []),
      ];
      navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    });
    const microphone = bia.page.locator('#microphone');
    await microphone.locator('option[value="qa-input"]').waitFor({ state: 'attached' });
    await microphone.selectOption('qa-input');
    await bia.page.waitForFunction(() => localStorage.getItem('telemont.microphone') === 'qa-input');
    await bia.page.evaluate(() => {
      window.qaInputAvailable = false;
      navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    });
    await status(bia.page, '#device-note', 'Microfone salvo desconectado. Usando o padrão do Windows.');
    assert.equal(await microphone.inputValue(), 'default');
    await bia.page.evaluate(() => {
      window.qaInputAvailable = true;
      navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    });
    await bia.page.waitForFunction(() => document.getElementById('microphone').value === 'qa-input');
    await microphone.selectOption('default');
    const speakers = bia.page.locator('#speakers');
    await bia.page.locator('#test-microphone').click();
    await bia.page.waitForFunction(() => !document.getElementById('mic-test-playback').paused);
    await speakers.selectOption('qa-output');
    await bia.page.waitForFunction(() => localStorage.getItem('telemont.speakers') === 'qa-output');
    const playback = bia.page.locator('#mic-test-playback');
    assert(await playback.evaluate((audio) => audio.dataset.testSink === 'qa-output' && !audio.paused));
    await speakers.selectOption('qa-output-unavailable');
    await status(bia.page, '#device-note', 'A saída de áudio escolhida não está disponível.');
    assert.equal(await speakers.inputValue(), 'qa-output');
    await speakers.selectOption('default');
    await bia.page.locator('#test-microphone').click();
    assert(await playback.evaluate((audio) => audio.paused && !audio.srcObject));

    await bia.page.locator('#settings-nav-profile').click();
    await bia.page.locator('#settings-name').fill('Nome descartado');
    await bia.page.locator('#settings-nav-audio').click();
    await bia.page.locator('#settings-nav-profile').click();
    assert.equal(await bia.page.locator('#settings-name').inputValue(), 'Nome descartado');
    await bia.page.locator('#cancel-profile').click();
    assert.equal(await bia.page.locator('#settings-name').inputValue(), 'Bia Souza');
    const handle = bia.page.locator('#settings-handle');
    await handle.fill('@bia.souza');
    await bia.page.locator('#save-profile').click();
    await status(bia.page, '#profile-error', 'Use de 3 a 24 letras sem acento, números ou _ no @.');
    await handle.fill('@ANALIMA');
    await bia.page.locator('#save-profile').click();
    await status(bia.page, '#profile-error', 'Esse @ já está em uso.');
    await handle.fill('@Bia_Nova');
    await bia.page.locator('#settings-name').fill('Beatriz Souza');
    failProfileSave = true;
    await bia.page.locator('#save-profile').click();
    await status(bia.page, '#profile-error', 'Indisponibilidade simulada.');
    assert.equal(await handle.inputValue(), '@Bia_Nova');
    await bia.page.locator('#save-profile').click();
    await status(bia.page, '#profile-status', 'Perfil atualizado.');
    await status(bia.page, '#account-handle', '@bia_nova');

    const anaFriends = ana.page.locator('#nav-friends');
    await anaFriends.click();
    await ana.page.locator('#friend-list [data-handle="bia_nova"]').waitFor();
    await close(bia);
    bia = await launch(accounts[1]);
    await bia.page.getByRole('button', { name: 'Continuar como @bia_nova', exact: true }).click();
    await status(bia.page, '#account-name', 'Beatriz Souza');
    await bia.page.locator('#account-avatar img').waitFor();
    await bia.page.locator('#nav-settings').click();
    assert.equal(await bia.page.locator('#mic-sensitivity').inputValue(), '145');
    await screenshot(bia.page, 'configuracoes-audio');
    await bia.page.locator('#settings-nav-shortcuts').click();
    await status(bia.page, '#shortcut-output-value', 'Ctrl + Shift + K');
    await bia.page.locator('#reset-shortcuts').click();
    await status(bia.page, '#shortcut-output-value', 'Ctrl + Shift + O');
    console.log('Duas contas validadas no Electron, incluindo perfil, medição do microfone, reconexão de dispositivos e atalhos.');
  } finally {
    await Promise.allSettled([...apps].map((app) => app.close()));
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    assert.equal(path.dirname(scratch), parent);
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5 });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
