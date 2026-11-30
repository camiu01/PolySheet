// @vitest-environment node
/** @file .zip system imports: same bundle as a folder, exact bytes, bounded and verified inflation. */
import { expect, it } from 'vitest';
import { prepareLocalBundle } from '../src/importing/local-folder';
import { MAX_ZIP_BYTES, readZip } from '../src/importing/zip';
import { it as copy } from '../src/ui/it';
import { catalogSystem, classOriginal, raceOriginal } from './fixtures/catalog';
import { zip } from './fixtures/zip';

const systemText = JSON.stringify(catalogSystem);
const exportZip = () => zip([
  { path: 'export/' }, { path: 'export/catalogs/' },
  { path: 'export/song.system.json', text: systemText },
  { path: 'export/catalogs/class/viandante.json', text: classOriginal, method: 0 },
  { path: 'export/catalogs/race/collina.json', text: raceOriginal },
  { path: '__MACOSX/export/._song.system.json', text: 'junk' },
  { path: 'export/._song.system.json', text: 'junk' }
]);
// Windows PowerShell 5.1 and .NET write backslash separators.
const windowsZip = () => zip([
  { path: String.raw`export\song.system.json`, text: systemText },
  { path: String.raw`export\catalogs\class\viandante.json`, text: classOriginal }
]);

it('reads a zipped export like the same folder, keeping the exact system and catalog bytes', async () => {
  const files = readZip(exportZip());
  expect(files.map(file => file.path)).toEqual([
    'export/song.system.json', 'export/catalogs/class/viandante.json', 'export/catalogs/race/collina.json'
  ]);
  const bundle = await prepareLocalBundle(files, 'export/song.system.json');
  expect(bundle.system.original).toBe(systemText);
  expect(bundle.catalogs.map(catalog => catalog.resources[0].catalogSource!.original).sort()).toEqual([classOriginal, raceOriginal].sort());
  const windows = readZip(windowsZip());
  expect(windows.map(file => file.path)).toEqual(['export/song.system.json', 'export/catalogs/class/viandante.json']);
  expect((await prepareLocalBundle(windows, 'export/song.system.json')).catalogs).toHaveLength(1);
});

it('rejects archives whose entries inflate past their declared size or fail their checksum', async () => {
  const text = 'x'.repeat(5000);
  const [bomb] = readZip(zip([{ path: 'a.system.json', text, size: 10 }]));
  await expect(bomb.bytes()).rejects.toThrow(copy.zipInvalid);
  const [corrupt] = readZip(zip([{ path: 'a.system.json', text, crc: 1 }]));
  await expect(corrupt.bytes()).rejects.toThrow(copy.zipInvalid);
});

it('rejects unsupported, malformed and oversized archives before reading entries', () => {
  expect(() => readZip(zip([{ path: 'a.system.json', text: '{}', flags: 1 }]))).toThrow(copy.zipUnsupported);
  expect(() => readZip(new Uint8Array([80, 75, 3, 4, 0, 0]))).toThrow(copy.zipInvalid);
  expect(() => readZip(zip([{ path: 'empty/' }]))).toThrow(copy.folderNoSystem);
  expect(() => readZip(new Uint8Array(MAX_ZIP_BYTES + 1))).toThrow('32 MB');
});
