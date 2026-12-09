// @vitest-environment node
/** @file Per-rollable totals ($event.result_N) let a roll compare its dice, as Daggerheart duality dice need. */
import { expect, it } from 'vitest';
import type { Character, StoredSystem } from '../src/domain/model';
import { executeCharacterEvent } from '../src/engine/character-events';
import { demo } from '../src/demo';
import { base, constant, list, stat } from './fixtures/capabilities';

const add = (target: string) => ({ type: 'addToStat', stat: target, value: constant(1) });
const compare = (type: string) => ({ type, components: list(stat('$event.result_1'), stat('$event.result_2')) });
const definition = {
  ...demo,
  character_stats: [...demo.character_stats, base('hope', 'integer', 2), base('fear', 'integer', 0), base('crits', 'integer', 0)],
  mechanics: [{ id: 'duality', event_names: 'duality', effects: { type: 'roll',
    rolls: list(
      { type: 'rollable', text: constant('Speranza'), formulas: list(constant('1d12')) },
      { type: 'rollable', text: constant('Paura'), formulas: list(constant('1d12')) },
      { type: 'rollable', text: constant('Tratto'), formulas: list(constant('+2')) }),
    on_result_effect: { type: 'when', clauses: [
      { condition: compare('greaterThan'), effect: add('hope') },
      { condition: compare('lessThan'), effect: add('fear') },
      { condition: constant(true), effect: add('crits') }
    ] } } }]
};
const system = { key: 'duality', definition } as unknown as StoredSystem;
const owner = (): Character => ({ id: 'c', systemKey: system.key, name: 'C', values: { hope: 2, fear: 0, crits: 0 },
  resourceIds: [], createdAt: '', updatedAt: '', revision: 1 });
/** Returns the listed faces in order, one per die drawn. */
const dice = (...faces: number[]) => () => faces.shift()!;

it('exposes each rollable total and keeps $event.result as the sum', () => {
  const hope = executeCharacterEvent(system, owner(), [], { name: 'duality' }, dice(9, 4));
  expect(hope.kind === 'roll' && hope.rolls.map(row => [row.text, row.results[0].total])).toEqual([['Speranza', 9], ['Paura', 4], ['Tratto', 2]]);
  expect(hope.values).toEqual({ hope: 3 });
  expect(executeCharacterEvent(system, owner(), [], { name: 'duality' }, dice(3, 11)).values).toEqual({ fear: 1 });
  expect(executeCharacterEvent(system, owner(), [], { name: 'duality' }, dice(7, 7)).values).toEqual({ crits: 1 });
});
