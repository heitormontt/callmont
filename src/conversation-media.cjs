const { createHmac, randomUUID } = require('node:crypto');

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

function createConversationMedia({ LIVEKIT_URL: livekitUrl, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env) {
  if (!livekitUrl || !key || !secret) return null;
  const endpoint = new URL(livekitUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'wss:' && !(loopback && endpoint.protocol === 'ws:')) {
    throw new Error('As chamadas das conversas exigem um endereço LiveKit WSS.');
  }

  async function admin(method, room, identity) {
    const rpc = new URL('/twirp/livekit.RoomService/' + method, endpoint);
    rpc.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const header = encode({ alg: 'HS256', typ: 'JWT' });
    const grant = method === 'DeleteRoom' ? { roomCreate: true } : { roomAdmin: true, room };
    const body = encode({ iss: key, sub: 'callmont-accounts', exp: Math.floor(Date.now() / 1000) + 30, video: grant });
    const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
    const response = await fetch(rpc, {
      method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${header}.${body}.${signature}` },
      body: JSON.stringify({ room, identity }),
    });
    if (!response.ok && response.status !== 404) throw new Error(`LiveKit retornou HTTP ${response.status}.`);
  }

  return {
    credentials(room, user) {
      return { url: endpoint.href, token: tokenFor({ key, secret, room, name: user.name, identity: user.id, lifetime: 45 }) };
    },
    remove: (room, identity) => admin('RemoveParticipant', room, identity),
    close: (room) => admin('DeleteRoom', room),
  };
}

module.exports = { createConversationMedia };
