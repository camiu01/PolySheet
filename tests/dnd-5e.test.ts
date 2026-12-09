// @vitest-environment node
/** @file The generated D&D 5e export imports without manual-rule notes and runs its rest, level and roll mechanics (sibling repository, local-only). */
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { prepareSystem } from '../src/importing/system';
import { characterEventPlan } from '../src/engine/character-events';
import { eventNames } from '../src/engine/effects';
import { object } from '../src/domain/model';

// Override for worktrees that are not siblings of the build repository.
const systemFile = process.env.DND5E_SYSTEM ?? '../daggerheart/export-5e/dnd-5e.system.json';
const present = existsSync(systemFile);

it.skipIf(!present)('imports with no manual-rule, inert-action or skipped-hook notes', async () => {
  const system = await prepareSystem(readFileSync(systemFile, 'utf8'), 'dnd-5e.system.json');
  const paths = system.diagnostics.map(d => d.path);
  expect(paths).not.toContain('$.mechanics');
  expect(paths).not.toContain('$.character_creation_flow');
  expect(paths.filter(path => path.endsWith('on_tap_event'))).toEqual([]);
  // Every declared mechanic resolves to one runnable plan, including the rests and level-up.
  for (const mechanic of system.definition.mechanics.map(item => object(item)))
    for (const name of eventNames(mechanic.event_names)) expect(characterEventPlan(system.definition, { name }).mechanicId).toBe(mechanic.id);
});

it.skipIf(!present)('plays rests, hit dice, level-up and checks on a stored fighter', async () => {
  const { SheetDatabase, installSystem, setCharacterValue } = await import('../src/persistence/db');
  const { configureCharacter, installCatalogs } = await import('../src/persistence/catalog');
  const { prepareCatalogTemplate } = await import('../src/importing/catalog');
  const { runCharacterEvent } = await import('../src/persistence/character-events');
  const database = new SheetDatabase(`dnd5e-${crypto.randomUUID()}`);
  try {
    const system = await prepareSystem(readFileSync(systemFile, 'utf8'), 'dnd-5e.system.json');
    await installSystem(system, database);
    const classFile = systemFile.replace('dnd-5e.system.json', 'catalogs/class/fighter.json');
    const [fighter] = await installCatalogs([await prepareCatalogTemplate(readFileSync(classFile, 'utf8'), 'fighter.json', system)], database);
    const created = await configureCharacter(system, 'Brunilde', { level: 3 }, { classes: fighter }, undefined, database, false);
    const values = async () => (await database.characters.get(created.id))!.values;
    await setCharacterValue(created.id, 'second_wind_used', 1, database);
    await setCharacterValue(created.id, 'hit_dice_used', 2, database);
    await runCharacterEvent(created.id, { name: 'short_rest', payload: {} }, database);
    expect((await values()).second_wind_used).toBe(0);
    await runCharacterEvent(created.id, { name: 'long_rest', payload: {} }, database);
    expect((await values()).hit_dice_used).toBeLessThan(2);
    const levelled = await runCharacterEvent(created.id, { name: 'level_up', payload: {} }, database);
    expect(levelled.result.messages[0].text).toContain('Livello 4');
    expect((await values()).level).toBe(4);
    const check = await runCharacterEvent(created.id, { name: 'check', payload: { stat: 'str_mod', statName: 'Prova di Forza' } }, database);
    expect(check.result.kind).toBe('roll');
  } finally { await database.delete(); }
}, 120000);

