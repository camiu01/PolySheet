/**
 * @file Plan moving one character to another installed version of the same system.
 * @remarks Pure: it reads snapshots and writes nothing. A move is all or nothing: every value,
 * override and owned resource must fit the target version unchanged, otherwise the plan lists
 * conflicts and nothing moves. Nothing is converted, dropped or defaulted on the user's behalf.
 */
import { matchesType, type Character, type Combat, type ResourceInstance, type Stat, type StoredSystem } from '../domain/model';
import { referencedIds } from '../domain/references';
import { it } from '../ui/it';

export interface MigrationConflict { where: string; message: string }
export interface MigrationPlan { resourceIds: string[]; conflicts: MigrationConflict[] }

/** Dotted versions compare part by part as numbers (`1.10.0` after `1.9.0`); text parts compare as text. */
function compareVersions(a: string, b: string) {
  return a.localeCompare(b, 'en', { numeric: true });
}

/**
 * Newer installed versions of the character's game, newest first: a higher version, or the same
 * version imported later (a rebuilt export). Older versions are never offered as an upgrade.
 */
export function otherVersions(systems: StoredSystem[], current: StoredSystem) {
  const order = (a: StoredSystem, b: StoredSystem) =>
    compareVersions(a.definition.version, b.definition.version) || a.importedAt.localeCompare(b.importedAt);
  return systems.filter(s => s.key !== current.key && s.definition.id === current.definition.id && order(s, current) > 0)
    .sort((a, b) => order(b, a));
}

/** Value conflicts of one owner against the target stats; base values only, never calculated ones. */
function valueConflicts(where: string, values: Record<string, unknown>, stats: Stat[], conflicts: MigrationConflict[]) {
  for (const [id, value] of Object.entries(values)) {
    const stat = stats.find(s => s.id === id);
    if (!stat) conflicts.push({ where, message: it.migrationFieldRemoved(id) });
    else if (stat.type !== 'base') conflicts.push({ where, message: it.migrationFieldCalculated(id) });
    else if (!matchesType(value, stat.value_type, stat.sub_value_type)) conflicts.push({ where, message: it.migrationFieldType(id) });
  }
}

/**
 * Resources that move with the character: everything its values and notebook links reach,
 * plus every member of the private copy groups they belong to.
 */
function ownedResources(character: Character, from: StoredSystem, resources: ResourceInstance[]) {
  const byId = new Map(resources.map(r => [r.id, r]));
  const owned = new Set<string>();
  const queue = [...character.resourceIds];
  for (const stat of from.definition.character_stats) queue.push(...referencedIds(stat, character.values[stat.id]));
  for (let i = 0; i < queue.length; i++) {
    const record = byId.get(queue[i]);
    if (!record || owned.has(record.id)) continue;
    owned.add(record.id);
    const definition = from.definition.resources.find(d => d.id === record.definitionId);
    for (const stat of definition?.stats ?? []) queue.push(...referencedIds(stat, record.values[stat.id]));
    if (record.catalogGroup) for (const member of resources) if (member.catalogGroup === record.catalogGroup) queue.push(member.id);
  }
  return owned;
}

/** Every resource id an owner refers to through its declared resource fields. */
function references(stats: Stat[], values: Record<string, unknown>) {
  return stats.flatMap(stat => referencedIds(stat, values[stat.id]));
}

/**
 * Check whether a character can move from one version to another.
 * @returns The resources that would move with it and every reason it cannot move yet.
 */
export function planMigration(input: {
  character: Character; from: StoredSystem; to: StoredSystem;
  characters: Character[]; resources: ResourceInstance[]; combats: Combat[];
}): MigrationPlan {
  const { character, from, to } = input;
  const conflicts: MigrationConflict[] = [];
  if (from.key === to.key || from.definition.id !== to.definition.id || character.systemKey !== from.key)
    return { resourceIds: [], conflicts: [{ where: character.name, message: it.migrationOtherGame }] };
  const resources = input.resources.filter(r => r.systemKey === from.key);
  const owned = ownedResources(character, from, resources);
  const byId = new Map(resources.map(r => [r.id, r]));

  valueConflicts(character.name, character.values, to.definition.character_stats, conflicts);
  for (const layers of Object.values(character.overrides ?? {})) for (const layer of [layers.values, layers.modifiers]) {
    for (const id of Object.keys(layer ?? {})) if (!to.definition.character_stats.some(s => s.id === id))
      conflicts.push({ where: character.name, message: it.migrationOverrideRemoved(id) });
  }
  for (const id of owned) {
    const record = byId.get(id)!;
    if (record.catalogSource) { conflicts.push({ where: record.name, message: it.migrationCatalogLinked }); continue; }
    const definition = to.definition.resources.find(d => d.id === record.definitionId);
    if (!definition) { conflicts.push({ where: record.name, message: it.migrationResourceRemoved(record.definitionId) }); continue; }
    valueConflicts(record.name, record.values, definition.stats, conflicts);
    for (const [statId, value] of Object.entries(record.overrides ?? {})) {
      const stat = definition.stats.find(s => s.id === statId);
      if (!stat || stat.type !== 'calculated' || !matchesType(value, stat.value_type, stat.sub_value_type))
        conflicts.push({ where: record.name, message: it.migrationOverrideRemoved(statId) });
    }
    for (const stat of definition.stats) for (const child of referencedIds(stat, record.values[stat.id])) {
      if (stat.resource_type && byId.get(child)?.definitionId !== stat.resource_type)
        conflicts.push({ where: record.name, message: it.migrationFieldType(stat.id) });
    }
  }
  for (const stat of to.definition.character_stats) for (const child of referencedIds(stat, character.values[stat.id])) {
    if (stat.resource_type && byId.get(child)?.definitionId !== stat.resource_type)
      conflicts.push({ where: character.name, message: it.migrationFieldType(stat.id) });
  }

  // Shared records would leave another owner pointing across versions.
  for (const other of input.characters) {
    if (other.id === character.id || other.systemKey !== from.key) continue;
    const shared = [...other.resourceIds, ...references(from.definition.character_stats, other.values)].filter(id => owned.has(id));
    for (const id of new Set(shared)) conflicts.push({ where: byId.get(id)!.name, message: it.migrationShared(other.name) });
  }
  for (const record of resources) {
    if (owned.has(record.id)) continue;
    const stats = from.definition.resources.find(d => d.id === record.definitionId)?.stats ?? [];
    for (const id of new Set(references(stats, record.values))) if (owned.has(id))
      conflicts.push({ where: byId.get(id)!.name, message: it.migrationShared(record.name) });
  }
  for (const combat of input.combats) {
    if (combat.systemKey !== from.key) continue;
    if (combat.combatants.some(f => f.characterId === character.id || [f.resourceId, f.templateId].some(id => id && owned.has(id))))
      conflicts.push({ where: combat.name, message: it.migrationInCombat });
  }
  return { resourceIds: [...owned], conflicts };
}
