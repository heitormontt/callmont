const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createServer } = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { createBroker, mediaRoomCreator } = require('../src/server.cjs');

const root = path.resolve(__dirname, '..');
const screenshotDirectory = process.env.CALLMONT_QA_SCREENSHOTS;
const key = 'telemont-local';
const secret = 'local-integration-test-secret-123456789';
const publicUrl = 'http://127.0.0.1:17979';
const livekitUrl = 'ws://127.0.0.1:17980';
const options = { key, secret, livekitUrl, publicUrl };

const start = (server, port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', resolve);
});

async function run() {
  if (screenshotDirectory) await fs.mkdir(screenshotDirectory, { recursive: true });
  const temp = await fs.mkdtemp(path.resolve(root, '../transport-'));
  const config = path.join(temp, 'livekit.yaml');
  await fs.writeFile(config, `port: 17980
bind_addresses: ["127.0.0.1"]
rtc:
  tcp_port: 17981
  udp_port: 17982
  use_external_ip: false
  node_ip: "127.0.0.1"
  enable_loopback_candidate: true
room:
  max_participants: 24
  empty_timeout: 600
  departure_timeout: 120
keys:
  ${key}: "${secret}"
logging:
  level: error
`);
  const media = spawn(path.join(root, 'vendor', 'livekit-server.exe'), ['--config', config], { windowsHide: true, stdio: 'inherit' });
  let browser;
  const broker = createBroker({ ...options, createMediaRoom: mediaRoomCreator(options) });
  const files = new Map([['/', ['index.html', 'text/html']], ['/style.css', ['style.css', 'text/css']],
    ['/theme.css', ['theme.css', 'text/css']], ['/brand-signal.js', ['brand-signal.js', 'application/javascript']],
    ['/livekit.js', ['livekit.js', 'application/javascript']], ['/renderer.js', ['renderer.js', 'application/javascript']],
    ['/icon.png', ['icon.png', 'image/png']], ['/Manrope.woff2', ['Manrope.woff2', 'font/woff2']]]);
  const frontend = createServer(async (req, res) => {
    const file = files.get(req.url);
    if (file) {
      res.writeHead(200, { 'Content-Type': file[1] });
      res.end(await fs.readFile(path.join(root, 'app', file[0])));
    } else if (req.url.startsWith('/api/')) {
      const response = await fetch(publicUrl + req.url, { method: 'POST', body: req, duplex: 'half' });
      res.writeHead(response.status, { 'Content-Type': 'application/json' });
      res.end(await response.text());
    } else {
      res.writeHead(404).end();
    }
  });
  try {
    await Promise.all([start(broker, 17979), start(frontend, 17989)]);
    const edge = process.env.TELEMONT_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
    browser = await chromium.launch({ executablePath: edge, headless: true,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-gpu'] });
    const context = await browser.newContext({ permissions: ['microphone'], viewport: { width: 1180, height: 718 } });
    await context.addInitScript(() => {
      const post = async (url, body) => {
        const response = await fetch(`/api/${url}`, { method: 'POST', body: JSON.stringify(body) });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error);
        return json;
      };
      window.telemont = {
        addresses: async () => [], pendingInvite: async () => '', onInvite() {},
        createRoom: (data) => post('rooms', data),
        joinRoom: ({ name, invite }) => post('join', { name, room: new URL(invite).pathname.split('/').at(-1) }),
        sources: async () => [{ id: 'screen:test', name: 'Monitor de teste', screen: true }],
        selectSource: async () => {},
      };
      navigator.mediaDevices.getDisplayMedia = async ({ audio }) => {
        const canvas = document.createElement('canvas');
        canvas.width = 1280;
        canvas.height = 720;
        const draw = canvas.getContext('2d');
        let frame = 0;
        const paint = () => {
          draw.fillStyle = '#203944';
          draw.fillRect(0, 0, 1280, 720);
          draw.fillStyle = '#8ee6eb';
          draw.fillRect((frame++ * 8) % 1200, 300, 80, 80);
        };
        paint();
        const interval = setInterval(paint, 1000 / 30);
        const stream = canvas.captureStream(30);
        if (audio) {
          const ctx = new AudioContext();
          const tone = ctx.createOscillator();
          const output = ctx.createMediaStreamDestination();
          tone.connect(output);
          tone.start();
          stream.addTrack(output.stream.getAudioTracks()[0]);
          stream.getVideoTracks()[0].addEventListener('ended', () => ctx.close());
        }
        stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(interval));
        return stream;
      };
    });

    const pages = [];
    for (const name of ['Anfitriã', 'Convidado A', 'Convidado B']) {
      const page = await context.newPage();
      pages.push(page);
      page.on('pageerror', (error) => console.error(name, error.message));
      await page.goto('http://127.0.0.1:17989/');
      await page.locator('#nickname').fill(name);
      if (pages.length === 1) {
        if (!screenshotDirectory) await page.screenshot({ path: path.resolve(root, '../telemont-home.png') });
        await page.locator('#room-name').fill('Sala de teste Callmont');
      } else {
        const invite = await pages[0].evaluate(() => metadata.invite);
        await page.locator('#tab-join').click();
        await page.locator('#invite-url').fill(invite);
      }
      await page.locator('#submit-room').click();
      await page.locator('#in-call, #home-error').filter({ visible: true }).first().waitFor({ timeout: 20_000 });
      if (await page.locator('#home-error').isVisible()) throw new Error(await page.locator('#home-error').innerText());
    }

    const [host, ...guests] = pages;
    const invite = await host.evaluate(() => metadata.invite);
    const landing = await fetch(invite);
    assert(landing.ok && (await landing.text()).includes('Abrir sala no Callmont'));
    if (screenshotDirectory) {
      const invitePage = await context.newPage();
      await invitePage.goto(invite);
      await invitePage.getByRole('link', { name: 'Abrir sala no Callmont' }).waitFor();
      await invitePage.screenshot({ path: path.join(screenshotDirectory, 'convite-web.png') });
      await invitePage.close();
    }
    for (const page of pages) {
      await page.waitForFunction(() => document.querySelector('#participant-count').textContent === '3' &&
        [...audioElements.values()].filter(({ source }) => source === 'microphone').length === 2);
    }
    await guests[0].locator('#toggle-mic').click();
    await host.getByRole('listitem').filter({ hasText: 'Convidado A' }).getByRole('img', { name: 'Microfone silenciado' }).waitFor();
    await guests[0].locator('#toggle-mic').click();
    console.log('Três sessões WebRTC receberam faixas de microfone sintéticas. O sinal de mudo chegou aos convidados.');
    if (!screenshotDirectory) await host.screenshot({ path: path.resolve(root, '../telemont-call.png') });
    await host.locator('#share-screen').click();
    if (screenshotDirectory) {
      await host.locator('#start-capture:enabled').waitFor();
      await host.screenshot({ path: path.join(screenshotDirectory, 'compartilhar-tela.png') });
    }
    await host.locator('#start-capture').click();
    await host.locator('#capture').waitFor({ state: 'hidden', timeout: 15_000 });
    for (const guest of guests) {
      await guest.waitForFunction(async () => {
        const video = document.querySelector('#screen-video');
        const audio = [...audioElements.values()].find(({ source }) => source === 'screen_share_audio');
        const report = await audio?.track.getRTCStatsReport();
        const packets = [...(report?.values() || [])].find((stat) => stat.type === 'inbound-rtp')?.packetsReceived;
        return video.videoWidth > 0 && packets > 0;
      });
    }
    console.log('Os dois convidados decodificaram o vídeo sintético e receberam pacotes de áudio da transmissão.');
    await host.locator('#share-screen').click();
    await guests[1].locator('#stage-empty').waitFor();
    await guests[1].locator('#leave-room').click();
    await host.waitForFunction(() => document.querySelector('#participant-count').textContent === '2');
    console.log('A transmissão terminou e a saída atualizou a lista dos participantes.');
  } finally {
    await browser?.close();
    frontend.closeAllConnections();
    frontend.close();
    broker.closeAllConnections();
    broker.close();
    media.kill();
    await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