/** Shape the build follows for 5e: uniform `hp`/`armor_class`/`initiative` ids in both combatant scopes. */
const stat = (id: string) => ({ type: 'stat', stat: id });
const int = (value: number) => ({ type: 'constant', value, value_type: 'integer' });
const monsterCombatant = { id: 'monster_combatant', name: 'Mostro in combattimento', stats: [
  { id: 'hp', name: 'PF', type: 'base', value_type: 'integer', default_value: 0 },
  { id: 'hp_max', name: 'PF massimi', type: 'calculated', value_type: 'integer', components: stat('$resource.hit_points') },
  { id: 'armor_class', name: 'CA', type: 'calculated', value_type: 'integer', components: stat('$resource.armor_class') },
  // Filled from the system's own `dex_mod` ladder with `$resource.dex`, as the build generates it.
  { id: 'initiative', name: 'Iniziativa', type: 'calculated', value_type: 'integer', components: null as unknown }
] };
const combatSystem = {
  stats: [],
  combatant_types: [
    { id: 'character', name: 'Personaggio', template_resource_id: 'character', instance_resource_id: null, side: 'party', shows_in_party: true,
      is_defeated: { type: 'lessThanEquals', components: { type: 'list', components: [stat('hp'), int(0)] } } },
    { id: 'monster', name: 'Mostro', template_resource_id: 'monster', instance_resource_id: 'monster_combatant', side: 'enemies',
      on_create: { type: 'sequence', effects: [{ type: 'setStat', stat: 'hp', aggregation_type: 'set', new_value: stat('$resource.hit_points') }] },
      is_defeated: { type: 'lessThanEquals', components: { type: 'list', components: [stat('hp'), int(0)] } } }
  ],
  initiative_system: { when_to_set: 'perCombat', has_turns: true, roll_formula: { type: 'constant', value: '1d20', value_type: 'string' },
    initiative_modifier: stat('initiative'), initiative_tie_breakers: [] }
};

it.skipIf(!present)('runs characters and monsters in the tracker with the documented combat_system shape', async () => {
  const { SheetDatabase, installSystem } = await import('../src/persistence/db');
  const { configureCharacter } = await import('../src/persistence/catalog');
  const { createCombat, commandCombat } = await import('../src/persistence/combat');
  const { combatContext } = await import('../src/engine/combat');
  const database = new SheetDatabase(`dnd5e-combat-${crypto.randomUUID()}`);
  try {
    const source = JSON.parse(readFileSync(systemFile, 'utf8'));
    const dexMod = JSON.stringify(source.character_stats.find((s: { id: string }) => s.id === 'dex_mod').components);
    monsterCombatant.stats[3].components = JSON.parse(dexMod.replaceAll('"stat":"dex"', '"stat":"$resource.dex"'));
    source.resources.push(monsterCombatant);
    source.combat_system = combatSystem;
    const system = await prepareSystem(JSON.stringify(source), 'dnd-5e.system.json');
    expect(system.diagnostics.filter(d => d.path.startsWith('$.combat_system') || d.path.includes('monster_combatant') || d.severity === 'error')).toEqual([]);
    await installSystem(system, database);
    const hero = await configureCharacter(system, 'Brunilde', { level: 1 }, {}, undefined, database, false);
    const goblin = { id: crypto.randomUUID(), systemKey: system.key, definitionId: 'monster', name: 'Goblin',
      values: { name: 'Goblin', armor_class: 15, hit_points: 7, dex: 14 }, createdAt: new Date().toISOString() };
    await database.resources.add(goblin);
    const combat = await createCombat(system.key, 'Imboscata', database);
    await commandCombat(combat.id, { type: 'add', typeId: 'character', sourceId: hero.id }, database);
    await commandCombat(combat.id, { type: 'add', typeId: 'monster', sourceId: goblin.id }, database);
    await commandCombat(combat.id, { type: 'roll' }, database, () => 10);
    const stored = (await database.combats.get(combat.id))!;
    const context = combatContext(system, stored, await database.characters.toArray(), await database.resources.toArray());
    const monster = stored.combatants.find(f => f.typeId === 'monster')!;
    expect(['hp', 'hp_max', 'armor_class', 'initiative'].map(id => context.actor(monster.id).get(id))).toEqual([7, 7, 15, 2]);
    expect(monster.initiative).toBe(12);
    expect(stored.combatants.every(f => typeof f.initiative === 'number')).toBe(true);
  } finally { await database.delete(); }
}, 120000);
