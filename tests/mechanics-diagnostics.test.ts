// @vitest-environment node
/** @file Mechanics and creation-flow notes name only what cannot run; empty sequences are no-ops. */
import { expect, it } from 'vitest';
import { prepareSystem } from '../src/importing/system';
import { characterEventPlan } from '../src/engine/character-events';
import { demo } from '../src/demo';
import { constant } from './fixtures/capabilities';

const noop = { type: 'sequence', effects: [] };
const prepare = (patch: Record<string, unknown>) =>
  prepareSystem(JSON.stringify({ ...demo, ...patch }), 'fixture.system.json');

it('accepts an empty sequence as a no-op branch', () => {
  const system = { ...demo, mechanics: [{ id: 'rest', event_names: 'rest', effects: { type: 'when', clauses: [
    { condition: constant(true, 'bool'), effect: noop }] } }] };
  expect(characterEventPlan(system as never, { name: 'rest' }).mechanicId).toBe('rest');
});

it('reports only mechanics that cannot run', async () => {
  const runnable = await prepare({ mechanics: [{ id: 'rest', event_names: 'rest', effects: noop }] });
  expect(runnable.diagnostics.map(d => d.path)).not.toContain('$.mechanics');
  const broken = await prepare({ mechanics: [
    { id: 'rest', event_names: 'rest', effects: noop },
    { id: 'orphan', effects: noop },
    { id: 'async', event_names: 'async', effects: { type: 'sequence', synchronous: false, effects: [] } }] });
  const note = broken.diagnostics.find(d => d.path === '$.mechanics');
  expect(note?.message).toContain('2 di 3');
  expect(note?.message).toContain('orphan, async');
});

it('reports the creation flow only when its pages declare hooks', async () => {
  const page = { title: constant('Base'), view: { id: 'p', type: 'text', text: constant('x') } };
  expect((await prepare({ character_creation_flow: [page] })).diagnostics.map(d => d.path)).not.toContain('$.character_creation_flow');
  const hooked = await prepare({ character_creation_flow: [{ ...page, pre_edit: noop }] });
  expect(hooked.diagnostics.map(d => d.path)).toContain('$.character_creation_flow');
});
