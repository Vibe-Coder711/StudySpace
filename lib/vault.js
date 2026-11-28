// Encrypted backup container (.ssenc). AES-256-GCM, key from the person's password via scrypt.
// Layout: "SSB2" | salt(16) | iv(12) | tag(16) | encrypted( gzip( [4-byte header length][header JSON][file bytes ...] ) )
const crypto = require('crypto');
const zlib = require('zlib');
const MAGIC = Buffer.from('SSB2');
const key = (pw, salt) => new Promise((res, rej) => crypto.scrypt(String(pw), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => e ? rej(e) : res(k)));
const gz = b => new Promise((res, rej) => zlib.gzip(b, { level: 6 }, (e, r) => e ? rej(e) : res(r)));
const gunz = b => new Promise((res, rej) => zlib.gunzip(b, (e, r) => e ? rej(e) : res(r)));

async function seal(meta, entries, password) {
  if (!password || String(password).length < 6) throw new Error('Use a backup password of at least 6 characters.');
  const header = Buffer.from(JSON.stringify({ ...meta, entries: entries.map(e => ({ n: e.name, s: e.data.length })) }));
  const len = Buffer.alloc(4); len.writeUInt32BE(header.length);
  const plain = await gz(Buffer.concat([len, header, ...entries.map(e => e.data)]));
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', await key(password, salt), iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), ct]);
}
async function open(buf, password) {
  if (buf.length < 48 || !buf.subarray(0, 4).equals(MAGIC)) throw Object.assign(new Error('This is not an encrypted StudySpace backup.'), { code: 'NOT_BACKUP' });
  const salt = buf.subarray(4, 20), iv = buf.subarray(20, 32), tag = buf.subarray(32, 48), ct = buf.subarray(48);
  let plain;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', await key(password, salt), iv); d.setAuthTag(tag);
    plain = await gunz(Buffer.concat([d.update(ct), d.final()]));
  } catch { throw Object.assign(new Error('Wrong password, or the file is damaged.'), { code: 'WRONG_PASSWORD' }); }
  const hl = plain.readUInt32BE(0), meta = JSON.parse(plain.subarray(4, 4 + hl).toString());
  let off = 4 + hl; const entries = [];
  for (const e of meta.entries) { entries.push({ name: e.n, data: plain.subarray(off, off + e.s) }); off += e.s; }
  return { meta, entries };
}
module.exports = { seal, open };
