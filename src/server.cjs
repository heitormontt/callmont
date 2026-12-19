const http = require('node:http');
const fs = require('node:fs');
const { join } = require('node:path');
const { randomBytes, randomUUID, createHmac } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { productName, version } = require('../package.json');

const INSTALLER_NAME = `${productName}-Setup-${version}-x64.exe`;
const ROOM_ID = /^[\da-f]{32}$/;
const INVITE_ICON = join(__dirname, '..', 'app', 'icon.png');
const MAX_ROOMS = 1000;
const ROOM_LIFETIME = 24 * 60 * 60 * 1000;
const MAX_PARTICIPANTS = 24;

function tokenFor({ key, secret, room, name, identity = randomUUID(), lifetime = 3600 }) {
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    iss: key, sub: identity, name, nbf: now - 5, exp: now + lifetime,
    video: { room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false },
  });
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw Object.assign(new Error('Dados acima do limite.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw Object.assign(new Error('Dados inválidos.'), { status: 400 });
  }
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, (character) => entities[character]);
}

function page({ base, room, installerUrl, title, expired }) {
  const deepLink = room && !expired
    ? `telemont://join?server=${encodeURIComponent(base)}&room=${room}`
    : '';
  const description = expired
    ? 'Este convite expirou. Peça um novo link a quem criou a sala.'
    : deepLink
      ? 'Abra a sala no Callmont. Se for sua primeira vez, instale o aplicativo e volte a este convite.'
      : 'Baixe o Callmont para conversar em grupo e compartilhar sua tela com áudio.';
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Callmont</title>
  <style>
  :root { color-scheme: dark; --cyan: #6ef0f6; --text: #f1f6fc; --muted: #a6b5ca; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: linear-gradient(153deg, #061017, #102832 36%, #010101 80%);
    color: var(--text); font: 16px/1.55 system-ui, sans-serif;
  }
  main {
    width: min(100%, 560px); padding: clamp(22px, 6vw, 44px); border: 1px solid #55818d99;
    border-radius: 14px; background: linear-gradient(125deg, #153641aa, #101d28c9 68%, #0b1822bf);
    backdrop-filter: blur(12px) brightness(1.16); box-shadow: inset 0 1px #c1f8ff10;
  }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 750; }
  .brand img { border-radius: 8px; object-fit: contain; }
  h1 { font-size: clamp(28px, 7vw, 42px); line-height: 1.14; letter-spacing: -.035em; overflow-wrap: anywhere; margin: 29px 0 10px; }
  p { color: var(--muted); margin: 0 0 23px; }
  a { display: inline-block; color: #0b2731; background: var(--cyan); text-decoration: none; padding: 10px 15px; border-radius: 8px; font-weight: 750; margin: 0 8px 8px 0; }
  a:hover { background: #a9f9fb; }
  a.download { background: #19303b; color: var(--text); border: 1px solid #385664; }
  a.download:hover { background: #264652; }
  a:focus-visible { outline: 2px solid var(--cyan); outline-offset: 3px; }
  small { color: var(--muted); display: block; margin-top: 12px; }
  </style>
  <main><div class="brand"><img src="/icon.png" width="32" height="32" alt="">Callmont</div>
  <h1>${escapeHtml(title || (expired ? 'Convite expirado' : 'Callmont para Windows'))}</h1>
  <p>${description}</p>
  ${deepLink ? `<a href="${escapeHtml(deepLink)}">Abrir sala no Callmont</a>` : ''}
  ${installerUrl ? `<a class="download" href="${escapeHtml(installerUrl)}">Baixar para Windows</a><small>Versão ${version} · Windows 10 ou 11 de 64 bits</small>` : '<small>Instalador disponível com quem criou a sala.</small>'}
  </main></html>`;
}

function createBroker(options) {
  const { key, secret, livekitUrl, publicUrl, installer, externalInstallerUrl, createMediaRoom } = options;
  const rooms = new Map();
  const limits = new Map();
  const base = publicUrl.replace(/\/$/, '');
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [id, room] of rooms) if (room.expires <= now) rooms.delete(id);
    for (const [id, limit] of limits) if (limit.until <= now) limits.delete(id);
  }, 60_000);
  timer.unref();

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const installerPath = typeof installer === 'function' ? installer() : installer;
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (path === '/api/health') return send(200, { service: 'Callmont', version: 1 });
        if (path === '/icon.png') {
          const icon = await fs.promises.readFile(INVITE_ICON);
          res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': icon.length });
          return res.end(req.method === 'HEAD' ? undefined : icon);
        }
        if (path === '/download' && installerPath) {
          const stat = await fs.promises.stat(installerPath);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': stat.size,
            'Content-Disposition': `attachment; filename="${INSTALLER_NAME}"`,
          });
          if (req.method === 'HEAD') return res.end();
          await pipeline(fs.createReadStream(installerPath), res);
          return;
        }
        const room = path.match(/^\/r\/([\da-f]{32})$/)?.[1];
        if (room || path === '/') {
          const record = rooms.get(room);
          const expired = Boolean(room && (!record || record.expires <= Date.now()));
          const installerUrl = installerPath ? '/download' : externalInstallerUrl;
          res.writeHead(expired ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end(req.method === 'HEAD' ? undefined : page({ base, room, installerUrl, title: record?.title, expired }));
        }
      }
      if (req.method !== 'POST' || !['/api/rooms', '/api/join'].includes(path)) {
        return send(404, { error: 'Endereço indisponível.' });
      }
      if (options.localHostOnly && path === '/api/rooms' &&
          req.headers.authorization !== `Bearer ${options.localHostOnly}`) {
        return send(403, { error: 'A criação de salas locais é exclusiva do computador anfitrião.' });
      }
      const ip = req.socket.remoteAddress;
      const limit = limits.get(ip) ?? { count: 0, until: Date.now() + 60_000 };
      if (limit.until < Date.now()) {
        limit.count = 0;
        limit.until = Date.now() + 60_000;
      }
      limit.count += 1;
      limits.set(ip, limit);
      if (limit.count > 180) return send(429, { error: 'Muitas tentativas. Aguarde um minuto.' });

      const body = await readBody(req);
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 32) : '';
      if (!name) return send(400, { error: 'Informe seu nome para entrar.' });

      let id = body.room;
      if (path === '/api/rooms') {
        if (rooms.size >= MAX_ROOMS) return send(503, { error: 'O servidor atingiu o limite de salas.' });
        id = randomBytes(16).toString('hex');
        const title = (typeof body.title === 'string' && body.title.trim().slice(0, 64)) || `Sala de ${name}`;
        if (createMediaRoom) await createMediaRoom(id);
        rooms.set(id, { title, expires: Date.now() + ROOM_LIFETIME });
      }
      const room = typeof id === 'string' && ROOM_ID.test(id) ? rooms.get(id) : undefined;
      if (!room || room.expires <= Date.now()) return send(404, { error: 'Convite inválido ou expirado.' });
      return send(200, {
        id, title: room.title, invite: `${base}/r/${id}`, url: livekitUrl,
        token: tokenFor({ key, secret, room: id, name }),
      });
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      if (!error.status) console.error(error.message);
      return send(error.status || 502, { error: error.status ? error.message : 'O servidor de mídia está indisponível.' });
    }
  });
  server.requestTimeout = 15_000;
  server.on('close', () => clearInterval(timer));
  return server;
}

function mediaRoomCreator({ livekitUrl, key, secret }) {
  const rpc = new URL('/twirp/livekit.RoomService/CreateRoom', livekitUrl);
  rpc.protocol = rpc.protocol === 'wss:' ? 'https:' : 'http:';
  return async (id) => {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const head = encode({ alg: 'HS256', typ: 'JWT' });
    const body = encode({ iss: key, sub: 'telemont', exp: Math.floor(Date.now() / 1000) + 60, video: { roomCreate: true } });
    const signature = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
    const response = await fetch(rpc, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${head}.${body}.${signature}` },
      body: JSON.stringify({ name: id, max_participants: MAX_PARTICIPANTS, empty_timeout: 600, departure_timeout: 120 }),
    });
    if (!response.ok) throw new Error(`LiveKit retornou HTTP ${response.status}.`);
  };
}

if (require.main === module) {
  const { LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret, LIVEKIT_URL: livekitUrl,
    TELEMONT_PUBLIC_URL: publicUrl, TELEMONT_INSTALLER: installer,
    TELEMONT_INSTALLER_URL: externalInstallerUrl } = process.env;
  if (!key || !secret || !/^wss?:\/\//.test(livekitUrl || '') || !/^https?:\/\//.test(publicUrl || '')) {
    console.error('Configure LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL e TELEMONT_PUBLIC_URL.');
    process.exit(1);
  }
  const server = createBroker({ key, secret, livekitUrl, publicUrl, installer, externalInstallerUrl,
    createMediaRoom: mediaRoomCreator({ livekitUrl, key, secret }) });
  server.listen(Number(process.env.PORT || 8787), process.env.BIND || '127.0.0.1', () => {
    console.log(`Callmont disponível em ${publicUrl}`);
  });
}

module.exports = { createBroker, mediaRoomCreator, tokenFor, ROOM_ID, INSTALLER_NAME };
