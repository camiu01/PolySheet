/** @file Sheet styles: precedence, section ordering, validation, persistence and rendering. */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultSheetStyle, orderSections, resolveSheetStyle, sheetStyleSchema, type SheetStyle } from '../src/domain/sheet-style';
import { SheetDatabase, createCharacter, installSystem } from '../src/persistence/db';
import { saveCharacterStyle, saveSystemStyle } from '../src/persistence/sheet-style';
import { exportBackup, restoreBackup, validateBackup } from '../src/persistence/backup';
import { prepareSystem } from '../src/importing/system';
import { demoOriginal } from '../src/demo';
import { SheetSections } from '../src/ui/SheetSections';
import { constant } from './fixtures/capabilities';

const style = (sections: SheetStyle['sections'], preset: SheetStyle['theme']['preset'] = 'pergamena'): SheetStyle =>
  ({ sections, theme: { preset } });

describe('style resolution', () => {
  it('prefers the character style, then the game style, then the default', () => {
    const game = style([]), own = style([], 'notte');
    expect(resolveSheetStyle('dh', { dh: game }, own)).toBe(own);
    expect(resolveSheetStyle('dh', { dh: game })).toBe(game);
    expect(resolveSheetStyle('5e', { dh: game })).toBe(defaultSheetStyle);
  });
  it('orders known sections, drops removed ones and appends new ones in source order', () => {
    const sections = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const result = orderSections(sections, style([{ id: 'c', half: true }, { id: 'gone' }, { id: 'a', hidden: true }]));
    expect(result.map(entry => entry.section.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(result.map(entry => entry.layout)).toEqual([{ id: 'c', half: true }, { id: 'a', hidden: true }, { id: 'b' }, { id: 'd' }]);
  });
  it('rejects colors that are not hex and unknown keys', () => {
    expect(sheetStyleSchema.safeParse({ ...style([]), theme: { preset: 'notte', accent: 'red;background:url(x)' } }).success).toBe(false);
    expect(sheetStyleSchema.safeParse({ ...style([]), extra: 1 }).success).toBe(false);
    expect(sheetStyleSchema.safeParse({ ...style([]), theme: { preset: 'notte', accent: '#A1b2C3' } }).success).toBe(true);
  });
});

describe('style persistence', () => {
  let database: SheetDatabase;
  beforeEach(() => { database = new SheetDatabase(`style-${crypto.randomUUID()}`); });
  afterEach(async () => { await database.delete(); });

  it('saves game and character styles and keeps them through a backup round trip', async () => {
    const system = await prepareSystem(demoOriginal, 'original fixture MIT');
    await installSystem(system, database);
    const character = await createCharacter(system, 'Ada', database);
    await saveSystemStyle(system.definition.id, style([{ id: 'x', hidden: true }]), database);
    await saveCharacterStyle(character.id, style([], 'contrasto'), database);
    const saved = await database.characters.get(character.id);
    expect(saved?.sheetStyle?.theme.preset).toBe('contrasto');
    expect(saved?.revision).toBe(character.revision + 1);

    const backup = await exportBackup(database);
    await restoreBackup(backup, database);
    expect((await database.preferences.get('app'))?.sheetStyles?.[system.definition.id]?.sections).toEqual([{ id: 'x', hidden: true }]);
    expect((await database.characters.get(character.id))?.sheetStyle?.theme.preset).toBe('contrasto');

    await saveCharacterStyle(character.id, null, database);
    await saveSystemStyle(system.definition.id, null, database);
    expect((await database.characters.get(character.id))?.sheetStyle).toBeUndefined();
    expect((await database.preferences.get('app'))?.sheetStyles).toEqual({});
  });
  it('restores backups without styles and refuses invalid ones', async () => {
    const system = await prepareSystem(demoOriginal, 'original fixture MIT');
    await installSystem(system, database);
    await createCharacter(system, 'Ada', database);
    const plain = JSON.parse(await exportBackup(database));
    await expect(validateBackup(JSON.stringify(plain))).resolves.toBeTruthy();
    plain.characters[0].sheetStyle = { sections: [], theme: { preset: 'neon' } };
    await expect(validateBackup(JSON.stringify(plain))).rejects.toThrow();
  });
});

it('renders sections in style order, skipping hidden ones and marking half width', () => {
  const section = (id: string, title: string) => ({ id, view: { id: `${id}-view`, type: 'section',
    header: [{ id: `${id}-title`, type: 'text', style: 'title', text: constant(title) }], content: [] } });
  const sections = [section('one', 'Uno'), section('two', 'Due'), section('three', 'Tre')];
  const { container } = render(<SheetSections sections={sections} context={{ stats: [], values: {} }}
    style={style([{ id: 'three', half: true }, { id: 'one', hidden: true }])} />);
  expect(screen.getAllByRole('link').slice(0, 2).map(link => link.textContent)).toEqual(['Tre', 'Due']);
  expect(screen.getByRole('link', { name: 'Tre' })).toHaveAttribute('href', '#sheet-section-2');
  expect(screen.queryByText('Uno')).toBeNull();
  expect(container.querySelector('#sheet-section-2')).toHaveClass('sheet-half');
});
