const maxAttachmentBytes = 10 * 1024 * 1024;
const maxAttachmentBase64 = 4 * Math.ceil(maxAttachmentBytes / 3);

function attachmentName(name) {
  const cleaned = String(name ?? '').toWellFormed()
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_').trim().slice(0, 160).toWellFormed().replace(/[. ]+$/, '');
  if (/^(?:CON(?:IN\$|OUT\$)?|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/i.test(cleaned)) return '_' + cleaned;
  return cleaned || 'anexo';
}

function imageType(bytes) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  return null;
}

function readAttachment(value, fail) {
  if (typeof value?.name !== 'string' || !value.name.trim() || typeof value.data !== 'string') {
    fail(400, 'Anexo inválido.');
  }
  if (value.data.length > maxAttachmentBase64) fail(413, 'O arquivo deve ter até 10 MB.');
  const bytes = Buffer.from(value.data, 'base64');
  if (bytes.length > maxAttachmentBytes) fail(413, 'O arquivo deve ter até 10 MB.');
  if (bytes.toString('base64') !== value.data) fail(400, 'Anexo inválido.');
  return { name: attachmentName(value.name), size: bytes.length, mime: imageType(bytes), bytes };
}

module.exports = { attachmentName, readAttachment, maxAttachmentBytes, maxAttachmentBase64 };
