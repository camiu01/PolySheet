/** @file Move one character, its own resources and its rolls to another installed version in one transaction. */
import { planMigration } from '../engine/migration';
import { db } from './db';
import { it } from '../ui/it';

/** Re-plan against the latest records; any conflict aborts before a write. */
export async function previewMigration(characterId: string, targetKey: string, database = db) {
  const character = await database.characters.get(characterId);
  const [from, to] = await Promise.all([character && database.systems.get(character.systemKey), database.systems.get(targetKey)]);
  if (!character || !from || !to) throw new Error(it.missingResource);
  return planMigration({ character, from, to, characters: await database.characters.toArray(),
    resources: await database.resources.where('systemKey').equals(from.key).toArray(), combats: await database.combats.toArray() });
}

/**
 * Switch the character's system version. Values, overrides and resources are moved unchanged.
 * @throws With the first conflict when anything does not fit the target version.
 */
export async function migrateCharacter(characterId: string, targetKey: string, database = db) {
  await database.transaction('rw', [database.characters, database.systems, database.resources, database.combats, database.rolls], async () => {
    const plan = await previewMigration(characterId, targetKey, database);
    if (plan.conflicts.length) throw new Error(`${plan.conflicts[0].where}: ${plan.conflicts[0].message}`);
    const character = (await database.characters.get(characterId))!;
    character.systemKey = targetKey; character.revision++; character.updatedAt = new Date().toISOString();
    await database.characters.put(character);
    await database.resources.where('id').anyOf(plan.resourceIds).modify({ systemKey: targetKey });
    await database.rolls.filter(roll => roll.characterId === characterId).modify({ systemKey: targetKey });
  });
}
