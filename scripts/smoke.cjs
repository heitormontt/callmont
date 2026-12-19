const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');
const { resolve } = require('node:path');
const { tmpdir } = require('node:os');
const fs = require('node:fs/promises');
const { openMonitorProbe, closeMonitorProbe, verifyMonitorProbe } = require('./monitor-probe.cjs');

const apps = [];
const windows = [];
const root = resolve(__dirname, '..');
const output = process.env.CALLMONT_QA_SCREENSHOTS || resolve(root, '..');
let profiles;
let host;

async function launch(name, fakeMic = false) {
  const flags = [root, `--user-data-dir=${resolve(profiles, name)}`];
  if (fakeMic) flags.push('--use-fake-device-for-media-stream');
  const executablePath = process.env.TELEMONT_TEST_EXE || require('electron');
  if (process.env.TELEMONT_TEST_EXE) flags.shift();
  flags.push('--salas');
  if (process.env.TELEMONT_TEST_SOFTWARE === '1') flags.push('--disable-gpu', '--no-sandbox');
  if (process.env.TELEMONT_TEST_SOFTWARE === '2') flags.push('--no-sandbox');
  const app = await electron.launch({
    executablePath, args: flags, cwd: root,
    env: { ...process.env, TELEMONT_TEST_MULTI: '1' }, timeout: 28_000,
  });
  apps.push(app);
  app.on('console', (log) => { if (log.type() === 'error') console.error(name, log.text().slice(0, 1800)); });
  const window = await app.firstWindow({ timeout: 12_000 });
  windows.push(window);
  window.on('pageerror', (error) => console.error(name, error.message));
  window.on('console', (log) => {
    if (log.type() === 'error' && !log.text().includes('DevTools')) console.error(name, log.text().slice(0, 600));
  });
  await window.locator('#nickname').waitFor();
  await window.locator('#nickname').fill(name);
  return window;
}

async function connect(page) {
  await page.locator('#submit-room').click();
  await page.locator('#in-call, #home-error').filter({ visible: true }).first().waitFor({ timeout: 25_000 });
  if (await page.locator('#home-error').isVisible()) throw new Error(await page.locator('#home-error').innerText());
}

async function join(name, url, relayOnly = false) {
  const window = await launch(name, process.env.TELEMONT_FAKE_MICS === '1');
  if (relayOnly) {
    await window.evaluate(() => {
      const PeerConnection = window.RTCPeerConnection;
      const setConfiguration = PeerConnection.prototype.setConfiguration;
      PeerConnection.prototype.setConfiguration = function (config) {
        return setConfiguration.call(this, { ...config, iceTransportPolicy: 'relay' });
      };
      window.RTCPeerConnection = new Proxy(PeerConnection, {
        construct(target, [config], newTarget) {
          return Reflect.construct(target, [{ ...config, iceTransportPolicy: 'relay' }], newTarget);
        },
      });
    });
  }
  await window.locator('#tab-join').click();
  await window.locator('#invite-url').fill(url);
  await connect(window);
  return window;
}

async function verifyInternetRoute(page, relayOnly) {
  const route = await page.waitForFunction(async () => {
    const manager = room?.engine.pcManager;
    const peer = manager?.subscriber || manager?.publisher;
    const report = await peer?.getStats();
    if (!report) return false;
    const transport = [...report.values()].find((entry) => entry.type === 'transport' && entry.selectedCandidatePairId);
    const pair = report.get(transport?.selectedCandidatePairId);
    const candidate = report.get(pair?.localCandidateId);
    if (!candidate) return false;
    return {
      mediaHost: new URL(metadata.url).hostname,
      mediaProtocol: new URL(metadata.url).protocol,
      candidateType: candidate.candidateType,
      protocol: candidate.relayProtocol || candidate.protocol,
      icePolicy: peer?._pc?.getConfiguration().iceTransportPolicy,
    };
  }, undefined, { timeout: 20_000, polling: 150 });
  const result = await route.jsonValue();
  await route.dispose();
  assert.equal(result.mediaProtocol, 'wss:');
  assert(!['localhost', '127.0.0.1', '[::1]'].includes(result.mediaHost));
  if (process.env.TELEMONT_TEST_LIVEKIT_HOST) assert.equal(result.mediaHost, process.env.TELEMONT_TEST_LIVEKIT_HOST);
  if (relayOnly) assert.equal(result.candidateType, 'relay');
  console.log('Rota de mídia negociada:', JSON.stringify(result));
}

