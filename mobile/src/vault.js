// Encrypted backup container - SAME file format as the Windows app ("SSB2": AES-256-GCM, scrypt key), so a backup
// made on Windows opens on the phone and the other way round.
import { scrypt } from 'scrypt-js';
import { gzip, gunzip } from 'fflate';
import { enc, dec, concat } from './util.js';
const MAGIC = [0x53, 0x53, 0x42, 0x32];
const gz = u8 => new Promise((res, rej) => gzip(u8, { level: 6 }, (e, r) => e ? rej(e) : res(r)));
const gunz = u8 => new Promise((res, rej) => gunzip(u8, (e, r) => e ? rej(e) : res(r)));
async function aesKey(pw, salt) { const k = await scrypt(enc.encode(String(pw)), salt, 1 << 15, 8, 1, 32); return crypto.subtle.importKey('raw', k, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']); }
const fail = (m, code) => Object.assign(new Error(m), { code });

export async function seal(meta, entries, password) {
  if (!password || String(password).length < 6) throw fail('Use a backup password of at least 6 characters.');
  const header = enc.encode(JSON.stringify({ ...meta, entries: entries.map(e => ({ n: e.name, s: e.data.length })) }));
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, header.length);
  const plain = await gz(concat([len, header, ...entries.map(e => e.data)]));
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(password, salt), plain)); // ciphertext + 16-byte tag
  const ct = out.subarray(0, out.length - 16), tag = out.subarray(out.length - 16);
  return concat([new Uint8Array(MAGIC), salt, iv, tag, ct]);
}
export async function open(buf, password) {
  if (buf.length < 48 || MAGIC.some((b, i) => buf[i] !== b)) throw fail('This is not an encrypted StudySpace backup.', 'NOT_BACKUP');
  const salt = buf.subarray(4, 20), iv = buf.subarray(20, 32), tag = buf.subarray(32, 48), ct = buf.subarray(48);
  let plain;
  try { plain = await gunz(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(password, salt), concat([ct, tag])))); }
  catch { throw fail('Wrong password, or the file is damaged.', 'WRONG_PASSWORD'); }
  const hl = new DataView(plain.buffer, plain.byteOffset).getUint32(0), meta = JSON.parse(dec.decode(plain.subarray(4, 4 + hl)));
  let off = 4 + hl; const entries = [];
  for (const e of meta.entries) { entries.push({ name: e.n, data: plain.subarray(off, off + e.s) }); off += e.s; }
  return { meta, entries };
}
