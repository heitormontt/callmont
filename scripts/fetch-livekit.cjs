const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtemp, mkdir, writeFile, rename, rm } = require('node:fs/promises');
const { join, resolve } = require('node:path');

const version = '1.14.1';
const checksum = 'e97e314cde8907ed0a99aebca43f569f9e1ddb0a04e995c37bd04c4acf202734';
const vendor = resolve(__dirname, '../vendor');

async function download() {
  await mkdir(vendor, { recursive: true });
  const scratch = await mkdtemp(join(vendor, 'download-'));
  try {
    const artifact = `livekit_${version}_windows_amd64.zip`;
    const url = `https://github.com/livekit/livekit/releases/download/v${version}/${artifact}`;
    const reply = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!reply.ok) throw new Error(`GitHub retornou HTTP ${reply.status}.`);
    const archive = Buffer.from(await reply.arrayBuffer());
    if (createHash('sha256').update(archive).digest('hex') !== checksum) {
      throw new Error('O SHA-256 do pacote LiveKit não corresponde ao esperado.');
    }
    const zip = join(scratch, artifact);
    await writeFile(zip, archive);
    const extract = spawnSync('tar.exe', ['-xf', zip, '-C', scratch], { stdio: 'inherit', windowsHide: true });
    if (extract.error || extract.status !== 0) throw extract.error || new Error('Falha ao extrair o LiveKit.');
    await rename(join(scratch, 'livekit-server.exe'), join(vendor, 'livekit-server.exe'));
    await rename(join(scratch, 'LICENSE'), join(vendor, 'LiveKit-LICENSE.txt'));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

download().catch((error) => { console.error(error.message); process.exitCode = 1; });