async function capture(host, guests, probe) {
  await host.bringToFront();
  if (process.env.TELEMONT_TEST_TONE === '1') {
    await host.evaluate(async () => {
      const context = new AudioContext();
      await context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 520;
      gain.gain.value = 0.012;
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 30);
      oscillator.onended = () => context.close();
    });
  }
  await host.locator('#share-screen').dispatchEvent('click');
  const monitor = probe
    ? host.getByRole('button', { name: probe.name, exact: true }).and(host.locator('.source'))
    : host.locator('.source').filter({ hasText: /screen|tela|monitor|display/i }).first();
  await monitor.dispatchEvent('click', {}, { timeout: 10_000 });
  assert(await host.locator('#share-audio').isEnabled(), 'Monitor selected');
  if (process.env.TELEMONT_TEST_RESOLUTION) await host.locator('#resolution').selectOption(process.env.TELEMONT_TEST_RESOLUTION);
  await host.locator('#start-capture').evaluate((button) => button.click());
  const result = await host.waitForFunction(() => share || !document.querySelector('#capture-error').hidden, undefined, { timeout: 20_000 });
  await result.dispose();
  if (await host.locator('#capture-error').isVisible()) throw new Error(await host.locator('#capture-error').innerText());
  await host.locator('#capture').waitFor({ state: 'hidden', timeout: 20_000 });
  const audioDevice = await host.evaluate(() => share.getAudioTracks().map((track) => ({ ready: track.readyState, settings: track.getSettings() })));
  assert.equal(audioDevice[0]?.ready, 'live', 'Live Windows capture track');
  console.log('Captura do Windows:', JSON.stringify(audioDevice));
  for (const guest of guests) {
    await guest.locator('#screen-volume-label').waitFor({ state: 'visible', timeout: 25_000 });
    await guest.waitForFunction(() => document.querySelector('#screen-video').videoWidth > 0, undefined, { timeout: 15_000 });
    const incoming = await guest.evaluate(async () => {
      const video = document.querySelector('#screen-video');
      const audio = [...audioElements.values()].find(({ source }) => source === 'screen_share_audio');
      const stats = await audio?.track.getRTCStatsReport();
      const inbound = Array.from(stats?.values() || []).find((stat) => stat.type === 'inbound-rtp' && stat.kind === 'audio');
      return { width: video.videoWidth, height: video.videoHeight, packets: inbound?.packetsReceived ?? null };
    });
    console.log('Transmissão recebida:', JSON.stringify(incoming));
    assert(incoming.packets > 0, 'Incoming system audio RTP data');
  }
  if (probe) await verifyMonitorProbe(apps[0], guests);
  await host.locator('#share-screen').click();
  for (const guest of guests) await guest.locator('#stage-empty').waitFor({ state: 'visible', timeout: 10_000 });
}

