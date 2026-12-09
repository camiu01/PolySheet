// @vitest-environment node
/** @file The generated Daggerheart 2.0.0 export imports cleanly and runs its own rules (sibling repository, local-only). */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { prepareSystem } from '../src/importing/system';
import { prepareCatalogTemplate } from '../src/importing/catalog';
import { configureCharacter, installCatalogs, stageTemplate } from '../src/persistence/catalog';
import { installSystem, setCharacterValue, SheetDatabase } from '../src/persistence/db';
import { runCharacterEvent } from '../src/persistence/character-events';
import { createEvaluator } from '../src/engine/formulas';
import { validationMessages } from '../src/engine/view-session';
import { object } from '../src/domain/model';
import { filterResources, resourceFilters } from '../src/engine/resource-filters';

const root = '../daggerheart/export';
const systemFile = `${root}/daggerheart.system.json`;
const present = existsSync(systemFile) && JSON.parse(readFileSync(systemFile, 'utf8')).version.startsWith('2.0.');
const database = new SheetDatabase(`dh2-${crypto.randomUUID()}`);
afterAll(() => database.delete());

it.skipIf(!present)('imports with only the standing engine notes and derives totals, rolls and level-ups from the sheet', async () => {
  const system = await prepareSystem(readFileSync(systemFile, 'utf8'), 'daggerheart.system.json');
  // Only the standing notes that guided creation and mechanics have engine limits.
  expect(system.diagnostics.map(d => d.path)).toEqual(['$.character_creation_flow', '$.mechanics']);
  await installSystem(system, database);
  const catalog = (path: string) => prepareCatalogTemplate(readFileSync(`${root}/catalogs/${path}`, 'utf8'), path, system);
  const [guardian, chainmail, longsword] = await installCatalogs(
    [await catalog('class/guardian.json'), await catalog('armors/chainmail-armor.json'), await catalog('weapons/part-1/longsword.json')], database);
  // Single equipment slots hold private copies, as the sheet picker stages them.
  const armor = await stageTemplate(chainmail, database), weapon = await stageTemplate(longsword, database);
  const created = await configureCharacter(system, 'Brunilde',
    { strength: 2, level: 1, armor: { resourceId: armor.rootId }, primary_weapon: { resourceId: weapon.rootId } },
    { classes: guardian }, undefined, database, false, [...armor.additions, ...weapon.additions]);
  const read = async () => {
    const character = (await database.characters.get(created.id))!;
    const evaluator = createEvaluator(system.definition.character_stats, character.values, undefined, {
      resources: await database.resources.toArray(), resourceDefinitions: system.definition.resources,
      enumerations: system.definition.enumerated_types });
    return { values: character.values, get: (id: string) => evaluator.get(id), evaluate: (node: unknown) => evaluator.evaluate(node) };
  };
  let sheet = await read();
  // Guardian: evasion 9, 7 HP; chainmail: score 4, thresholds 7/15; longsword: d10+3.
  expect([sheet.get('evasion_total'), sheet.get('hp_max_total'), sheet.get('armor_total')]).toEqual([9, 7, 4]);
  expect([sheet.get('threshold_major'), sheet.get('threshold_severe'), sheet.get('proficiency_total')]).toEqual([8, 16, 1]);
  expect(sheet.get('primary_damage')).toBe('1d10+3');

  // The subclass picker offers only the subclasses of the chosen class.
  const subclasses = await installCatalogs(await Promise.all(['stalwart', 'vengeance', 'beastbound']
    .map(name => catalog(`subclass/${name}.json`))), database);
  const feat = system.definition.resources.find(r => r.id === 'feat')!;
  const select = object(object(system.definition.character_creation_flow[0]).view).subviews as Record<string, unknown>[];
  const filters = resourceFilters(select.find(v => v.id === 'creation_subclass')!.filters, feat, node => sheet.evaluate(node));
  const offered = filterResources((await database.resources.bulkGet(subclasses)).map(r => r!), feat, filters, {});
  expect(offered.map(r => r.id)).toEqual(subclasses.slice(0, 2));

  const duality = await runCharacterEvent(created.id, { name: 'duality', payload: { stat: 'strength', statName: 'Forza' } }, database);
  expect(duality.result.kind).toBe('roll');
  const rows = duality.result.kind === 'roll' ? duality.result.rolls : [];
  expect(rows.map(row => row.text)).toEqual(['Speranza', 'Paura', 'Forza']);
  expect(rows[2].results[0].total).toBe(2);
  const [hope, fear] = [rows[0].results[0].total, rows[1].results[0].total];
  sheet = await read();
  if (hope > fear) expect(sheet.values.hope).toBe(3);
  else if (hope < fear) expect(sheet.values.fear).toBe(1);
  else expect(sheet.values.hope).toBe(3);

  const damage = await runCharacterEvent(created.id, { name: 'primary_damage', payload: {} }, database);
  expect(damage.result.kind === 'roll' && damage.result.rolls[0].results[0].expression).toBe('1d10+3');

  await setCharacterValue(created.id, 'level', 4, database);
  const levelled = await runCharacterEvent(created.id, { name: 'level_up', payload: {} }, database);
  expect(levelled.result.messages[0].text).toContain('Livello 5');
  sheet = await read();
  expect([sheet.values.level, sheet.get('proficiency_total'), sheet.get('threshold_major')]).toEqual([5, 3, 12]);
}, 120000);

it.skipIf(!present)('accepts only the +2, +1, +1, 0, 0, −1 trait spread on the creation page', async () => {
  const system = await prepareSystem(readFileSync(systemFile, 'utf8'), 'daggerheart.system.json');
  const page = object(system.definition.character_creation_flow.find(p => object(object(p).title).id === 'traits'));
  const check = (values: Record<string, number>) => validationMessages(page.view, system.definition.character_stats, values, {});
  expect(check({ agility: 2, strength: 1, finesse: 1, instinct: 0, presence: 0, knowledge: -1 })).toEqual({});
  expect(check({ agility: 2, strength: 2, finesse: 0, instinct: 0, presence: 0, knowledge: -1 })).not.toEqual({});
  expect(check({ agility: 3, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 })).not.toEqual({});
});

const previous = '.reference/daggerheart-1.4.0.system.json';
it.skipIf(!present || !existsSync(previous))('moves a 1.4.0 character to 2.0.0 with every value kept', async () => {
  const { createCharacter } = await import('../src/persistence/db');
  const { migrateCharacter, previewMigration } = await import('../src/persistence/migration');
  const migrations = new SheetDatabase(`dh2-move-${crypto.randomUUID()}`);
  try {
    const old = await prepareSystem(readFileSync(previous, 'utf8'), 'daggerheart-1.4.0.system.json');
    const next = await prepareSystem(readFileSync(systemFile, 'utf8'), 'daggerheart.system.json');
    await installSystem(old, migrations);
    await installSystem(next, migrations);
    const character = await createCharacter(old, 'Vespar', migrations);
    await setCharacterValue(character.id, 'evasion', 11, migrations);
    await setCharacterValue(character.id, 'agility', 2, migrations);
    expect((await previewMigration(character.id, next.key, migrations)).conflicts).toEqual([]);
    await migrateCharacter(character.id, next.key, migrations);
    const moved = (await migrations.characters.get(character.id))!;
    expect(moved.systemKey).toBe(next.key);
    expect([moved.values.evasion, moved.values.agility]).toEqual([11, 2]);
    // With no class yet, the 1.x evasion stays the base of the new total.
    expect(createEvaluator(next.definition.character_stats, moved.values).get('evasion_total')).toBe(11);
  } finally { await migrations.delete(); }
}, 120000);
