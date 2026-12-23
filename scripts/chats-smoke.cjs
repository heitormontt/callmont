const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomInt, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('playwright-core');
const { createAccountsServer } = require('../src/accounts-server.cjs');
const { createConversationMedia } = require('../src/conversation-media.cjs');
const { windowAudioDevice } = require('../src/window-audio.cjs');
const { shareQuality } = require('./share-quality.cjs');

const root = path.resolve(__dirname, '..');
const demo = [
  ['Ana Lima', 'analima'], ['Bia Souza', 'biasouza'], ['Cris Santos', 'crissantos'], ['Dani Melo', 'danimelo'],
].map(([name, handle]) => ({ name, handle, email: handle + '@example.test', password: 'senha-de-teste-local' }));
demo[0].photo = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQ36JUuv+BiOh/AAA=';
demo[1].photo = 'data:image/webp;base64,UklGRhwAAABXRUJQVlA4TBAAAAAvAUAAAAfQ0v5H/wMR0f8A';

async function observeCallExit(page, selector) {
  const marker = 'Exit animation ' + selector + ' ' + Date.now();
  await page.locator(selector).evaluate((element, marker) => {
    const animate = element.animate;
    element.animate = function (keyframes, options) {
      const animation = animate.call(this, keyframes, options);
      if (keyframes.at(-1)?.opacity === 0) console.debug(marker);
      return animation;
    };
  }, marker);
  return { started: page.waitForEvent('console', { predicate: (entry) => entry.text() === marker }) };
}

async function observeCallTransition(page, type = 'call-entry') {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate((type) => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (options) => {
      const transition = start(options);
      if (!options.types?.includes(type)) return transition;
      void transition.ready.then(() => {
        const root = document.documentElement;
        const animations = document.getAnimations();
        const timing = (name) => animations.find((animation) => animation.animationName === name)?.effect.getTiming();
        const inline = options.types.includes('call-inline');
        const surface = inline ? 'call-panel' : 'call-workspace';
        const outgoing = timing(surface + '-out');
        const incoming = timing(surface + '-in');
        console.debug(type + ' ' + JSON.stringify({
          title: document.getElementById('chat-name').textContent,
          idleHidden: document.getElementById('chat-idle').hidden,
          controlsHidden: document.getElementById('voice-controls').hidden,
          noticeHidden: document.getElementById('chat-call-notice').hidden,
          connecting: document.getElementById('call-status').hasAttribute('data-connecting'),
          animation: getComputedStyle(root, '::view-transition-new(' + surface + ')').animationName,
          historyVisible: document.getElementById('chat-scroll').clientHeight > 0,
          sequential: Boolean(outgoing && incoming &&
            incoming.delay >= outgoing.delay + outgoing.duration &&
            outgoing.fill === 'both' && incoming.fill === 'both'),
        }));
      }, () => {});
      return transition;
    };
  }, type);
  const prefix = type + ' ';
  const started = page.waitForEvent('console', { predicate: (message) => message.text().startsWith(prefix) });
  return { state: started.then((message) => JSON.parse(message.text().slice(prefix.length))) };
}

function assertCallEntry(state, title, animation) {
  assert.deepEqual(state, {
    title, idleHidden: true, controlsHidden: false, noticeHidden: true, connecting: true,
    animation, historyVisible: true, sequential: true,
  });
}

