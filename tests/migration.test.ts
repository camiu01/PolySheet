/** @file Moving a character to another installed version: all or nothing, with every blocker named. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Character, ResourceInstance } from '../src/domain/model';
import { demo } from '../src/demo';
import { otherVersions, planMigration } from '../src/engine/migration';
import { prepareSystem } from '../src/importing/system';
import { exportBackup, validateBackup } from '../src/persistence/backup';
import { SheetDatabase, createCharacter, installSystem, setCharacterValue } from '../src/persistence/db';
import { migrateCharacter, previewMigration } from '../src/persistence/migration';
import { addResources } from '../src/persistence/resources';
import { it as copy } from '../src/ui/it';

// Sentieri with a list of "ricordo" resources on the character, in two versions.
const memories = { id: 'ricordi', name: 'Ricordi', type: 'base', value_type: 'array', sub_value_type: 'resource', resource_type: 'ricordo', default_value: [] };
const version = (number: string, change: (stats: typeof demo.character_stats) => unknown[] = stats => stats) =>
  prepareSystem(JSON.stringify({ ...demo, version: number, character_stats: [...change(demo.character_stats), memories] }), `sentieri-${number}`);

let database: SheetDatabase;
beforeEach(() => { database = new SheetDatabase(`migration-${crypto.randomUUID()}`); });
afterEach(() => database.delete());

async function setup(target = version('1.1.0')) {
  const [from, to] = await Promise.all([version('1.0.0'), target]);
  await installSystem(from, database); await installSystem(to, database);
  const hero = await createCharacter(from, 'Aria', database);
  const memory: ResourceInstance = { id: crypto.randomUUID(), systemKey: from.key, definitionId: 'ricordo', name: 'Faro',
    values: { titolo: 'Faro', testo: 'Una luce' }, createdAt: new Date().toISOString() };
  const note: ResourceInstance = { ...memory, id: crypto.randomUUID(), name: 'Nota', values: { titolo: 'Nota' } };
  await addResources([memory, note], from.key, database);
  await setCharacterValue(hero.id, 'ricordi', [{ resourceId: memory.id }], database);
  await setCharacterValue(hero.id, 'vigore', 4, database);
  await database.characters.update(hero.id, { resourceIds: [note.id] });
  await database.rolls.add({ id: crypto.randomUUID(), systemKey: from.key, characterId: hero.id, formula: '1d6', results: [3], total: 3, createdAt: new Date().toISOString() });
  return { from, to, hero, memory, note };
}

it('moves the character, its resources and its rolls unchanged, and the backup stays valid', async () => {
  const { from, to, hero, memory, note } = await setup();
  expect(otherVersions(await database.systems.toArray(), from).map(s => s.key)).toEqual([to.key]);
  const plan = await previewMigration(hero.id, to.key, database);
  expect(plan.conflicts).toEqual([]);
  expect(plan.resourceIds.sort()).toEqual([memory.id, note.id].sort());
  const before = (await database.characters.get(hero.id))!;
  await migrateCharacter(hero.id, to.key, database);
  const after = (await database.characters.get(hero.id))!;
  expect(after.systemKey).toBe(to.key);
  expect(after.values).toEqual(before.values);
  expect(after.revision).toBe(before.revision + 1);
  expect((await database.resources.bulkGet([memory.id, note.id])).map(r => r!.systemKey)).toEqual([to.key, to.key]);
  expect((await database.rolls.toArray()).map(r => r.systemKey)).toEqual([to.key]);
  // The old version stays installed; the archive still passes every cross-table check.
  expect(await database.systems.get(from.key)).toBeTruthy();
  await validateBackup(await exportBackup(database));
});

it('blocks a removed or retyped field and changes nothing', async () => {
  const removed = version('2.0.0', stats => stats.filter(s => s.id !== 'vigore'));
  const { to, hero } = await setup(removed);
  const plan = await previewMigration(hero.id, to.key, database);
  expect(plan.conflicts).toEqual([{ where: 'Aria', message: copy.migrationFieldRemoved('vigore') }]);
  const before = await database.characters.get(hero.id);
  await expect(migrateCharacter(hero.id, to.key, database)).rejects.toThrow(copy.migrationFieldRemoved('vigore'));
  expect(await database.characters.get(hero.id)).toEqual(before);

  const retyped = await version('3.0.0', stats => stats.map(s => s.id === 'vigore' ? { ...s, value_type: 'string', default_value: '' } : s));
  await installSystem(retyped, database);
  expect((await previewMigration(hero.id, retyped.key, database)).conflicts)
    .toEqual([{ where: 'Aria', message: copy.migrationFieldType('vigore') }]);
});

it('blocks resources shared with another character and characters in an encounter', async () => {
  const { from, to, hero, note } = await setup();
  const other = await createCharacter(from, 'Bruno', database);
  await database.characters.update(other.id, { resourceIds: [note.id] });
  expect((await previewMigration(hero.id, to.key, database)).conflicts)
    .toEqual([{ where: 'Nota', message: copy.migrationShared('Bruno') }]);
  await database.characters.update(other.id, { resourceIds: [] });
  const now = new Date().toISOString();
  await database.combats.add({ id: crypto.randomUUID(), systemKey: from.key, name: 'Imboscata', difficulty: null, status: 'preparing',
    round: 1, pass: 1, turn: 0, revision: 0, createdAt: now, updatedAt: now, combatants: [{ id: 'c1', typeId: 'pg', characterId: hero.id,
      values: {}, overrides: {}, initiative: null, tieBreakers: [], createdAt: now }] });
  expect((await previewMigration(hero.id, to.key, database)).conflicts)
    .toEqual([{ where: 'Imboscata', message: copy.migrationInCombat }]);
});

it('only offers versions of the same game and refuses anything else', async () => {
  const { from, hero } = await setup();
  const elsewhere = await prepareSystem(JSON.stringify({ ...demo, id: 'altro', version: '9.0.0' }), 'altro');
  await installSystem(elsewhere, database);
  expect(otherVersions(await database.systems.toArray(), from).map(s => s.definition.id)).toEqual(['polysheet-sentieri']);
  // Only newer versions are offered: 1.10.0 sorts after 1.9.0, and nothing is offered from the newest.
  const [nine, ten] = await Promise.all([version('1.9.0'), version('1.10.0')]);
  await installSystem(nine, database); await installSystem(ten, database);
  const all = await database.systems.toArray();
  expect(otherVersions(all, from).map(s => s.definition.version)).toEqual(['1.10.0', '1.9.0', '1.1.0']);
  expect(otherVersions(all, ten)).toEqual([]);
  const character = (await database.characters.get(hero.id)) as Character;
  expect(planMigration({ character, from, to: elsewhere, characters: [character], resources: [], combats: [] }).conflicts)
    .toEqual([{ where: 'Aria', message: copy.migrationOtherGame }]);
});
