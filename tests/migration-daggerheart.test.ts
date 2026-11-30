/** @file A real restored Daggerheart 1.1.0 character moves to the views-only 1.2.0 export (local-only fixtures). */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { prepareSystem } from '../src/importing/system';
import { exportBackup, restoreBackup, validateBackup } from '../src/persistence/backup';
import { SheetDatabase, installSystem } from '../src/persistence/db';
import { migrateCharacter, previewMigration } from '../src/persistence/migration';

const backup = '.reference/migration-backup-dh-1.1.0.json';
const next = '.reference/daggerheart-1.2.0.system.json';
const database = new SheetDatabase(`dh-migration-${crypto.randomUUID()}`);
afterAll(() => database.delete());

it.skipIf(!existsSync(backup) || !existsSync(next))('moves Mata Mata and every private copy, leaving the other characters alone', async () => {
  await restoreBackup(readFileSync(backup, 'utf8'), database);
  const target = await prepareSystem(readFileSync(next, 'utf8'), 'daggerheart/export/daggerheart.system.json');
  await installSystem(target, database);
  const mata = (await database.characters.toArray()).find(c => c.name === 'Mata Mata')!;
  const old = mata.systemKey;
  const plan = await previewMigration(mata.id, target.key, database);
  expect(plan.conflicts).toEqual([]);
  // Class, subclass, ancestry, community, 3 experiences, 5 cards, 2 weapons, armor, 6 items.
  expect(plan.resourceIds).toHaveLength(21);
  const others = (await database.characters.toArray()).filter(c => c.id !== mata.id);
  await migrateCharacter(mata.id, target.key, database);
  expect((await database.characters.get(mata.id))!.systemKey).toBe(target.key);
  expect(await database.resources.where('systemKey').equals(target.key).count()).toBe(21);
  // Catalog templates stay with 1.1.0 for anyone else; other characters are untouched.
  expect(await database.resources.where('systemKey').equals(old).filter(r => !!r.catalogSource).count()).toBe(921);
  expect((await database.characters.toArray()).filter(c => c.id !== mata.id)).toEqual(others);
  await validateBackup(await exportBackup(database));
}, 120000);