async function run() {
  profiles = await fs.mkdtemp(resolve(await fs.realpath(tmpdir()), 'callmont-voz-'));
  await fs.mkdir(output, { recursive: true });
  const internetInvite = process.env.TELEMONT_TEST_INVITE;
  if (internetInvite) {
    assert.equal(new URL(internetInvite).protocol, 'https:');
    host = await join('Anfitriã', internetInvite);
  } else {
    host = await launch('Anfitriã', process.env.TELEMONT_FAKE_MICS === '1');
    await host.locator('#tab-create').focus();
    await host.keyboard.press('ArrowRight');
    assert.equal(await host.locator('#tab-join').getAttribute('aria-selected'), 'true');
    await host.screenshot({ path: resolve(output, 'voz-entrar.png') });
    await host.keyboard.press('ArrowLeft');
    assert.equal(await host.locator('#tab-create').getAttribute('aria-selected'), 'true');
    await host.locator('#room-name').fill('Sala de teste Callmont');
    await host.screenshot({ path: resolve(output, 'telemont-home.png') });
    await host.locator('#open-settings').click();
    await host.locator('#settings').waitFor();
    await host.screenshot({ path: resolve(output, 'voz-audio.png') });
    await host.keyboard.press('Escape');
    await host.locator('#settings').waitFor({ state: 'hidden' });
    const nativeWindow = await apps[0].browserWindow(host);
    const content = await nativeWindow.evaluate((window) => { window.setSize(760, 570); return window.getContentSize(); });
    await host.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, content);
    assert(await host.locator('#submit-room').evaluate((button) => button.getBoundingClientRect().bottom <= innerHeight));
    await host.screenshot({ path: resolve(output, 'voz-760.png') });
    await nativeWindow.evaluate((window) => window.setSize(1180, 790));
    await connect(host);
  }
  const url = internetInvite || await host.evaluate(() => metadata.invite);
  const landing = await fetch(url);
  assert(landing.ok && (await landing.text()).includes('Abrir sala no Callmont'));
  console.log('Convite e página de abertura validados.');
  const guest1 = await join('Convidado A', url);
  const guest2 = await join('Convidado B', url, Boolean(internetInvite));
  for (const page of [host, guest1, guest2]) {
    await page.waitForFunction(() => document.querySelector('#participant-count').textContent === '3');
  }
  console.log('Três participantes conectados à mesma chamada.');
  if (internetInvite) {
    await Promise.all([[host, false], [guest1, false], [guest2, true]].map(([page, relay]) => verifyInternetRoute(page, relay)));
  }
  if (internetInvite || process.env.TELEMONT_EXPECT_MICS === '1') {
    for (const page of [host, guest1, guest2]) {
      await page.waitForFunction(() => [...audioElements.values()].filter(({ source }) => source === 'microphone').length === 2);
    }
    if (internetInvite) {
      await Promise.all([host, guest1, guest2].map((page) => page.waitForFunction(async () => {
        const tracks = [...audioElements.values()].filter(({ source }) => source === 'microphone');
        if (tracks.length !== 2) return false;
        const reports = await Promise.all(tracks.map(({ track }) => track.getRTCStatsReport()));
        return reports.every((report) => report && [...report.values()].some(
          (entry) => entry.type === 'inbound-rtp' && entry.kind === 'audio' && entry.packetsReceived > 0,
        ));
      }, undefined, { timeout: 20_000, polling: 150 })));
      console.log('As três sessões receberam pacotes de microfone dos outros participantes.');
    }
    await guest1.locator('#toggle-mic').dispatchEvent('click');
    await host.getByRole('listitem').filter({ hasText: 'Convidado A' }).getByRole('img', { name: 'Microfone silenciado' }).waitFor();
    await guest1.locator('#toggle-mic').dispatchEvent('click');
    console.log('Faixas dos microfones recebidas e estado de mudo propagado.');
  }
  await host.screenshot({ path: resolve(output, 'telemont-call.png') });
  const nativeWindow = await apps[0].browserWindow(host);
  const content = await nativeWindow.evaluate((window) => { window.setSize(760, 570); return window.getContentSize(); });
  await host.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, content);
  assert(await host.locator('#leave-room').evaluate((button) =>
    button.getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth));
  await host.screenshot({ path: resolve(output, 'chamada-760.png') });
  await nativeWindow.evaluate((window) => window.setSize(1180, 790));
  if (internetInvite || process.env.TELEMONT_SKIP_SCREEN !== '1') {
    try {
      let probe;
      if (internetInvite || process.env.TELEMONT_VERIFY_MONITOR === '1') {
        await Promise.all([host, guest1, guest2].map((page) => page.evaluate(async () => {
          await room.localParticipant.setMicrophoneEnabled(false);
        })));
        probe = await openMonitorProbe(apps[0]);
        console.log('Monitor físico selecionado:', JSON.stringify(probe));
      }
      await capture(host, [guest1, guest2], probe);
    } finally {
      if (internetInvite || process.env.TELEMONT_VERIFY_MONITOR === '1') await closeMonitorProbe(apps[0]);
    }
  }
  await guest2.locator('#leave-room').dispatchEvent('click');
  await host.waitForFunction(() => document.querySelector('#participant-count').textContent === '2');
}

run().catch(async (error) => {
  console.error(error);
  if (host) {
    const data = await Promise.all(windows.map((page) => page.evaluate(() => ({
      home: document.querySelector('#home-error').textContent,
      capture: document.querySelector('#capture-error').textContent,
      toast: document.querySelector('#toast').textContent,
      tracks: [room?.localParticipant, ...(room?.remoteParticipants.values() || [])].filter(Boolean).map((participant) => ({
        name: participant.name,
        publications: Array.from(participant.trackPublications.values(), (pub) => ({
          source: pub.source, subscribed: pub.isSubscribed, muted: pub.isMuted, state: pub.track?.mediaStreamTrack.readyState,
        })),
      })),
      video: document.querySelector('#screen-video').videoWidth,
      remoteAudio: [...audioElements.values()].map(({ source }) => source),
    })).catch(() => undefined)));
    console.error(JSON.stringify(data));
  }
  process.exitCode = 1;
}).finally(async () => {
  await Promise.allSettled(apps.reverse().map((app) => app.close()));
  if (profiles) {
    assert.equal(resolve(profiles, '..'), await fs.realpath(tmpdir()));
    await fs.rm(profiles, { recursive: true, force: true, maxRetries: 5 });
  }
});
