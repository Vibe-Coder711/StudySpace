// File storage in the app's private folder (Capacitor Filesystem). Same code path on a phone and in the browser test.
import { Filesystem, Directory } from '@capacitor/filesystem';
import { b64ToU8, u8ToB64 } from './util.js';
const D = Directory.Data;
async function toU8(data) {
  if (typeof data === 'string') return b64ToU8(data);
  if (data && data.arrayBuffer) return new Uint8Array(await data.arrayBuffer()); // the browser returns a Blob
  return new Uint8Array(0);
}
export async function readBin(path, directory = D) { try { const r = await Filesystem.readFile({ path, directory }); return await toU8(r.data); } catch { return null; } }
export async function writeBin(path, u8, directory = D) { await Filesystem.writeFile({ path, data: u8ToB64(u8), directory, recursive: true }); }
export async function exists(path, directory = D) { try { await Filesystem.stat({ path, directory }); return true; } catch { return false; } }
export async function remove(path, directory = D) { try { await Filesystem.deleteFile({ path, directory }); } catch {} }
export async function list(path, directory = D) { try { const r = await Filesystem.readdir({ path, directory }); return (r.files || []).map(f => (typeof f === 'string' ? { name: f } : f)); } catch { return []; } }
export async function mkdir(path, directory = D) { try { await Filesystem.mkdir({ path, directory, recursive: true }); } catch {} }
export { Directory };