function assertCallReturn(state, title, animation) {
  assert.deepEqual(state, {
    title, idleHidden: true, controlsHidden: true, noticeHidden: true, connecting: false,
    animation, historyVisible: true, sequential: true,
  });
}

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
  const database = path.join(scratch, 'accounts.sqlite');
  const server = createAccountsServer({ database, media });
  const windows = new Set();
  let failSend = false;
  let failAttachment = false;
  let alertFailure;
  let detailGate;
  let messageLatency;
  let historyGate;
  let leaveGate;
  const [handle] = server.listeners('request');
  server.removeListener('request', handle);
  function unavailable(response) {
    response.writeHead(503, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'Indisponibilidade simulada.' }));
  }

  server.on('request', async (request, response) => {
    const [pathname, query] = request.url.split('?', 2);
    if (historyGate && request.method === 'GET' && pathname === historyGate.pathname && query?.startsWith('after=')) {
      await historyGate.release.promise;
    }
    if (historyGate?.posts && request.method === 'POST' && pathname === historyGate.pathname + '/messages') {
      await historyGate.posts.promise;
    }
    if (leaveGate && request.method === 'POST' && pathname === leaveGate.pathname) {
      const gate = leaveGate;
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const action = JSON.parse(Buffer.concat(chunks));
      if (action.action === 'leave' && (!gate.lease || gate.lease === action.lease)) {
        gate.attempts.push(action);
        if (gate.attempts.length === 1) {
          gate.lease = action.lease;
          gate.requested.resolve(action);
          await gate.release.promise;
          return unavailable(response);
        }
      }
      return handle(Object.assign(Readable.from(chunks), {
        headers: request.headers, method: request.method, url: request.url, socket: request.socket,
      }), response);
    }
    if (messageLatency) {
      if (request.method === 'PATCH' && pathname === '/v1/profile') {
        messageLatency.profileStarted.resolve();
        await delay(650);
      }
      if (request.method === 'GET' && query?.startsWith('after=')) await delay(250);
      if (request.method === 'POST' && pathname.endsWith('/messages')) await delay(120);
    }
    if (failSend && request.method === 'POST' && request.url.endsWith('/messages')) {
      failSend = false;
      return unavailable(response);
    }
    if (failAttachment && request.method === 'GET' && pathname.includes('/attachments/')) {
      failAttachment = false;
      return unavailable(response);
    }
    if (request.method === 'GET') {
      if (alertFailure?.pathname === pathname && query === 'after=' + Number.MAX_SAFE_INTEGER) {
        alertFailure.attempts += 1;
        if (alertFailure.attempts === 1) return unavailable(response);
      }
      if (detailGate?.pathname === pathname && !query) {
        const gate = detailGate;
        detailGate = undefined;
        gate.requested.resolve();
        const fail = await gate.release.promise;
        if (response.destroyed) return;
        if (fail) return unavailable(response);
      }
    }
    return handle(request, response);
  });

  function holdConversation(id) {
    const gate = { pathname: '/v1/conversations/' + id, requested: Promise.withResolvers(), release: Promise.withResolvers() };
    detailGate = gate;
    return gate;
  }

  function failFirstDeparture(id) {
    leaveGate = { pathname: '/v1/conversations/' + id + '/calls', attempts: [],
      requested: Promise.withResolvers(), release: Promise.withResolvers() };
    return leaveGate;
  }

  async function waitForDepartureRequest(gate) {
    return Promise.race([gate.requested.promise, delay(8000, undefined, { ref: false }).then(() => {
      throw new Error('O cliente não enviou a saída da chamada.');
    })]);
  }

  function waitForConversation(gate) {
    return Promise.race([gate.requested.promise, delay(8000, undefined, { ref: false }).then(() => {
      throw new Error('O destinatário não consultou a conversa após aceitar.');
    })]);
  }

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
    const nativeAudio = process.env.CALLMONT_QA_WINDOW_AUDIO === '1';
    const app = await electron.launch({ executablePath: require('electron'),
      args: [root, '--user-data-dir=' + path.join(scratch, profile.handle),
        ...(nativeAudio ? [] : ['--use-fake-device-for-media-stream']), '--disk-cache-size=1048576'],
      env: { ...process.env, TELEMONT_TEST_MULTI: '1', CALLMONT_ACCOUNTS_URL: 'http://127.0.0.1:' + server.address().port },
      timeout: 35000,
    });
    windows.add(app);
    const page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => console.error(profile.handle, error));
    await page.waitForURL(/social\.html(?:$|#)/, { timeout: 30000 });
    await page.evaluate(() => {
      window.qaCallSounds = new Map();
      window.qaControlSoundOrder = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const started = play.call(this);
        const name = new URL(this.src || location.href).pathname.match(/\/call-sounds\/([a-z-]+)\.wav$/)?.[1];
        if (name) void started.then(() => {
          const count = window.qaCallSounds.get(name)?.count || 0;
          window.qaCallSounds.set(name, { element: this, count: count + 1 });
          if (name === 'mic-mute' || name === 'mic-unmute') window.qaControlSoundOrder.push(name);
        }).catch(() => {});
        return started;
      };
    });
    if (nativeAudio) await page.evaluate(() => {
      const context = new AudioContext();
      navigator.mediaDevices.getUserMedia = async () => context.createMediaStreamDestination().stream;
    });
    if (login) {
      await page.locator('#auth-enter').click();
      await page.locator('#auth-email').fill(profile.email);
      await page.locator('#auth-password').fill(profile.password);
      await page.locator('#auth-submit').click();
    } else {
      await page.getByRole('button', { name: 'Continuar como @' + profile.handle, exact: true }).click();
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

  async function sendConfirmed(page, text) {
    await page.locator('#chat-input').fill(text);
    await page.locator('#chat-send').press('Enter');
    try { await chatRow(page, text).waitFor(); }
    catch (cause) {
      const status = await page.evaluate(() => ({
        conversation: document.getElementById('chat-name').textContent,
        draft: document.getElementById('chat-input').value,
        outbox: document.getElementById('chat-outbox').innerText,
        error: document.getElementById('chats-error').textContent,
      }));
      throw new Error('A confirmação do envio não chegou: ' + JSON.stringify(status), { cause });
    }
  }

  function chatRow(page, text, list = '#chat-messages') {
    return page.locator(list).getByText(text, { exact: true }).locator('..');
  }

  async function messageAvatar(page, text, photo, initials, list) {
    const mark = chatRow(page, text, list).locator('.chat-message-avatar');
    await mark.waitFor();
    if (photo) {
      const image = mark.locator('img');
      await image.waitFor();
      assert.equal(await image.getAttribute('src'), photo);
      await image.evaluate((element) => element.decode());
    } else assert.equal(await mark.textContent(), initials);
  }

  async function verifyChatAttachments(sender, receiver, guest, id, group) {
    const input = sender.page.locator('#chat-input');
    await input.fill('Posição ');
    await input.press('End');
    await sender.page.getByRole('button', { name: 'Inserir emoji' }).click();
    const picker = sender.page.locator('#chat-emoji-picker:popover-open');
    await picker.waitFor();
    await screenshot(sender.page, 'seletor-de-emojis');
    await picker.getByRole('button', { name: '👍', exact: true }).click();
    assert.equal(await input.inputValue(), 'Posição 👍');
    assert.equal(await input.evaluate((field) => document.activeElement === field), true);
    await input.press('Enter');
    await chatRow(receiver.page, 'Posição 👍').waitFor();

    const filename = 'Anotações do chat.txt';
    const bytes = Buffer.from('Anexo de teste com acentuação.\n');
    const chooser = sender.page.waitForEvent('filechooser');
    await sender.page.getByRole('button', { name: 'Anexar arquivo' }).click();
    await (await chooser).setFiles({ name: filename, mimeType: 'text/plain', buffer: bytes });
    await sender.page.locator('#chat-draft-name').getByText(filename).waitFor();
    failSend = true;
    await sender.page.locator('#chat-send').click();
    await sender.page.locator('#chat-outbox').getByRole('button', { name: 'Tentar novamente' }).click();
    const download = receiver.page.locator('#chat-messages').getByRole('button', { name: 'Baixar ' + filename });
    await download.waitFor();
    assert.equal(await download.count(), 1);

    const destination = path.join(scratch, 'arquivo-baixado.txt');
    await receiver.app.evaluate(({ dialog }, filePath) => {
      const showSaveDialog = dialog.showSaveDialog;
      globalThis.chatDownload = { showSaveDialog };
      dialog.showSaveDialog = async (_parent, options) => {
        globalThis.chatDownload.suggestedPath = options.defaultPath;
        return { canceled: false, filePath };
      };
    }, destination);
    try {
      await download.click();
      await receiver.page.waitForFunction((name) => [...document.querySelectorAll('#chat-messages button')]
        .some((button) => button.getAttribute('aria-label') === name && !button.disabled), 'Baixar ' + filename);
      assert.deepEqual(await fs.readFile(destination), bytes);
      const suggested = await receiver.app.evaluate(() => globalThis.chatDownload.suggestedPath);
      assert.equal(path.basename(suggested), filename);
    } finally {
      await receiver.app.evaluate(({ dialog }) => {
        dialog.showSaveDialog = globalThis.chatDownload.showSaveDialog;
        delete globalThis.chatDownload;
      });
    }

    const picture = await fs.readFile(path.join(root, 'app', 'icon.png'));
    await sender.page.locator('#chat-file').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: picture });
    await sender.page.locator('#chat-draft-name').getByText('foto.png').waitFor();
    await send(sender.page, 'Imagem com legenda');
    const pictureRow = chatRow(receiver.page, 'Imagem com legenda');
    const image = pictureRow.getByRole('img', { name: 'foto.png' });
    await image.waitFor();
    assert.equal(await image.evaluate((element) => element.naturalWidth), picture.readUInt32BE(16));
    assert.equal(await pictureRow.getByRole('button', { name: 'Baixar foto.png' }).count(), 0);
    assert.equal(await pictureRow.getByText('foto.png', { exact: true }).count(), 0);
    await screenshot(receiver.page, 'arquivos-e-imagem-no-chat');
    const thumbnail = pictureRow.getByRole('button', { name: 'Ampliar foto.png' });
    failAttachment = true;
    await thumbnail.press('Enter');
    const viewer = receiver.page.getByRole('dialog', { name: 'Visualizador de imagem' });
    await viewer.getByText('Não foi possível abrir a imagem.').waitFor();
    await viewer.getByRole('button', { name: 'Tentar novamente' }).click();
    const original = viewer.getByRole('img', { name: 'foto.png' });
    await original.waitFor();
    const fit = await original.boundingBox();
    const previewSize = await image.boundingBox();
    assert(fit.width > previewSize.width && fit.height > previewSize.height);
    await viewer.getByRole('button', { name: 'Aumentar zoom' }).click();
    await viewer.getByRole('button', { name: 'Reduzir zoom' }).waitFor();
    const zoomed = await original.boundingBox();
    assert(zoomed.width > fit.width * 1.9 && zoomed.height > fit.height * 1.9);
    await viewer.getByRole('button', { name: 'Reduzir zoom' }).click();
    assert.equal((await original.boundingBox()).width, fit.width);
    await screenshot(receiver.page, 'imagem-ampliada');

    const picturePath = path.join(scratch, 'imagem-baixada.png');
    await receiver.app.evaluate(({ dialog }, filePath) => {
      globalThis.chatDownload = { showSaveDialog: dialog.showSaveDialog };
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, picturePath);
    try {
      const downloadImage = viewer.getByRole('button', { name: 'Baixar imagem' });
      await downloadImage.click();
      await receiver.page.waitForFunction(() => !document.getElementById('chat-image-download').disabled);
      assert.deepEqual(await fs.readFile(picturePath), picture);
    } finally {
      await receiver.app.evaluate(({ dialog }) => {
        dialog.showSaveDialog = globalThis.chatDownload.showSaveDialog;
        delete globalThis.chatDownload;
      });
    }
    await receiver.page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    assert(await thumbnail.evaluate((element) => document.activeElement === element));

    await receiver.page.locator('#chat-input').fill('Rascunho preservado');
    const native = await receiver.app.browserWindow(receiver.page);
    await native.evaluate((window) => { window.unmaximize(); window.setSize(760, 570); });
    await thumbnail.click();
    await original.waitFor();
    await viewer.getByRole('button', { name: 'Encaminhar imagem' }).click();
    const select = viewer.getByLabel('Encaminhar para');
    await select.selectOption({ label: group.name });
    await screenshot(receiver.page, 'encaminhar-imagem-compacto');
    failSend = true;
    await viewer.getByRole('button', { name: 'Enviar', exact: true }).click();
    await viewer.getByRole('button', { name: 'Tentar novamente' }).click();
    await viewer.getByText('Imagem encaminhada.', { exact: true }).waitFor();
    await viewer.getByRole('button', { name: 'Fechar', exact: true }).click();
    assert.equal(await receiver.page.locator('#chat-input').inputValue(), 'Rascunho preservado');
    await native.evaluate((window) => window.maximize());
    await openChat(receiver.page, group.name);
    await openChat(sender.page, group.name);
    for (const client of [sender, receiver]) {
      const forwarded = client.page.locator('#chat-messages').getByRole('img', { name: 'foto.png' });
      await forwarded.waitFor();
      assert.equal(await forwarded.count(), 1);
      assert.equal(await forwarded.evaluate((element) => element.naturalWidth), picture.readUInt32BE(16));
    }

    await openFriend(sender.page, 'Cris Santos');
    await openChat(sender.page, 'Bia Souza');
    await chatRow(sender.page, 'Imagem com legenda').getByRole('img', { name: 'foto.png' }).waitFor();

    const thread = await api('conversations/' + id, { token: guest.memberToken });
    const attachment = thread.messages.find(({ attachment }) => attachment?.name === filename);
    assert.deepEqual(attachment.attachment, { name: filename, size: bytes.length, mime: null });
    await api('conversations/' + id + '/attachments/' + attachment.seq, { token: guest.outsideToken, expected: 404 });
  }

  async function participants(num, ...pages) {
    await Promise.all(pages.map((page) => page.waitForFunction((n) =>
      document.getElementById('participant-count')?.textContent === String(n), num, { timeout: 24000 })));
  }

  async function directConnection(callId, ...pages) {
    try {
      await Promise.all(pages.map(async (page) => {
        await page.locator('#in-call').waitFor();
        await page.waitForFunction((id) => room?.state === 'connected' && room.name === id &&
          callVoice.state()?.callId === id && callVoice.state().connected && room.remoteParticipants.size === 1,
        callId, { timeout: 30000 });
      }));
    } catch (cause) {
      const states = await Promise.all(pages.map((page) => page.evaluate(() => ({
        call: callVoice.state()?.callId,
        connected: callVoice.state()?.connected,
        room: room?.state,
        peers: room?.remoteParticipants.size,
        error: document.getElementById('chats-error').textContent,
      })).catch(() => null)));
      throw new Error('Os dois clientes não entraram na mesma chamada: ' + JSON.stringify(states), { cause });
    }
  }

  async function sound(page, name, count = 1) {
    await page.waitForFunction(({ name, count }) => window.qaCallSounds.get(name)?.count >= count, { name, count });
  }

  async function soundStopped(page, name) {
    await page.waitForFunction((name) => window.qaCallSounds.get(name)?.element.paused === true, name);
  }

  function microphoneSounds(page) {
    return page.evaluate(() => ['mic-mute', 'mic-unmute'].map((name) => window.qaCallSounds.get(name)?.count || 0));
  }

  async function waitForNoiseSuppression(page, enabled) {
    await page.waitForFunction((expected) => {
      const button = document.getElementById('toggle-noise-suppression');
      const microphone = room?.localParticipant.getTrackPublication('microphone')?.audioTrack;
      const settings = microphone?.getSourceTrackSettings();
      return !button.disabled && button.getAttribute('aria-checked') === String(expected) &&
        room?.localParticipant.isMicrophoneEnabled && settings?.noiseSuppression === expected &&
        settings.autoGainControl === true && settings.echoCancellation === true;
    }, enabled);
  }

  async function startTestTone(app, title, frequency) {
    return app.evaluate(async ({ BrowserWindow }, { title, frequency }) => {
      const win = new BrowserWindow({ x: frequency === 520 ? 20 : 950, y: 90, width: 640, height: 380,
        show: false, focusable: frequency === 520, alwaysOnTop: frequency === 520,
        webPreferences: { autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false } });
      const scene = `<title>${title}</title><style>
        body{background:#111;color:#fff}h1{animation:move 1s linear infinite alternate}
        @keyframes move{to{transform:translateX(45px)}}
      </style><h1>${title}</h1>`;
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(scene));
      if (frequency === 520) win.show();
      else win.showInactive();
      await win.webContents.executeJavaScript(`(async () => {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = ${frequency};
        gain.gain.value = 0.04;
        oscillator.connect(gain).connect(context.destination);
        oscillator.start();
        await context.resume();
        window.testTone = { context, oscillator };
      })()`);
      return { id: win.getMediaSourceId(), pid: process.pid, name: title };
    }, { title, frequency });
  }

  async function checkNativeWindowAudio(sender, receiver) {
    const title = 'Callmont QA - janela com áudio';
    const secondWindow = 'Callmont QA - áudio de outro processo';
    // Keep the test tones out of the call microphones and the receiver's playback loop.
    for (const { page } of [sender, receiver]) {
      await page.locator('#toggle-call-silence').click();
      await page.locator('#toggle-call-silence[aria-pressed="true"]').waitFor();
    }
    const selected = await startTestTone(receiver.app, title, 520);
    await startTestTone(sender.app, secondWindow, 1100);
    const audio = await windowAudioDevice(selected);
    assert.equal(audio?.id, `applicationLoopback:${selected.pid}`);
    await sender.page.locator('#share-screen').click();
    await sender.page.getByRole('button', { name: title, exact: true }).click();
    await sender.page.locator('#share-audio').check();
    await sender.page.locator('#start-capture').click();
    await sender.page.waitForFunction(() => !document.querySelector('#capture').open ||
      !document.querySelector('#capture-error').hidden, null, { timeout: 20000 });
    assert.equal(await sender.page.locator('#capture-error').textContent(), '', 'A janela deve ser capturada pelo Windows com áudio.');
    await receiver.page.waitForFunction(() => [...audioElements.values()].some(({ source }) => source === 'screen_share_audio'));
    await sender.page.locator('#edit-share').click();
    await sender.page.locator('.source[aria-pressed="true"]').getByText(title).waitFor();
    await sender.page.locator('#profile').selectOption('detail');
    await sender.page.locator('#start-capture').click();
    await sender.page.locator('#capture').waitFor({ state: 'hidden' });
    assert.equal(await sender.page.evaluate(() => share.media.getVideoTracks()[0].getConstraints().frameRate.max), 30);
    const received = await receiver.page.evaluate(async () => {
      const { track } = [...audioElements.values()].find(({ source }) => source === 'screen_share_audio');
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.25;
      const silence = context.createGain();
      silence.gain.value = 0;
      context.createMediaStreamSource(new MediaStream([track.mediaStreamTrack])).connect(analyser).connect(silence).connect(context.destination);
      const readings = new Float32Array(analyser.frequencyBinCount);
      const peak = (frequency) => {
        const bin = Math.round(frequency * analyser.fftSize / context.sampleRate);
        return Math.max(...readings.slice(bin - 2, bin + 3));
      };
      try {
        await context.resume();
        await new Promise((resolve) => setTimeout(resolve, 800));
        let expected = -Infinity;
        let unrelated = -Infinity;
        for (let sample = 0; sample < 10; sample++) {
          await new Promise((resolve) => setTimeout(resolve, 160));
          analyser.getFloatFrequencyData(readings);
          expected = Math.max(expected, peak(520));
          unrelated = Math.max(unrelated, peak(1100));
        }
        return { expected, unrelated };
      } finally { await context.close(); }
    });
    console.log('Áudio recebido da janela:', received);
    assert(received.expected > -65, 'O áudio da janela selecionada deve chegar ao receptor.');
    assert(received.unrelated < -75 && received.expected - received.unrelated > 25,
      'O áudio de outro processo deve ficar de fora.');
    await sender.page.locator('#edit-share').click();
    await sender.page.getByRole('button', { name: secondWindow, exact: true }).click();
    await sender.page.locator('#start-capture').click();
    await sender.page.locator('#capture').waitFor({ state: 'hidden' });
    await receiver.page.waitForFunction(() => document.getElementById('screen-video').videoWidth > 0 &&
      ![...audioElements.values()].some(({ source }) => source === 'screen_share_audio'));
    assert.equal(await sender.page.evaluate(() => share.source.name), secondWindow);
    await sender.page.locator('#share-screen').click();
    await receiver.page.locator('#screen-video').waitFor({ state: 'hidden' });
  }

  async function compactWindow(client) {
    const native = await client.app.browserWindow(client.page);
    const compact = await native.evaluate((window) => {
      window.unmaximize();
      window.setSize(760, 570);
      return window.getContentSize();
    });
    await client.page.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, compact);
    return native;
  }

  async function waitForTestShare(page) {
    await page.waitForFunction(() => !document.querySelector('#capture').open ||
      !document.querySelector('#capture-error').hidden, null, { timeout: 20000 });
    assert.equal(await page.locator('#capture-error').textContent(), '');
  }

  async function shareTestScreen({ app, page }, withAudio = true) {
    await app.evaluate(({ desktopCapturer, nativeImage }) => {
      const thumbnail = nativeImage.createEmpty();
      desktopCapturer.getSources = async () => [
        { id: 'screen:0:0', name: 'Tela de teste', thumbnail },
        { id: 'window:999:0', name: 'Janela de teste', thumbnail },
      ];
    });
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = async ({ audio, video: constraints }) => {
        if (window.failDisplayCapture) throw new Error('O Windows não retornou vídeo da fonte selecionada.');
        const fps = constraints.frameRate.max;
        window.lastDisplayCapture = { audio: Boolean(audio), height: constraints.height.max, fps };
        const canvas = document.createElement('canvas');
        canvas.width = fps === 30 ? 960 : 1280;
        canvas.height = canvas.width * 9 / 16;
        const paint = canvas.getContext('2d');
        paint.scale(canvas.width / 1280, canvas.height / 720);
        let frame = 0;
        const draw = () => {
          paint.fillStyle = '#102a34';
          paint.fillRect(0, 0, 1280, 720);
          paint.fillStyle = '#6ef0f6';
          paint.fillRect(92, 240, 82, 7);
          paint.fillStyle = '#f1f6fc';
          paint.font = '700 65px Segoe UI';
          paint.fillText('Apresentação de teste', 90, 340);
          paint.fillStyle = '#a6b5ca';
          paint.font = '31px Segoe UI';
          paint.fillText('Tela compartilhada pelo Callmont', 94, 405);
          paint.fillStyle = '#6ef0f6';
          paint.fillRect(92, 542, 20 + frame++ % 130, 5);
        };
        draw();
        const stream = canvas.captureStream(30);
        const feed = setInterval(draw, 33);
        const video = stream.getVideoTracks()[0];
        const stop = video.stop.bind(video);
        if (audio) {
          const sound = new AudioContext();
          const output = sound.createMediaStreamDestination();
          const oscillator = sound.createOscillator();
          oscillator.frequency.value = 440;
          const volume = sound.createGain();
          volume.gain.value = .025;
          oscillator.connect(volume).connect(output);
          oscillator.start();
          await sound.resume();
          const audioTrack = output.stream.getAudioTracks()[0];
          const stopAudio = audioTrack.stop.bind(audioTrack);
          audioTrack.stop = () => {
            if (audioTrack.readyState === 'ended') return;
            void sound.close();
            stopAudio();
          };
          stream.addTrack(audioTrack);
        }
        video.stop = () => {
          if (video.readyState === 'ended') return;
          clearInterval(feed);
          stop();
        };
        return stream;
      };
    });
    await page.locator('#share-screen').click();
    await page.locator('.source[data-screen="true"]').first().click();
    await page.locator('#share-audio').setChecked(withAudio);
    await page.locator('#start-capture').press('Enter');
    await waitForTestShare(page);
  }

  async function editTestShare(sender, viewer) {
    const capture = sender.locator('#capture');
    const edit = sender.getByRole('button', { name: 'Editar transmissão' });
    const apply = capture.locator('#start-capture');
    const observed = await viewer.evaluate(() => {
      const participant = [...room.remoteParticipants.values()].find((entry) => entry.getTrackPublication('screen_share'));
      window.shareInterruptions = 0;
      const stage = document.getElementById('screen-video');
      new MutationObserver((records) => {
        window.shareInterruptions += records.filter(({ oldValue }) => oldValue === null).length;
      }).observe(stage, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
      return {
        video: participant.getTrackPublication('screen_share').trackSid,
        audio: participant.getTrackPublication('screen_share_audio').trackSid,
      };
    });
    await edit.click();
    await capture.locator('.source[aria-pressed="true"][data-screen="true"]').waitFor();
    await sender.locator('#resolution').selectOption('720');
    await sender.locator('#profile').selectOption('detail');
    await apply.press('Enter');
    await waitForTestShare(sender);
    assert.deepEqual(await sender.evaluate(() => window.lastDisplayCapture), { audio: false, height: 720, fps: 30 });
    await viewer.waitForFunction(({ video, audio }) => [...room.remoteParticipants.values()].some((entry) => {
      const publication = entry.getTrackPublication('screen_share');
      const element = document.getElementById('screen-video');
      return publication?.track && publication.track === stageTrack && publication.trackSid !== video && element.videoWidth > 0 &&
        entry.getTrackPublication('screen_share_audio')?.trackSid === audio;
    }), observed);
    const editedVideo = await viewer.evaluate(() => stageTrack.sid);

    await edit.click();
    await capture.locator('.source[data-screen="false"]').first().click();
    await sender.evaluate(() => { window.failDisplayCapture = true; });
    await apply.press('Enter');
    await sender.locator('#capture-error').getByText('O Windows não retornou vídeo da fonte selecionada.').waitFor();
    assert.equal(await viewer.evaluate(() => stageTrack.sid), editedVideo);
    await capture.getByRole('button', { name: 'Cancelar' }).click();
    await edit.click();
    await capture.locator('.source[aria-pressed="true"][data-screen="true"]').waitFor();
    assert.equal(await sender.locator('#profile').inputValue(), 'detail');
    await capture.locator('.source[data-screen="false"]').first().click();
    const windowName = await capture.locator('.source[aria-pressed="true"]').getAttribute('title');
    const audio = sender.locator('#share-audio');
    if (await audio.isEnabled()) await audio.uncheck();
    await sender.locator('#profile').selectOption('motion');
    await sender.evaluate(() => { window.failDisplayCapture = false; });
    await apply.press('Enter');
    await waitForTestShare(sender);
    await viewer.waitForFunction((sid) => stageTrack && stageTrack.sid !== sid &&
      document.getElementById('screen-video').videoWidth > 0, editedVideo);
    await viewer.waitForFunction(() => ![...audioElements.values()].some(({ source }) => source === 'screen_share_audio'));
    assert.equal(await sender.evaluate(() => share.source.name), windowName);
    assert.equal(await viewer.evaluate(() => window.shareInterruptions), 0);
    assert.equal(await viewer.evaluate(() => window.qaCallSounds.get('screen-share').count), 1);
    await screenshot(sender, 'transmissao-editada');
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
    if (process.env.CALLMONT_QA_MESSAGE_EDITS === '1') {
      await openFriend(a.page, 'Bia Souza');
      await openChat(b.page, 'Ana Lima');
      const id = await a.page.locator('#chat-list button[aria-current="true"]').getAttribute('data-chat');
      const thread = 'conversations/' + id;
      await sendConfirmed(a.page, 'Mensagem original');
      await sendConfirmed(a.page, 'Mensagem mais recente');
      const own = chatRow(a.page, 'Mensagem original');
      const received = chatRow(b.page, 'Mensagem original');
      await received.waitFor();
      const seq = Number(await own.getAttribute('data-seq'));
      const route = thread + '/messages/' + seq;
      assert.equal(await received.getByRole('button', { name: 'Ações da mensagem' }).count(), 0);
      await api(route, { method: 'PATCH', token: bia.token, data: { version: 0, text: 'Alteração proibida' }, expected: 403 });
      await api(route, { method: 'DELETE', token: outsider.token, data: { version: 0 }, expected: 404 });
      const original = (await api(thread, { token: ana.token })).messages.find((message) => message.seq === seq);
      const group = await api('conversations/groups', { method: 'POST', token: ana.token,
        data: { name: 'Edições no grupo', memberIds: [bia.profile.id] } });
      await openChat(b.page, 'Edições no grupo');
      await own.getByRole('button', { name: 'Ações da mensagem' }).focus();
      await a.page.keyboard.press('Enter');
      await a.page.locator('#chat-message-actions').waitFor({ state: 'visible' });
      await screenshot(a.page, 'acoes-da-mensagem');
      await a.page.getByRole('button', { name: 'Editar mensagem', exact: true }).click();
      const edit = a.page.getByRole('dialog', { name: 'Editar mensagem' });
      assert.equal(await edit.getByRole('textbox', { name: 'Mensagem', exact: true }).inputValue(), 'Mensagem original');
      await edit.getByRole('textbox', { name: 'Mensagem', exact: true }).fill('Mensagem editada');
      await screenshot(a.page, 'editar-mensagem');
      await edit.getByRole('button', { name: 'Salvar alterações' }).click();
      await edit.waitFor({ state: 'hidden' });
      await openChat(b.page, 'Ana Lima');
      await chatRow(b.page, 'Mensagem editada').getByText('Editada', { exact: true }).waitFor();
      await api(route, { method: 'PATCH', token: ana.token, data: { version: 0, text: 'Versão antiga' }, expected: 409 });
      const replay = await api(thread + '/messages', { method: 'POST', token: ana.token,
        data: { clientId: original.clientId, text: original.text } });
      assert.equal(replay.message.text, 'Mensagem editada');

      await chatRow(a.page, 'Mensagem editada').getByRole('button', { name: 'Ações da mensagem' }).click();
      await a.page.locator('#chat-message-delete-action').click();
      let confirmation = a.page.getByRole('dialog', { name: 'Excluir mensagem' });
      await confirmation.getByRole('button', { name: 'Cancelar' }).click();
      await confirmation.waitFor({ state: 'hidden' });
      await chatRow(b.page, 'Mensagem editada').waitFor();
      await chatRow(a.page, 'Mensagem editada').getByRole('button', { name: 'Ações da mensagem' }).click();
      await a.page.locator('#chat-message-delete-action').click();
      await confirmation.getByRole('button', { name: 'Excluir mensagem' }).click();
      await chatRow(b.page, 'Mensagem excluída').waitFor();
      assert.equal(await chatRow(b.page, 'Mensagem editada').count(), 0);
      await chatRow(b.page, 'Mensagem mais recente').waitFor();
      const tombstone = (await api(thread, { token: bia.token })).messages.find((entry) => entry.seq === seq);
      assert.equal(tombstone.deleted, true);
      assert.equal(tombstone.text, '');
      assert.equal((await api(thread + '/messages', { method: 'POST', token: ana.token,
        data: { clientId: original.clientId, text: original.text } })).message.deleted, true);

      const groupPath = 'conversations/' + group.id;
      await openChat(a.page, 'Edições no grupo');
      await openChat(b.page, 'Edições no grupo');
      const compact = await b.app.browserWindow(b.page);
      await compact.evaluate((window) => { window.unmaximize(); window.setSize(760, 570); });
      await b.page.waitForFunction(() => innerWidth < 930);
      await b.page.locator('#chat-file').setInputFiles({
        name: 'anexo-de-teste.txt', mimeType: 'text/plain', buffer: Buffer.from('Arquivo para exclusão'),
      });
      await sendConfirmed(b.page, 'Legenda do anexo');
      await chatRow(a.page, 'Legenda do anexo').getByRole('button', { name: 'Baixar anexo-de-teste.txt' }).waitFor();
      const fileSeq = Number(await chatRow(b.page, 'Legenda do anexo').getAttribute('data-seq'));
      await api(groupPath + '/messages/' + fileSeq, { method: 'DELETE', token: ana.token, data: { version: 0 }, expected: 403 });
      await chatRow(b.page, 'Legenda do anexo').getByRole('button', { name: 'Ações da mensagem' }).click();
      await b.page.locator('#chat-message-edit-action').click();
      await b.page.locator('#chat-message-text').fill('Legenda nova');
      await b.page.getByRole('button', { name: 'Salvar alterações' }).click();
      await chatRow(a.page, 'Legenda nova').getByRole('button', { name: 'Baixar anexo-de-teste.txt' }).waitFor();
      await chatRow(b.page, 'Legenda nova').getByRole('button', { name: 'Ações da mensagem' }).click();
      const menuFits = await b.page.locator('#chat-message-actions').evaluate((menu) => {
        const bounds = menu.getBoundingClientRect();
        return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
      });
      assert(menuFits, 'O menu da mensagem deve caber na janela compacta.');
      await b.page.locator('#chat-message-delete-action').click();
      confirmation = b.page.getByRole('dialog', { name: 'Excluir mensagem' });
      await screenshot(b.page, 'excluir-mensagem');
      await confirmation.getByRole('button', { name: 'Excluir mensagem' }).click();
      await chatRow(a.page, 'Mensagem excluída').waitFor();
      await api(groupPath + '/attachments/' + fileSeq, { token: ana.token, expected: 404 });
      console.log('Edição e exclusão sincronizadas no P2P e no grupo, com permissão por autor e bloqueio do anexo excluído.');
      return;
    }
    const lifecycle = process.env.CALLMONT_QA_P2P_LIFECYCLE;
    if (lifecycle) {
      assert(['animation', 'expiry', 'recovery'].includes(lifecycle));
      await openFriend(a.page, 'Bia Souza');
      await openChat(b.page, 'Ana Lima');
      const id = await a.page.locator('#chat-list button[aria-current="true"]').getAttribute('data-chat');
      const endpoint = 'conversations/' + id;
      const calls = endpoint + '/calls';
      const currentCall = async () => (await api(endpoint, { token: ana.token })).call;
      await a.page.emulateMedia({ reducedMotion: 'reduce' });
      await b.page.emulateMedia({ reducedMotion: lifecycle === 'animation' ? 'no-preference' : 'reduce' });
      if (lifecycle === 'animation') {
        await b.page.evaluate(() => {
          const animate = document.getElementById('chat-ring').animate;
          document.getElementById('chat-ring').animate = function (...args) {
            const animation = animate.apply(this, args);
            animation.pause();
            return animation;
          };
          const start = document.startViewTransition.bind(document);
          document.startViewTransition = (options) => {
            if (!options.types?.some((type) => type === 'call-entry' || type === 'call-exit')) return start(options);
            const stalled = new Promise(() => {});
            return { ready: stalled, updateCallbackDone: stalled, finished: stalled, skipTransition() {} };
          };
        });
      }
      if (lifecycle === 'recovery') {
        await b.page.evaluate(async () => {
          await loadVoiceSdk();
          const RealRoom = Room;
          Room = class extends RealRoom {
            constructor(options) {
              super(options);
              Room = RealRoom;
              this.connect = () => Promise.reject(new Error('Falha simulada na conexão de voz.'));
            }
          };
        });
      }
      await a.page.getByRole('button', { name: 'Ligar', exact: true }).click();
      const incoming = b.page.locator('#chat-ring-accept');
      await incoming.waitFor();
      const first = await currentCall();
      if (lifecycle === 'animation') {
        await incoming.click();
        try {
          await b.page.waitForFunction((id) => callVoice.state()?.callId === id, first.id, { timeout: 10000 });
          await directConnection(first.id, a.page, b.page);
        } catch (error) {
          const states = await Promise.all([a.page, b.page].map((page) => page.evaluate(() => ({
            panel: !document.getElementById('in-call').hidden,
            connected: callVoice.state()?.connected,
            room: room?.state,
            error: document.getElementById('chats-error').textContent,
          }))));
          throw new Error('O aceite dependeu da animação ou a sala não conectou: ' + JSON.stringify(states), { cause: error });
        }
        await b.page.locator('#leave-room').click();
      } else if (lifecycle === 'recovery') {
        await incoming.evaluate((button) => { button.click(); button.click(); });
        await b.page.locator('#chats-error').getByText('Falha simulada na conexão de voz.').waitFor();
        assert.equal((await currentCall())?.id, first.id, 'A falha de mídia não pode encerrar o aceite antes do prazo.');
        await b.page.locator('#chat-call').getByText('Tentar novamente', { exact: true }).click();
        await directConnection(first.id, a.page, b.page);
        await Promise.all([a.page, b.page].map(async (page) => {
          const mic = page.locator('#toggle-mic');
          if (await mic.getAttribute('aria-pressed') === 'true') await mic.click();
        }));
        await Promise.all([a.page, b.page].map((page) => page.waitForFunction(async () => {
          const audio = [...audioElements.values()].find(({ source }) => source === 'microphone');
          const report = await audio?.track.getRTCStatsReport();
          return [...(report?.values() || [])].some((stat) => stat.type === 'inbound-rtp' && stat.packetsReceived > 0);
        })));
      } else {
        await api(calls, { method: 'POST', token: bia.token, data: { action: 'accept', callId: first.id } });
        try { await a.page.waitForFunction(() => callVoice.state()?.connected, null, { timeout: 24000 }); }
        catch (error) {
          const state = await a.page.evaluate(() => ({
            panel: !document.getElementById('in-call').hidden,
            room: room?.state,
            error: document.getElementById('chats-error').textContent,
          }));
          throw new Error('Quem ligou não conectou antes do teste de expiração: ' + JSON.stringify(state), { cause: error });
        }
        assert.deepEqual((await currentCall()).participantIds, [ana.profile.id]);
        const db = new DatabaseSync(database);
        try { db.prepare('UPDATE conversation_calls SET expires_at = 0 WHERE id = ?').run(first.id); }
        finally { db.close(); }
        await api(calls, { method: 'POST', token: ana.token, data: { action: 'presence', callId: first.id, lease: 'previous' }, expected: 409 });
        assert.equal(await currentCall(), null, 'A presença de quem ligou não pode manter uma chamada aceita pela metade.');
      }
      const nextCall = a.page.getByRole('button', { name: 'Ligar', exact: true });
      let previousLease;
      if (lifecycle === 'recovery') {
        const release = failFirstDeparture(id);
        await a.page.locator('#leave-room').click();
        const old = await waitForDepartureRequest(release);
        previousLease = old.lease;
        try { await nextCall.click(); }
        finally { release.release.resolve(); }
      } else await nextCall.click();
      await incoming.click();
      const second = await currentCall();
      assert.notEqual(second.id, first.id);
      await directConnection(second.id, a.page, b.page);
      if (previousLease) {
        await api(calls, { method: 'POST', token: ana.token, data: { action: 'leave', callId: first.id, lease: previousLease } });
        await directConnection(second.id, a.page, b.page);
      }
      let receiver = b;
      if (lifecycle === 'expiry') {
        const stopped = once(b.app.process(), 'exit');
        void b.app.evaluate(() => process.exit(23)).catch(() => {});
        assert.equal((await stopped)[0], 23);
        windows.delete(b.app);
        const db = new DatabaseSync(database);
        try {
          db.prepare('UPDATE conversation_call_members SET expires_at = 0 WHERE call_id = ? AND user_id = ?')
            .run(second.id, bia.profile.id);
        } finally { db.close(); }
        await api(calls, { method: 'POST', token: bia.token, data: { action: 'join', callId: second.id }, expected: 409 });
        await nextCall.waitFor();
        receiver = await launch(demo[1], false);
        await openChat(receiver.page, 'Ana Lima');
        await nextCall.click();
        await receiver.page.locator('#chat-ring-accept').click();
        const third = await currentCall();
        assert.notEqual(third.id, second.id);
        await directConnection(third.id, a.page, receiver.page);
      }
      await a.page.locator('#leave-room').click();
      await receiver.page.getByRole('button', { name: 'Ligar', exact: true }).waitFor();
      assert.equal(await currentCall(), null);
      console.log('P2P validado: nova chamada sem reiniciar após ' + lifecycle + '.');
      return;
    }
    if (process.env.CALLMONT_QA_TRAY === '1') {
      await openFriend(a.page, 'Bia Souza');
      await openChat(b.page, 'Ana Lima');
      await b.page.emulateMedia({ reducedMotion: 'no-preference' });
      const directId = await b.page.locator('#chat-list button[aria-current="true"]').getAttribute('data-chat');
      const receiver = await b.app.browserWindow(b.page);
      await b.app.evaluate(({ Tray }) => {
        const setContextMenu = Tray.prototype.setContextMenu;
        Tray.prototype.setContextMenu = function (menu) {
          globalThis.qaMenu = menu;
          Tray.prototype.setContextMenu = setContextMenu;
          return setContextMenu.call(this, menu);
        };
      });
      await b.page.evaluate(() => window.callmont.setLocale('pt-BR'));
      await receiver.evaluate((window) => window.close());
      assert(await receiver.evaluate((window) => !window.isVisible() && !window.isDestroyed()));
      await b.page.locator('html[data-window-hidden]').waitFor({ state: 'attached' });
      for (const [action, name] of [['decline', 'Recusar'], ['accept', 'Aceitar']]) {
        const popupEvent = b.app.waitForEvent('window', { predicate: (popup) => popup !== b.page });
        await a.page.locator('#chat-call').click();
        const popup = await popupEvent;
        await sound(b.page, 'ring', action === 'decline' ? 1 : 2);
        assert.equal(await b.page.locator('#chat-ring .call-handset').evaluate((icon) =>
          getComputedStyle(icon).animationPlayState), 'paused');
        await popup.getByRole('button', { name, exact: true }).click();
        if (action === 'decline') {
          await a.page.locator('#chat-messages').getByText('Chamada recusada').waitFor();
          assert(await receiver.evaluate((window) => !window.isVisible()));
        }
      }
      const direct = (await api('conversations/' + directId, { token: ana.token })).call;
      await directConnection(direct.id, a.page, b.page);
      await b.page.locator('html[data-window-hidden]').waitFor({ state: 'detached' });
      await receiver.evaluate((window) => window.close());
      assert(await receiver.evaluate((window) => !window.isVisible()));
      await send(a.page, 'Sincronizado com a janela na bandeja');
      await b.app.evaluate(() => globalThis.qaMenu.getMenuItemById('open-callmont').click());
      assert(await receiver.evaluate((window) => window.isVisible()));
      await chatRow(b.page, 'Sincronizado com a janela na bandeja').waitFor();
      await directConnection(direct.id, a.page, b.page);
      await b.page.locator('#leave-room').click();
      await b.page.waitForFunction(() => !callVoice.leaving());
      await a.page.locator('#in-call').waitFor({ state: 'hidden' });

      await api('conversations/groups', { method: 'POST', token: ana.token,
        data: { name: 'Grupo da bandeja', memberIds: [bia.profile.id] } });
      await openChat(a.page, 'Grupo da bandeja');
      await openChat(b.page, 'Grupo da bandeja');
      await a.page.locator('#chat-call').click();
      await b.page.locator('#chat-ring-accept').click();
      await participants(2, a.page, b.page);
      await b.page.waitForFunction(() => callVoice.state()?.connected);
      const group = (await api('conversations', { token: ana.token })).conversations.find(({ name }) => name === 'Grupo da bandeja');
      const exited = once(b.app.process(), 'exit');
      await b.app.evaluate(() => { setTimeout(() => globalThis.qaMenu.getMenuItemById('quit-callmont').click(), 0); });
      const [code] = await exited;
      assert.equal(code, 0);
      windows.delete(b.app);
      await participants(1, a.page);
      const remaining = (await api('conversations/' + group.id, { token: ana.token })).call;
      assert.equal(remaining.id, group.call.id);
      assert.deepEqual(remaining.participantIds, [ana.profile.id]);
      console.log('Bandeja validada com dois perfis, aviso, recusa, aceite, sincronização, restauração e saída em grupo.');
      return;
    }
    if (process.env.CALLMONT_QA_CHAT_ATTACHMENTS === '1') {
      await openFriend(a.page, 'Bia Souza');
      await openChat(b.page, 'Ana Lima');
      const id = await a.page.locator('#chat-list button[aria-current="true"]').getAttribute('data-chat');
      const group = { name: 'Anexos em grupo', memberIds: [bia.profile.id, cris.profile.id] };
      await api('conversations/groups', { method: 'POST', token: ana.token, data: group });
      await verifyChatAttachments(a, b, { memberToken: ana.token, outsideToken: outsider.token }, id, group);
      const c = await launch(demo[2]);
      await openChat(a.page, group.name);
      await openChat(c.page, group.name);
      await a.page.locator('#chat-file').setInputFiles({ name: 'lista.txt', mimeType: 'text/plain', buffer: Buffer.from('Anexo do grupo') });
      await sendConfirmed(a.page, 'Arquivo do grupo 📎');
      for (const client of [b, c]) {
        await client.page.locator('#chat-messages').getByRole('button', { name: 'Baixar lista.txt' }).waitFor();
        await chatRow(client.page, 'Arquivo do grupo 📎').waitFor();
      }
      console.log('Emojis, reenvio, miniaturas, zoom, download, encaminhamento e anexos em grupo validados.');
      return;
    }
    if (process.env.CALLMONT_QA_CHAT_LATENCY === '1') {
      await openFriend(a.page, 'Bia Souza');
      await openChat(b.page, 'Ana Lima');
      const samples = [];
      for (let n = 1; n <= 3; n++) {
        messageLatency = { profileStarted: Promise.withResolvers() };
        const text = 'Medição de envio ' + n;
        await a.page.locator('#chat-input').fill(text);
        const profileWrite = a.page.evaluate(() => account('profile', { name: 'Ana Lima' }));
        void profileWrite.catch(() => {});
        await Promise.race([messageLatency.profileStarted.promise, delay(5000, undefined, { ref: false }).then(() => {
          throw new Error('A edição de perfil não chegou ao serviço de testes.');
        })]);
        const start = performance.now();
        const arrival = [a.page, b.page].map(async (page) => {
          await page.locator('#chat-messages').getByText(text, { exact: true }).waitFor();
          return Math.round(performance.now() - start);
        });
        await a.page.locator('#chat-input').press('Enter');
        const [sender, receiver] = await Promise.all(arrival);
        await profileWrite;
        samples.push({ sender, receiver });
      }
      console.log('Chat (ms): ' + JSON.stringify(samples));
      await screenshot(a.page, 'envio-e-avatares');
      return;
    }
    const benchmark = process.env.CALLMONT_QA_SHARE;
    const windowAudio = process.env.CALLMONT_QA_WINDOW_AUDIO === '1';
    if (benchmark || windowAudio) {
      if (benchmark) assert(['baseline', 'synthetic', 'windows'].includes(benchmark));
      await openFriend(a.page, 'Bia Souza');
      await openChat(b.page, 'Ana Lima');
      await a.page.locator('#chat-call').click();
      await b.page.locator('#chat-ring-accept').click();
      await participants(2, a.page, b.page);
      if (windowAudio) await checkNativeWindowAudio(a, b);
      else await shareQuality({ sender: a, receiver: b, mode: benchmark });
      await a.page.locator('#leave-room').click();
      await a.page.locator('#voice-controls').waitFor({ state: 'hidden' });
      return;
    }
    let c = await launch(demo[2]);
    await openFriend(a.page, 'Bia Souza');
    await send(a.page, 'Oi, Bia! Vamos conversar à noite?');
    await b.page.locator('#chats-badge').getByText('1', { exact: true }).waitFor();
    await b.page.locator('#nav-chats').click();
    const directContact = b.page.locator('#chat-list').getByRole('button', { name: /Ana Lima/ });
    assert(await directContact.evaluate((button) => {
      button.click();
      return button.isConnected && button.getAttribute('aria-current') === 'true';
    }), 'A seleção deve manter o botão montado para que seu destaque possa animar.');
    await b.page.locator('#chat-messages').getByText('Oi, Bia! Vamos conversar à noite?').waitFor();
    failSend = true;
    await send(b.page, 'Sim, vou estar por aqui.');
    await b.page.getByRole('button', { name: 'Tentar novamente' }).click();
    await a.page.locator('#chat-messages').getByText('Sim, vou estar por aqui.').waitFor();
    assert.equal(await a.page.locator('#chat-messages').getByText('Sim, vou estar por aqui.').count(), 1);
    await messageAvatar(b.page, 'Oi, Bia! Vamos conversar à noite?', ana.profile.photo);
    await messageAvatar(a.page, 'Oi, Bia! Vamos conversar à noite?', ana.profile.photo);
    await messageAvatar(a.page, 'Sim, vou estar por aqui.', bia.profile.photo);
    const historyId = await directContact.getAttribute('data-chat');
    await openFriend(a.page, 'Cris Santos');
    await openChat(a.page, 'Bia Souza');
    const gap = { pathname: '/v1/conversations/' + historyId, release: Promise.withResolvers() };
    historyGate = gap;
    try {
      await api('conversations/' + historyId + '/messages', { method: 'POST', token: bia.token,
        data: { clientId: randomUUID(), text: 'Mensagem anterior ainda por sincronizar' } });
      gap.posts = Promise.withResolvers();
      await send(a.page, 'Primeiro envio rápido');
      await send(a.page, 'Segundo envio rápido');
      await messageAvatar(a.page, 'Segundo envio rápido', ana.profile.photo, undefined, '#chat-outbox');
      await openFriend(a.page, 'Cris Santos');
      gap.posts.resolve();
      await a.page.locator('#chat-list').getByText('Segundo envio rápido', { exact: true }).waitFor();
      await openChat(a.page, 'Bia Souza');
      await messageAvatar(a.page, 'Segundo envio rápido', ana.profile.photo);
      assert.equal(await chatRow(a.page, 'Mensagem anterior ainda por sincronizar').count(), 0);
    } finally {
      historyGate = undefined;
      gap.posts?.resolve();
      gap.release.resolve();
    }
    await chatRow(a.page, 'Mensagem anterior ainda por sincronizar').waitFor();
    const sequence = await a.page.locator('#chat-messages .chat-body').allTextContents();
    assert.deepEqual(sequence.slice(-3), ['Mensagem anterior ainda por sincronizar', 'Primeiro envio rápido', 'Segundo envio rápido']);
    await messageAvatar(b.page, 'Segundo envio rápido', ana.profile.photo);
    await screenshot(a.page, 'chat-individual');
    await a.page.locator('#chat-call').click();
    await b.page.locator('#chat-ring-name').getByText('Ana Lima', { exact: true }).waitFor();
    await a.page.locator('#chat-call-state').getByText(/Ligando para Bia Souza/).waitFor();
    await screenshot(a.page, 'ligando-individual');
    await screenshot(b.page, 'chamada-individual-recebida');
    await sound(a.page, 'ring');
    await sound(b.page, 'ring');
    await a.page.locator('#chat-call-cancel').click();
    await b.page.locator('#chat-messages').getByText('Chamada cancelada').waitFor();
    await b.page.locator('#chat-ring').waitFor({ state: 'hidden' });
    await soundStopped(a.page, 'ring');
    await soundStopped(b.page, 'ring');
    await a.page.locator('#chat-call').click();
    await b.page.locator('#chat-ring-decline').waitFor();
    await sound(a.page, 'ring', 2);
    await sound(b.page, 'ring', 2);
    const directDecline = await observeCallExit(b.page, '#chat-ring');
    await b.page.locator('#chat-ring-decline').click();
    await directDecline.started;
    await a.page.locator('#chat-messages').getByText('Chamada recusada').waitFor();
    await soundStopped(a.page, 'ring');
    assert.equal(await a.page.evaluate(() => window.qaCallSounds.has('connect')), false);
    const directId = await directContact.getAttribute('data-chat');
    for (let n = 1; n <= 10; n++) {
      await api('conversations/' + directId + '/messages', {
        method: 'POST', token: ana.token,
        data: { clientId: randomUUID(), text: `Histórico de teste ${n}\n` + 'Mensagem para verificar a rolagem.\n'.repeat(4) },
      });
    }
    const scroll = a.page.locator('#chat-scroll');
    await scroll.getByText(/Histórico de teste 10/).waitFor();
    const readingPosition = await scroll.evaluate((history) => {
      history.scrollTop = 140;
      return history.scrollTop;
    });
    assert(readingPosition > 0);
    const mic = a.page.locator('#account-dock #toggle-mic');
    const receiverSilence = b.page.locator('#account-dock #toggle-call-silence');
    await mic.press('Space');
    assert.equal(await mic.getAttribute('aria-pressed'), 'true');
    await sound(a.page, 'mic-mute');
    assert.deepEqual(await microphoneSounds(a.page), [1, 0]);
    await receiverSilence.click();
    assert.equal(await receiverSilence.getAttribute('aria-pressed'), 'true');
    await sound(b.page, 'mic-mute');
    if (process.env.CALLMONT_QA_WINDOW_AUDIO !== '1') {
      await b.page.locator('#microphone-options-trigger').click();
      await b.page.getByRole('switch', { name: 'Supressão de ruído' }).click();
      assert.equal(await b.page.locator('#toggle-noise-suppression').getAttribute('aria-checked'), 'false');
      await b.page.keyboard.press('Escape');
      await b.page.locator('#microphone-options').waitFor({ state: 'hidden' });
    }
    const original = await b.app.browserWindow(b.page);
    await original.evaluate((window) => window.minimize());
    await a.page.locator('#chat-input').fill('Rascunho durante a chamada');
    alertFailure = { pathname: '/v1/conversations/' + directId, attempts: 0 };
    const popupEvent = b.app.waitForEvent('window', { predicate: (window) => window !== b.page });
    await a.page.locator('#chat-call').click();
    const popup = await popupEvent;
    await popup.locator('#caller-name').getByText('Ana Lima', { exact: true }).waitFor();
    assert.equal(alertFailure.attempts, 2);
    assert.equal(b.app.windows().filter((window) => window !== b.page).length, 1);
    alertFailure = undefined;
    assert.equal(await popup.locator('#caller-handle').innerText(), '@analima');
    await b.page.evaluate(() => locale.select('fr-FR'));
    await popup.getByRole('button', { name: 'Accepter', exact: true }).waitFor();
    assert.equal(await popup.locator('html').getAttribute('lang'), 'fr-FR');
    assert.equal(await popup.locator('#caller-name').textContent(), 'Ana Lima');
    await b.page.evaluate(() => locale.select('pt-BR'));
    await popup.getByRole('button', { name: 'Aceitar', exact: true }).waitFor();
    assert(await popup.locator('#caller-photo img').count());
    assert(await original.evaluate((window) => window.isMinimized()));
    await sound(b.page, 'ring', 3);
    const floating = await b.app.browserWindow(popup);
    assert(await floating.evaluate((window) => window.isAlwaysOnTop()));
    assert.deepEqual(await popup.locator('#alert').evaluate((panel) => ({
      background: getComputedStyle(document.body).backgroundColor,
      corners: getComputedStyle(panel).borderRadius,
      border: getComputedStyle(panel).borderTopWidth,
    })), { background: 'rgba(0, 0, 0, 0)', corners: '16px', border: '0px' });
    await popup.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await popup.locator('#alert').evaluate((panel) => getComputedStyle(panel).animationName), 'none');
    await screenshot(popup, 'chamada-recebida');
    await popup.emulateMedia({ reducedMotion: 'no-preference' });
    const directPopupExit = await observeCallExit(popup, '#alert');
    await b.page.emulateMedia({ reducedMotion: 'reduce' });
    const { call: incomingDirect } = await api('conversations/' + directId, { token: bia.token });
    await popup.locator('#accept').click();
    await directPopupExit.started;
    await directConnection(incomingDirect.id, a.page, b.page);
    assert.equal(await b.page.locator('#chat-name').textContent(), 'Ana Lima');
    for (const [page, name] of [[a.page, 'Bia Souza'], [b.page, 'Ana Lima']]) {
      await page.locator('#account-dock #call-status b').getByText('Voz conectada', { exact: true }).waitFor();
      assert.equal(await page.locator('#voice-destination').textContent(), name);
    }
    await a.page.evaluate(() => room.emit(RoomEvent.Reconnecting));
    await a.page.locator('#call-status b').getByText('Reconectando…', { exact: true }).waitFor();
    await a.page.evaluate(() => room.emit(RoomEvent.Reconnected));
    await a.page.locator('#call-status b').getByText('Voz conectada', { exact: true }).waitFor();
    await b.page.emulateMedia({ reducedMotion: 'no-preference' });
    await Promise.all([sound(a.page, 'connect'), sound(b.page, 'connect'), soundStopped(a.page, 'ring'), soundStopped(b.page, 'ring')]);
    assert.equal(await scroll.evaluate((history) => history.scrollTop), readingPosition);
    await screenshot(a.page, 'chamada-p2p-ativa');
    const anaPortrait = '#participants [data-participant="' + ana.profile.id + '"]';
    await b.page.locator(anaPortrait + ' .avatar img').waitFor();
    assert.equal(await b.page.locator(anaPortrait + ' .avatar img').getAttribute('src'), ana.profile.photo);
    await b.page.locator('#chat-list .chat-contact[aria-current="true"] .avatar img').waitFor();
    assert.equal(await b.page.locator('#participants .creator-crown').count(), 0);
    for (const page of [a.page, b.page]) {
      await page.waitForFunction(() => room?.state === 'connected' &&
        !document.getElementById('toggle-call-silence').disabled);
      assert.equal(await page.evaluate(() => Boolean(room.localParticipant.getTrackPublication('microphone'))), false);
    }
    await mic.click();
    await b.page.waitForFunction(() => [...audioElements.values()].some(({ media, source }) =>
      source === 'microphone' && media.volume === 0));
    await sound(a.page, 'mic-unmute');
    assert.deepEqual(await microphoneSounds(a.page), [1, 1]);
    assert.deepEqual(await microphoneSounds(b.page), [1, 0]);
    await receiverSilence.click();
    await sound(b.page, 'mic-unmute');
    if (process.env.CALLMONT_QA_WINDOW_AUDIO !== '1') await waitForNoiseSuppression(b.page, false);
    assert.equal(await original.evaluate((window) => window.isMinimized()), false);
    assert.match(a.page.url(), /social.html$/);
    assert.equal(await a.page.locator('#chat-input').inputValue(), 'Rascunho durante a chamada');
    await a.page.locator('#account-dock #toggle-mic').waitFor();
    assert.deepEqual(await a.page.locator('#voice-controls button:visible').evaluateAll((buttons) =>
      buttons.map((button) => button.id)), ['share-screen']);
    await a.page.locator('.call-panel-actions #leave-room').waitFor();
    await screenshot(a.page, 'chamada-individual');
    const muteAll = a.page.locator('#toggle-call-silence');
    await a.page.waitForFunction(() => room.localParticipant.isMicrophoneEnabled &&
      !document.getElementById('toggle-call-silence').disabled &&
      [...audioElements.values()].some(({ source }) => source === 'microphone'));
    await Promise.all([a.page, b.page].map((page) => page.waitForFunction(async () => {
      const audio = [...audioElements.values()].find(({ source }) => source === 'microphone');
      if (!audio || audio.media.paused || audio.media.volume === 0) return false;
      const stats = await audio.track.getRTCStatsReport();
      return stats && [...stats.values()].some(({ type, packetsReceived }) => type === 'inbound-rtp' && packetsReceived > 0);
    }, undefined, { polling: 200 })));
    if (process.env.CALLMONT_QA_WINDOW_AUDIO !== '1') {
      await waitForNoiseSuppression(a.page, true);
      const microphoneSid = await a.page.evaluate(() => room.localParticipant.getTrackPublication('microphone').trackSid);
      await a.page.locator('#microphone-options-trigger').press('Enter');
      await a.page.locator('#microphone-options:popover-open').waitFor();
      await a.page.getByRole('switch', { name: 'Supressão de ruído' }).press('Space');
      await waitForNoiseSuppression(a.page, false);
      await a.page.keyboard.press('Escape');
      await a.page.locator('#microphone-options').waitFor({ state: 'hidden' });
      assert.equal(await a.page.evaluate(() => room.localParticipant.getTrackPublication('microphone').trackSid), microphoneSid);
      await b.page.waitForFunction(() => room.remoteParticipants.values().next().value.isMicrophoneEnabled);
    }
    const biaAudio = a.page.getByRole('button', { name: 'Ajustar áudio de Bia Souza' });
    const participantAudio = a.page.locator('#participant-audio');
    assert.equal(await a.page.locator('#participants input[type="range"]').count(), 0);
    assert.equal(await participantAudio.isVisible(), false);
    await biaAudio.press('Enter');
    await participantAudio.waitFor();
    const volume = a.page.getByRole('slider', { name: 'Volume da voz' });
    await volume.fill('35');
    const waitForBiaVolume = (expected) => a.page.waitForFunction(({ identity, value }) =>
      [...audioElements.values()].some(({ participant, source, media }) =>
        participant.identity === identity && source === 'microphone' &&
        Math.abs(media.volume - value) < .001), { identity: bia.profile.id, value: expected });
    await waitForBiaVolume(.35);
    await a.page.locator('#participant-mute').click();
    await waitForBiaVolume(0);
    assert.equal(await a.page.locator('#participant-mute').getAttribute('aria-pressed'), 'true');
    assert.equal(await a.page.locator('#participant-mute').innerText(), 'Reativar voz');
    assert(await a.page.evaluate((identity) => room.remoteParticipants.get(identity).isMicrophoneEnabled, bia.profile.id));
    await screenshot(a.page, 'audio-individual');
    await a.page.locator('#participant-mute').click();
    await waitForBiaVolume(.35);
    await a.page.keyboard.press('Escape');
    await participantAudio.waitFor({ state: 'hidden' });
    await a.page.keyboard.press('Control+Shift+KeyO');
    await waitForBiaVolume(0);
    await sound(a.page, 'mic-mute', 2);
    assert(await a.page.evaluate(() => room.localParticipant.isMicrophoneEnabled));
    await a.page.keyboard.press('Control+Shift+KeyO');
    await waitForBiaVolume(.35);
    await sound(a.page, 'mic-unmute', 2);
    const waitForAnaMicrophone = (enabled) => b.page.waitForFunction(({ id, value }) =>
      room?.remoteParticipants.get(id)?.isMicrophoneEnabled === value, { id: ana.profile.id, value: enabled });
    let expectedCues = 2;
    for (const toggle of [() => mic.click(), () => a.page.keyboard.press('Control+Shift+KeyM')]) {
      expectedCues++;
      await toggle();
      await waitForAnaMicrophone(false);
      await sound(a.page, 'mic-mute', expectedCues);
      assert.deepEqual(await microphoneSounds(a.page), [expectedCues, expectedCues - 1]);
      await toggle();
      await waitForAnaMicrophone(true);
      await sound(a.page, 'mic-unmute', expectedCues);
      assert.deepEqual(await microphoneSounds(a.page), [expectedCues, expectedCues]);
      assert.deepEqual(await microphoneSounds(b.page), [1, 1]);
    }
    const previousCues = await a.page.evaluate(() => {
      const outputToggle = document.getElementById('toggle-output-audio');
      const previous = window.qaControlSoundOrder.length;
      for (let i = 0; i < 6; i++) outputToggle.click();
      return previous;
    });
    await a.page.waitForFunction((count) => window.qaControlSoundOrder.length >= count, previousCues + 6);
    assert.deepEqual(await a.page.evaluate((offset) => window.qaControlSoundOrder.slice(offset), previousCues),
      ['mic-mute', 'mic-unmute', 'mic-mute', 'mic-unmute', 'mic-mute', 'mic-unmute']);
    await a.page.evaluate(() => { window.qaRoomBeforeLanguageChange = room; });
    await a.page.locator('#nav-settings').click();
    await a.page.locator('#settings-nav-language').click();
    await a.page.locator('[data-language="en-US"]').click();
    assert.equal(await a.page.locator('#page-title').textContent(), 'Settings');
    assert(await a.page.evaluate(() => room === window.qaRoomBeforeLanguageChange &&
      room.state === 'connected' && room.localParticipant.isMicrophoneEnabled));
    await a.page.locator('#call-status b').getByText('Voice connected', { exact: true }).waitFor();
    assert.equal(await a.page.locator('#voice-destination').textContent(), 'Bia Souza');
    await screenshot(a.page, 'voz-conectada-configuracoes');
    await a.page.getByRole('button', { name: 'Return to call' }).click();
    await a.page.locator('#in-call').waitFor();
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'chat-name');
    assert.equal(await a.page.locator('#chat-input').inputValue(), 'Rascunho durante a chamada');
    await a.page.locator('#nav-settings').click();
    await a.page.locator('#settings-nav-language').click();
    await a.page.locator('[data-language="pt-BR"]').click();
    await a.page.locator('#settings-nav-audio').click();
    await a.page.locator('#mic-sensitivity').fill('65');
    await a.page.waitForFunction(() => {
      const publication = room.localParticipant.getTrackPublication('microphone');
      const track = publication.audioTrack;
      const processor = track.getProcessor();
      return processor && Math.abs(processor.gain.gain.value - .65) < .01 &&
        track.sender.track.id === processor.processedTrack.id;
    });
    const audioDevices = await a.page.locator('#microphone option').evaluateAll((options) =>
      options.map(({ value }) => value));
    if (audioDevices.length > 1 && process.env.CALLMONT_QA_WINDOW_AUDIO !== '1') {
      await a.page.locator('#microphone').selectOption(audioDevices[1]);
      await a.page.waitForFunction((id) => {
        const track = room.localParticipant.getTrackPublication('microphone').audioTrack;
        return track.getSourceTrackSettings().deviceId === id && track.sender.track.id === track.getProcessor().processedTrack.id;
      }, audioDevices[1]);
      await a.page.locator('#microphone').selectOption('default');
      await a.page.waitForFunction(() => localStorage.getItem('telemont.microphone') === 'default');
    }
    const outputs = await a.page.locator('#speakers option').evaluateAll((options) =>
      options.map(({ value }) => value));
    if (outputs.length > 1) {
      await a.page.locator('#speakers').selectOption(outputs[1]);
      await a.page.waitForFunction((id) => [...audioElements.values()].every(({ media }) => media.sinkId === id), outputs[1]);
      await a.page.locator('#speakers').selectOption('default');
      await a.page.waitForFunction(() => localStorage.getItem('telemont.speakers') === 'default');
    }
    await a.page.locator('#mic-sensitivity').fill('100');
    await a.page.locator('#close-settings').click();
    await a.page.locator('#chat-thread').waitFor();
    await biaAudio.press('Enter');
    await volume.fill('100');
    await a.page.keyboard.press('Escape');
    await participantAudio.waitFor({ state: 'hidden' });
    const soundsBeforeSilencing = await microphoneSounds(a.page);
    await muteAll.press('Space');
    await b.page.waitForFunction(() => !room.remoteParticipants.values().next().value.isMicrophoneEnabled);
    assert.equal(await muteAll.getAttribute('aria-pressed'), 'true');
    await sound(a.page, 'mic-mute', soundsBeforeSilencing[0] + 1);
    assert(await a.page.locator('#toggle-mic').isDisabled());
    assert(await a.page.evaluate(async () => {
      await room.startAudio();
      return [...audioElements.values()].every(({ media }) => media.volume === 0);
    }));
    await muteAll.click();
    await b.page.waitForFunction(() => room.remoteParticipants.values().next().value.isMicrophoneEnabled);
    await a.page.waitForFunction(() => [...audioElements.values()].some(({ media }) => media.volume > 0));
    await sound(a.page, 'mic-unmute', soundsBeforeSilencing[1] + 1);
    assert.deepEqual(await microphoneSounds(a.page), soundsBeforeSilencing.map((count) => count + 1));
    await a.page.locator('#toggle-mic').click();
    await muteAll.click();
    await muteAll.click();
    assert.equal(await a.page.evaluate(() => room.localParticipant.isMicrophoneEnabled), false);
    const directReturn = await observeCallTransition(a.page, 'call-exit');
    const directDeparture = failFirstDeparture(directId);
    await a.page.locator('#leave-room').click();
    await waitForDepartureRequest(directDeparture);
    assertCallReturn(await directReturn.state, 'Bia Souza', 'call-panel-in');
    await a.page.locator('#chat-call').click();
    await a.page.locator('#toast').getByText('Aguarde a saída da chamada anterior.').waitFor();
    directDeparture.release.resolve();
    await a.page.locator('#chat-messages').getByText('Chamada encerrada').waitFor();
    await b.page.locator('#voice-controls').waitFor({ state: 'hidden', timeout: 18000 });
    await Promise.all([a.page, b.page].map((page) => page.locator('#voice-dock').waitFor({ state: 'hidden' })));
    await Promise.all([sound(a.page, 'disconnect'), sound(b.page, 'disconnect')]);
    await b.page.locator('#chat-ring-accept').waitFor();
    const nextDirect = await api('conversations/' + directId, { token: ana.token });
    await b.page.locator('#chat-ring-accept').click();
    assert.notEqual(nextDirect.call.id, incomingDirect.id);
    await directConnection(nextDirect.call.id, a.page, b.page);
    assert.deepEqual(directDeparture.attempts, [directDeparture.attempts[0], directDeparture.attempts[0]]);
    leaveGate = undefined;
    await a.page.emulateMedia({ reducedMotion: 'reduce' });
    await a.page.locator('#leave-room').click();
    await a.page.locator('#in-call').waitFor({ state: 'hidden' });
    await b.page.locator('#in-call').waitFor({ state: 'hidden' });
    await a.page.waitForFunction(() => !callVoice.leaving());
    await a.page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await a.page.locator('#chat-input').inputValue(), 'Rascunho durante a chamada');
    assert.equal(await mic.getAttribute('aria-pressed'), 'true');
    await mic.click();
    assert.equal(await mic.getAttribute('aria-pressed'), 'false');

    await a.page.locator('#new-group').click();
    await a.page.locator('#group-name').fill('Amigos');
    await a.page.getByRole('checkbox', { name: /Bia Souza/ }).check();
    await a.page.getByRole('checkbox', { name: /Cris Santos/ }).check();
    const imageFile = path.join(root, 'app', 'icon.png');
    await a.page.locator('#group-image-file').setInputFiles(imageFile);
    await a.page.locator('#group-image-preview img').waitFor();
    await a.page.locator('#group-save').click();
    await a.page.locator('#chat-avatar img').waitFor();
    await openChat(b.page, 'Amigos');
    await a.page.locator('#chat-group').click();
    await a.page.locator('#group-members .creator-crown').waitFor();
    await a.page.locator('#group-name').fill('Amigos da noite');
    await a.page.getByRole('checkbox', { name: 'Admin do grupo para @biasouza' }).check();
    await a.page.locator('#group-save').click();
    await b.page.locator('#chat-name').getByText('Amigos da noite').waitFor();
    await b.page.locator('#chat-group').click();
    await b.page.getByRole('button', { name: 'Alterar imagem do grupo' }).waitFor();
    await b.page.getByRole('button', { name: 'Remover imagem' }).click();
    await b.page.getByRole('button', { name: 'Salvar imagem' }).click();
    await a.page.locator('#chat-avatar img').waitFor({ state: 'hidden' });
    await b.page.locator('#group-dialog').waitFor({ state: 'hidden' });
    await b.page.locator('#chat-group').click();
    await b.page.locator('#group-image-file').setInputFiles(imageFile);
    await b.page.locator('#group-image-preview img').waitFor();
    await b.page.getByRole('button', { name: 'Salvar imagem' }).click();
    await a.page.locator('#chat-avatar img').waitFor();
    await a.page.locator('#chat-list .chat-contact[aria-current="true"] .avatar img').waitFor();
    await openChat(c.page, 'Amigos da noite');
    await c.page.locator('#chat-group').click();
    assert.equal(await c.page.locator('#group-image-field').isVisible(), false);
    await c.page.locator('#group-members .creator-crown').waitFor();
    await c.page.locator('#group-close').click();
    await send(a.page, 'Agora temos um lugar para conversar sempre.');
    await c.page.locator('#chat-list').getByRole('button', { name: /Amigos da noite/ })
      .getByText('Agora temos um lugar para conversar sempre.').waitFor();
    await send(b.page, 'Mensagem de Bia no grupo');
    await send(c.page, 'Mensagem de Cris no grupo');
    await messageAvatar(c.page, 'Agora temos um lugar para conversar sempre.', ana.profile.photo);
    await messageAvatar(a.page, 'Mensagem de Bia no grupo', bia.profile.photo);
    await messageAvatar(a.page, 'Mensagem de Cris no grupo', null, 'CS');
    await chatRow(a.page, 'Mensagem de Bia no grupo').locator('.chat-message-avatar img')
      .evaluate((image) => image.dispatchEvent(new Event('error')));
    await chatRow(a.page, 'Mensagem de Bia no grupo').locator('.chat-message-avatar').getByText('BS', { exact: true }).waitFor();
    const listing = await api('conversations', { token: ana.token });
    const group = listing.conversations.find((entry) => entry.kind === 'group');
    await api('conversations/' + group.id, { token: outsider.token, expected: 404 });
    await api('conversations/' + group.id + '/calls', { token: outsider.token, method: 'POST', data: { action: 'start' }, expected: 404 });
    await screenshot(a.page, 'chat-grupo');
    await c.page.locator('#nav-friends').click();
    const p2pRings = await a.page.evaluate(() => window.qaCallSounds.get('ring').count);
    const groupPopupEvent = b.app.waitForEvent('window', { predicate: (window) => window !== b.page });
    await a.page.locator('#chat-call').click();
    await a.page.locator('#in-call').waitFor();
    await sound(a.page, 'ring', p2pRings + 1);
    await soundStopped(a.page, 'ring');
    const groupPopup = await groupPopupEvent;
    await groupPopup.locator('#caller-name').getByText('Ana Lima', { exact: true }).waitFor();
    await groupPopup.locator('#caller-group').getByText('Amigos da noite', { exact: true }).waitFor();
    await c.page.locator('#chat-ring-name').getByText('Ana Lima', { exact: true }).waitFor();
    await c.page.locator('#chat-ring-detail').getByText(/Amigos da noite/).waitFor();
    await sound(c.page, 'ring');
    assert.equal(await c.page.evaluate(() => window.qaCallSounds.get('ring').element.loop), false);
    await screenshot(groupPopup, 'chamada-grupo-no-windows');
    await screenshot(c.page, 'chamada-grupo-recebida');
    const groupPopupExit = await observeCallExit(groupPopup, '#alert');
    const groupBannerExit = await observeCallExit(b.page, '#chat-ring');
    await groupPopup.locator('#decline').click();
    await Promise.all([groupPopupExit.started, groupBannerExit.started]);
    await b.page.locator('#chat-ring').waitFor({ state: 'hidden' });
    await b.page.getByRole('button', { name: 'Entrar na chamada' }).click();
    await participants(2, a.page, b.page);
    const groupAccept = await observeCallExit(c.page, '#chat-ring');
    const groupEntry = await observeCallTransition(c.page);
    await c.page.locator('#chat-ring-accept').click();
    await groupAccept.started;
    assertCallEntry(await groupEntry.state, 'Amigos da noite', 'call-workspace-in');
    await participants(3, a.page, b.page, c.page);
    await sound(c.page, 'connect');
    await c.page.locator('#call-status b').getByText('Voz conectada', { exact: true }).waitFor();
    assert.equal(await c.page.locator('#voice-destination').textContent(), 'Amigos da noite');
    await c.page.locator(anaPortrait + ' .creator-crown').waitFor();
    assert.equal(await c.page.locator('#participants .creator-crown').count(), 1);
    const groupPhoto = await a.page.locator('#chat-avatar img').getAttribute('src');
    await api('profile', { method: 'PATCH', token: cris.token, data: { name: 'Cris Santos', photo: groupPhoto } });
    await a.page.locator('#participants [data-participant="' + cris.profile.id + '"] .avatar img').waitFor();
    await c.page.locator('#chat-messages').getByText('Agora temos um lugar para conversar sempre.').waitFor();
    await screenshot(a.page, 'chamada-grupo');
    await compactWindow(c);
    await c.page.getByRole('button', { name: 'Ajustar áudio de Ana Lima' }).click();
    assert.equal(await c.page.locator('#participant-audio-name').innerText(), 'Ana Lima');
    await c.page.getByRole('button', { name: 'Ajustar áudio de Bia Souza' }).click();
    assert.equal(await c.page.locator('#participant-audio-name').innerText(), 'Bia Souza');
    assert(await c.page.locator('#participant-audio:popover-open').evaluate((panel) => {
      const bounds = panel.getBoundingClientRect();
      return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    }));
    await c.page.keyboard.press('Escape');
    await c.page.locator('#participant-audio').waitFor({ state: 'hidden' });
    await c.page.locator('#microphone-options-trigger').click();
    assert(await c.page.locator('#microphone-options:popover-open').evaluate((panel) => {
      const bounds = panel.getBoundingClientRect();
      return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    }));
    await screenshot(c.page, 'audio-do-perfil-760');
    await c.page.keyboard.press('Escape');
    await c.page.locator('#microphone-options').waitFor({ state: 'hidden' });
    if (process.env.CALLMONT_QA_WINDOW_AUDIO !== '1') {
      await waitForNoiseSuppression(a.page, false);
      await a.page.locator('#toggle-mic').click();
      assert.equal(await a.page.locator('#toggle-mic').getAttribute('aria-pressed'), 'true');
      await a.page.locator('#microphone-options-trigger').click();
      await a.page.getByRole('switch', { name: 'Supressão de ruído' }).click();
      assert.equal(await a.page.locator('#toggle-noise-suppression').getAttribute('aria-checked'), 'true');
      await a.page.keyboard.press('Escape');
      await a.page.locator('#microphone-options').waitFor({ state: 'hidden' });
      assert.equal(await a.page.evaluate(() => room.localParticipant.isMicrophoneEnabled), false);
      await a.page.locator('#toggle-mic').click();
      await waitForNoiseSuppression(a.page, true);
    }
    await b.page.locator('#toggle-call-silence').click();
    await shareTestScreen(a);
    const cuesBeforeSharing = await microphoneSounds(a.page);
    await mic.click();
    await waitForAnaMicrophone(false);
    await mic.click();
    await waitForAnaMicrophone(true);
    assert.deepEqual(await microphoneSounds(a.page), cuesBeforeSharing);
    await b.page.waitForFunction(() => document.getElementById('screen-video').videoWidth > 0);
    await c.page.waitForFunction(() => document.getElementById('screen-video').videoWidth > 0);
    await sound(c.page, 'screen-share');
    assert.equal(await a.page.evaluate(() => window.qaCallSounds.has('screen-share')), false);
    assert.equal(await b.page.evaluate(() => window.qaCallSounds.has('screen-share')), false);
    await a.page.locator('#nav-settings').click();
    await a.page.locator('#settings-nav-audio').click();
    await a.page.locator('#test-microphone').click();
    await a.page.locator('#mic-test-note').getByText('O retorno de voz está pausado durante o compartilhamento do áudio do sistema.').waitFor();
    assert(await a.page.locator('#mic-test-playback').evaluate((audio) => audio.paused && !audio.srcObject));
    await a.page.locator('#nav-chats').click();
    await b.page.waitForFunction(async () => {
      const audio = [...audioElements.values()].find(({ source }) => source === 'screen_share_audio');
      const report = await audio?.track.getRTCStatsReport();
      return [...(report?.values() || [])].some((stat) => stat.type === 'inbound-rtp' && stat.packetsReceived > 0);
    });
    assert(await b.page.evaluate(() => [...audioElements.values()].every(({ media }) => media.volume === 0)));
    await b.page.locator('#screen-volume').fill('35');
    assert(await b.page.evaluate(() => [...audioElements.values()].every(({ media }) => media.volume === 0)));
    assert(await b.page.locator('#screen-volume').isVisible());
    assert(await b.page.locator('#chat-input').isVisible());
    await send(b.page, 'A transmissão está aparecendo no chat.');
    await a.page.locator('#chat-messages').getByText('A transmissão está aparecendo no chat.').waitFor();
    await b.page.locator('#screen-details').getByText(/fps/).waitFor();
    assert(await c.page.locator('#leave-room').evaluate((button) => button.getBoundingClientRect().bottom <= innerHeight));
    await screenshot(b.page, 'transmissao-1180');
    await screenshot(c.page, 'transmissao-760');
    const stageWidth = await b.page.locator('#stage').evaluate((stage) => stage.clientWidth);
    await b.page.locator('#focus-transmission').click();
    assert(await b.page.locator('#stage').evaluate((stage) => stage.clientWidth) > stageWidth);
    await b.page.locator('#focus-transmission').click();
    await b.page.locator('#expand').click();
    await b.page.waitForFunction(() => document.fullscreenElement?.id === 'stage');
    await b.page.locator('#stage #toggle-call-silence').click();
    await b.page.waitForFunction(() => [...audioElements.values()]
      .some(({ source, media }) => source === 'screen_share_audio' && media.volume === 0.35));
    const muteScreen = b.page.getByRole('button', { name: 'Silenciar áudio da transmissão' });
    const screenAudioVolume = (page, volume) => page.waitForFunction((expected) =>
      [...audioElements.values()].some(({ source, media }) => source === 'screen_share_audio' && media.volume === expected), volume);
    const microphoneVolumes = () => b.page.evaluate(() => [...audioElements.values()]
      .filter(({ source }) => source === 'microphone').map(({ media }) => media.volume));
    const voicesBeforeMute = await microphoneVolumes();
    assert(voicesBeforeMute.some((volume) => volume > 0));
    await muteScreen.click();
    assert.equal(await muteScreen.getAttribute('aria-pressed'), 'true');
    assert.equal(await b.page.locator('#screen-volume').inputValue(), '0');
    await screenAudioVolume(b.page, 0);
    await screenAudioVolume(c.page, 1);
    assert.deepEqual(await microphoneVolumes(), voicesBeforeMute);
    assert(await b.page.locator('#screen-video').evaluate((video) => !video.paused && video.videoWidth > 0));
    await muteScreen.press('Enter');
    assert.equal(await muteScreen.getAttribute('aria-pressed'), 'false');
    assert.equal(await b.page.locator('#screen-volume').inputValue(), '35');
    await screenAudioVolume(b.page, 0.35);
    await b.page.locator('#expand').click();
    await b.page.waitForFunction(() => !document.fullscreenElement);
    const compactSwitch = c.page.locator('#voice-switch');
    try {
      await c.page.waitForFunction(() => {
        const button = document.getElementById('voice-switch');
        return button.getClientRects().length && button.textContent === 'Ver chat';
      });
    } catch (error) {
      const state = await compactSwitch.evaluate((button) => ({
        text: button.textContent, hidden: button.hidden, display: getComputedStyle(button).display,
        language: document.documentElement.lang, width: innerWidth, panes: { ...document.getElementById('voice-panes').dataset },
        videoWidth: document.getElementById('screen-video').videoWidth,
      }));
      throw new Error('O botão de alternar para o chat não ficou disponível: ' + JSON.stringify(state), { cause: error });
    }
    await compactSwitch.click();
    assert(await c.page.locator('#chat-input').isVisible());
    assert(await c.page.locator('#share-screen').isVisible());
    const screenEnabled = (enabled) => c.page.waitForFunction((value) => [...room.remoteParticipants.values()]
      .some((participant) => participant.getTrackPublication('screen_share')?.isEnabled === value), enabled);
    await screenEnabled(false);
    await send(c.page, 'Também funciona na janela menor.');
    await b.page.locator('#chat-messages').getByText('Também funciona na janela menor.').waitFor();
    await c.page.getByRole('button', { name: 'Ver transmissão' }).click();
    await screenEnabled(true);
    assert.equal(await c.page.evaluate(() => window.qaCallSounds.get('screen-share').count), 1);
    await editTestShare(a.page, c.page);
    const activeCall = (await api('conversations/' + group.id, { token: ana.token })).call.id;
    const groupReturn = await observeCallTransition(c.page, 'call-exit');
    const groupDeparture = failFirstDeparture(group.id);
    await c.page.locator('#leave-room').click();
    const oldLease = await waitForDepartureRequest(groupDeparture);
    assertCallReturn(await groupReturn.state, 'Amigos da noite', 'call-workspace-in');
    await c.page.locator('#voice-controls').waitFor({ state: 'hidden' });
    await sound(c.page, 'disconnect');
    await c.page.getByRole('button', { name: 'Voltar à chamada', exact: true }).waitFor();
    await c.page.getByRole('button', { name: 'Voltar à chamada', exact: true }).click();
    await c.page.locator('#toast').getByText('Aguarde a saída da chamada anterior.').waitFor();
    groupDeparture.release.resolve();
    await participants(3, a.page, b.page, c.page);
    await c.page.waitForFunction(() => callVoice.state()?.connected);
    assert.deepEqual(groupDeparture.attempts, [oldLease, oldLease]);
    await api('conversations/' + group.id + '/calls', { method: 'POST', token: cris.token, data: oldLease });
    const currentGroup = (await api('conversations/' + group.id, { token: cris.token })).call;
    assert.equal(currentGroup.id, activeCall);
    assert(currentGroup.participantIds.includes(cris.profile.id));
    leaveGate = undefined;
    await c.page.locator('#leave-room').click();
    await participants(2, a.page, b.page);
    await a.page.locator('#share-screen').click();
    await b.page.locator('#screen-video').waitFor({ state: 'hidden' });
    await mic.click();
    await waitForAnaMicrophone(false);
    await sound(a.page, 'mic-mute', cuesBeforeSharing[0] + 1);
    assert.deepEqual(await microphoneSounds(a.page), [cuesBeforeSharing[0] + 1, cuesBeforeSharing[1]]);
    await mic.click();
    await waitForAnaMicrophone(true);
    await sound(a.page, 'mic-unmute', cuesBeforeSharing[1] + 1);
    await b.page.locator('#nav-settings').click();
    await b.page.locator('#settings-nav-audio').click();
    await b.page.locator('#call-sounds-enabled').uncheck();
    const disabledCues = await microphoneSounds(b.page);
    await b.page.evaluate(() => {
      const outputToggle = document.getElementById('toggle-output-audio');
      outputToggle.click();
      outputToggle.click();
    });
    await b.page.locator('#nav-chats').click();
    await shareTestScreen(a, false);
    await sound(a.page, 'screen-share');
    await b.page.waitForFunction(() => {
      const video = document.getElementById('screen-video');
      return !video.hidden && !video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    });
    await soundStopped(a.page, 'screen-share');
    assert.equal(await a.page.evaluate(() => window.qaCallSounds.get('screen-share').count), 1);
    assert.equal(await b.page.evaluate(() => window.qaCallSounds.has('screen-share')), false);
    assert.deepEqual(await microphoneSounds(b.page), disabledCues);
    await a.page.locator('#share-screen').click();
    await b.page.locator('#screen-video').waitFor({ state: 'hidden' });
    await participants(2, a.page, b.page);
    await b.page.locator('#nav-friends').click();
    await b.page.locator('#voice-dock #leave-voice').click();
    await b.page.locator('#voice-dock').waitFor({ state: 'hidden' });
    assert.equal(await b.page.locator('#page-title').textContent(), 'Amigos');
    await participants(1, a.page);
    await a.page.locator('#leave-room').click();
    await a.page.locator('#chat-messages').getByText('Chamada encerrada').waitFor();

    await c.app.close();
    windows.delete(c.app);
    c = await launch(demo[2], false);
    await openChat(c.page, 'Amigos da noite');
    await c.page.locator('#chat-messages').getByText('Agora temos um lugar para conversar sempre.').waitFor();
    await compactWindow(c);
    await screenshot(c.page, 'chat-grupo-760');
    const roomFit = await c.page.locator('#chat-send').evaluate((button) => ({
      bottom: Math.round(button.getBoundingClientRect().bottom), height: innerHeight,
      width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
    }));
    assert(roomFit.bottom <= roomFit.height && roomFit.scrollWidth <= roomFit.width, JSON.stringify(roomFit));
    await c.page.emulateMedia({ reducedMotion: 'reduce' });
    await c.page.locator('#microphone-options-trigger').click();
    await c.page.locator('#open-voice-settings').click();
    await c.page.getByRole('checkbox', { name: 'Sons de chamada' }).uncheck();
    await c.page.locator('#close-settings').click();
    await c.page.evaluate(() => {
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (options) => {
        if (options.types?.includes('call-view')) throw new Error('A chamada iniciou uma animação com movimento reduzido.');
        return start(options);
      };
    });
    await c.page.locator('#chat-call').filter({ hasText: 'Iniciar chamada' }).click();
    await participants(1, c.page);
    const nextCall = (await api('conversations/' + group.id, { token: ana.token })).call.id;
    assert.notEqual(nextCall, activeCall);
    await c.page.locator('#leave-room').click();
    await c.page.locator('#voice-controls').waitFor({ state: 'hidden' });
    assert.equal(await c.page.evaluate(() => window.qaCallSounds.size), 0);

    // A troca de conversa durante a consulta do aceite deve manter o ingresso na chamada individual.
    await b.page.emulateMedia({ reducedMotion: 'reduce' });
    await openChat(a.page, 'Bia Souza');
    await openChat(b.page, 'Amigos da noite');
    await a.page.locator('#chat-call').click();
    await b.page.locator('#chat-ring-name').getByText('Ana Lima', { exact: true }).waitFor();
    const race = holdConversation(directId);
    await b.page.locator('#chat-ring-accept').click();
    let acceptedDirect;
    try {
      await waitForConversation(race);
      acceptedDirect = (await api('conversations/' + directId, { token: bia.token })).call;
      assert.equal(acceptedDirect.state, 'active');
      await openChat(b.page, 'Ana Lima');
      await openChat(b.page, 'Amigos da noite');
    } finally {
      race.release.resolve(false);
    }
    await directConnection(acceptedDirect.id, a.page, b.page);
    assert.equal(await b.page.locator('#chat-name').textContent(), 'Ana Lima');
    await a.page.locator('#nav-settings').click();
    await a.page.locator('#voice-dock #leave-voice').click();
    await a.page.locator('#voice-dock').waitFor({ state: 'hidden' });
    assert.equal(await a.page.locator('#page-title').textContent(), 'Configurações');
    assert.equal(await a.page.evaluate(() => document.activeElement.id), 'nav-settings');
    await b.page.locator('#in-call').waitFor({ state: 'hidden', timeout: 18000 });
    await a.page.locator('#nav-chats').click();

    // Se o carregamento falhar após o aceite, ainda é possível entrar na mesma chamada ativa.
    await openChat(b.page, 'Amigos da noite');
    await a.page.getByRole('button', { name: 'Ligar', exact: true }).click();
    await b.page.locator('#chat-ring-accept').waitFor();
    const failure = holdConversation(directId);
    await b.page.locator('#chat-ring-accept').click();
    try {
      await waitForConversation(failure);
    } finally {
      failure.release.resolve(true);
    }
    await b.page.locator('#chats-error').getByText('Indisponibilidade simulada.').waitFor();
    const { call: retryDirect } = await api('conversations/' + directId, { token: bia.token });
    assert.equal(retryDirect.state, 'active');
    await openChat(b.page, 'Ana Lima');
    await b.page.locator('#chat-call').getByText('Tentar novamente', { exact: true }).click();
    await directConnection(retryDirect.id, a.page, b.page);
    await a.page.locator('#leave-room').click();
    await b.page.locator('#in-call').waitFor({ state: 'hidden', timeout: 18000 });

    const expiryPopup = b.app.waitForEvent('window', { predicate: (window) => window !== b.page });
    await a.page.getByRole('button', { name: 'Ligar', exact: true }).click();
    const expiring = await expiryPopup;
    await expiring.locator('#caller-name').getByText('Ana Lima', { exact: true }).waitFor();
    const { call: expiringDirect } = await api('conversations/' + directId, { token: bia.token });
    const popupClosed = expiring.waitForEvent('close');
    const db = new DatabaseSync(database);
    try {
      db.prepare('UPDATE conversation_calls SET expires_at = 0 WHERE id = ?').run(expiringDirect.id);
    } finally {
      db.close();
    }
    await popupClosed;
    await b.page.locator('#chat-ring').waitFor({ state: 'hidden' });
    await b.page.locator('#chat-messages').getByText('Chamada perdida', { exact: true }).waitFor();
    await soundStopped(b.page, 'ring');
    assert.equal(b.app.windows().filter((window) => window !== b.page).length, 0);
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
