/**
 * @file Read a .zip of a compiled export as lazy folder files; nothing is unpacked until a file is selected.
 * @remarks Supports stored and deflate entries through the browser's own `DecompressionStream`.
 * ZIP64, encryption and split archives are rejected. Each entry is checked against its declared
 * size while it inflates and against its CRC-32 afterwards, so a crafted archive cannot expand
 * beyond the budgets the folder importer already enforces.
 */
import type { FolderFile } from './local-folder';
import { MAX_REPOSITORY_CATALOG_BYTES } from './catalog';
import { MAX_TREE_ENTRIES } from './github';
import { MAX_SYSTEM_BYTES } from './system';
import { it } from '../ui/it';

/** One system file plus a full repository catalog budget, compressed or not. */
export const MAX_ZIP_BYTES = MAX_SYSTEM_BYTES + MAX_REPOSITORY_CATALOG_BYTES;

const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Inflate raw deflate data, stopping as soon as the output passes the declared size. */
async function inflate(data: Uint8Array<ArrayBuffer>, size: number) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > size) { await reader.cancel(); throw new Error(it.zipInvalid); }
    out.set(value, length); length += value.length;
  }
  if (length !== size) throw new Error(it.zipInvalid);
  return out;
}

/** Junk added by macOS archivers; `._x.system.json` would otherwise look like a system file. */
function ignored(path: string) {
  return path.startsWith('__MACOSX/') || path.split('/').at(-1)!.startsWith('._');
}

/**
 * List the files of a zip archive with lazy, verified readers.
 * @param archive - Exact archive bytes chosen by the user.
 * @returns Folder entries with slash paths; directories and macOS metadata are skipped.
 * @throws On unsupported or malformed archives and on archives beyond the import budgets.
 */
export function readZip(archive: Uint8Array<ArrayBuffer>): FolderFile[] {
  if (archive.length > MAX_ZIP_BYTES) throw new Error(it.fileTooLarge(MAX_ZIP_BYTES / 1024 / 1024));
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  let end = -1;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD) { end = i; break; }
  }
  if (end < 0) throw new Error(it.zipInvalid);
  const count = view.getUint16(end + 10, true), size = view.getUint32(end + 12, true), start = view.getUint32(end + 16, true);
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 8, true) !== count) throw new Error(it.zipUnsupported);
  if (count === 0xffff || start === 0xffffffff) throw new Error(it.zipUnsupported);
  if (count > MAX_TREE_ENTRIES) throw new Error(it.folderLimit);
  if (start + size > end) throw new Error(it.zipInvalid);
  const names = new TextDecoder('utf-8', { fatal: true });
  const files: FolderFile[] = [];
  let offset = start, total = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== CENTRAL) throw new Error(it.zipInvalid);
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const compressed = view.getUint32(offset + 20, true), uncompressed = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const next = offset + 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    if (next > end) throw new Error(it.zipInvalid);
    let path: string;
    try { path = names.decode(archive.subarray(offset + 46, offset + 46 + nameLength)); }
    catch { throw new Error(it.zipInvalid); }
    // Windows PowerShell 5.1 and .NET archivers store `\` separators; the zip format means `/`.
    path = path.replaceAll('\\', '/');
    offset = next;
    if (path.endsWith('/') || ignored(path)) continue;
    if (flags & 1) throw new Error(it.zipUnsupported);
    if (method !== 0 && method !== 8) throw new Error(it.zipUnsupported);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) throw new Error(it.zipUnsupported);
    if ((total += uncompressed) > MAX_ZIP_BYTES) throw new Error(it.fileTooLarge(MAX_ZIP_BYTES / 1024 / 1024));
    if (local + 30 > start || view.getUint32(local, true) !== LOCAL) throw new Error(it.zipInvalid);
    const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (data + compressed > start) throw new Error(it.zipInvalid);
    files.push({
      path, size: uncompressed,
      // Only selected files are read; the folder importer checks sizes before calling this.
      bytes: async () => {
        const raw = archive.slice(data, data + compressed);
        const bytes = method === 0 ? raw : await inflate(raw, uncompressed);
        if (bytes.length !== uncompressed || crc32(bytes) !== crc) throw new Error(it.zipInvalid);
        return bytes;
      }
    });
  }
  if (!files.length) throw new Error(it.folderNoSystem);
  return files;
}
