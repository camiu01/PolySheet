/** @file Validated writes for game and character sheet styles. */
import { sheetStyleSchema, type SheetStyle } from '../domain/sheet-style';
import { db, defaultPreferences } from './db';

/** Set or clear (null) the style every character of one game uses by default. */
export async function saveSystemStyle(systemId: string, style: SheetStyle | null, database = db) {
  const checked = style && sheetStyleSchema.parse(style);
  await database.transaction('rw', database.preferences, async () => {
    const current = await database.preferences.get('app') ?? defaultPreferences;
    const sheetStyles = { ...current.sheetStyles };
    if (checked) sheetStyles[systemId] = checked; else delete sheetStyles[systemId];
    await database.preferences.put({ ...current, sheetStyles });
  });
}

/** Set or clear (null) one character's own style; null falls back to the game style. */
export async function saveCharacterStyle(characterId: string, style: SheetStyle | null, database = db) {
  const checked = style && sheetStyleSchema.parse(style);
  await database.transaction('rw', database.characters, async () => {
    const character = await database.characters.get(characterId);
    if (!character) throw new Error('Personaggio non trovato');
    if (checked) character.sheetStyle = checked; else delete character.sheetStyle;
    character.updatedAt = new Date().toISOString(); character.revision++;
    await database.characters.put(character);
  });
}
