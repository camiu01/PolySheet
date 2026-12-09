/** @file Edit a sheet style for one game or one character, previewing the draft live on the sheet. */
import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Character, StoredSystem } from '../domain/model';
import {
  gameDefaultStyle, orderSections, sheetDensities, sheetFonts, sheetThemePresets, type SheetStyle
} from '../domain/sheet-style';
import { saveCharacterStyle, saveSystemStyle } from '../persistence/sheet-style';
import { Modal, type Run } from './shared';
import { sectionLabel, sheetEvaluator } from './SheetSections';
import type { RenderContext } from './renderer';
import { it } from './it';

type Scope = 'game' | 'character';

export function SheetStyleEditor({ system, character, gameStyle, context, run, onPreview, onClose }: {
  system: StoredSystem; character: Character; gameStyle: SheetStyle | undefined; context: RenderContext;
  run: Run; onPreview: (style: SheetStyle | null) => void; onClose: () => void;
}) {
  const sections = system.definition.character_sheet_sections;
  const [scope, setScope] = useState<Scope>(character.sheetStyle ? 'character' : 'game');
  const preset = gameDefaultStyle(system.definition.id);
  const start = (from: Scope) => (from === 'character' ? character.sheetStyle : undefined) ?? gameStyle ?? preset;
  // Every system section gets an explicit entry, so the list shows the full, current order.
  const complete = (style: SheetStyle): SheetStyle => ({ ...style, sections: orderSections(sections, style).map(entry => entry.layout) });
  const [draft, setDraftState] = useState<SheetStyle>(() => complete(start(scope)));
  const evaluator = sheetEvaluator(context);
  const setDraft = (next: SheetStyle) => { setDraftState(next); onPreview(next); };
  const close = () => { onPreview(null); onClose(); };
  const changeScope = (next: Scope) => { setScope(next); setDraft(complete(start(next))); };
  const move = (index: number, by: number) => {
    const list = [...draft.sections];
    [list[index], list[index + by]] = [list[index + by], list[index]];
    setDraft({ ...draft, sections: list });
  };
  const patchSection = (index: number, patch: { hidden?: boolean; half?: boolean }) => {
    const list = draft.sections.map((entry, i) => {
      if (i !== index) return entry;
      const next = { ...entry, ...patch };
      if (!next.hidden) delete next.hidden;
      if (!next.half) delete next.half;
      return next;
    });
    setDraft({ ...draft, sections: list });
  };
  const patchTheme = (patch: Partial<SheetStyle['theme']>) => {
    const theme = { ...draft.theme, ...patch };
    for (const key of Object.keys(theme) as (keyof typeof theme)[]) if (theme[key] === undefined) delete theme[key];
    setDraft({ ...draft, theme });
  };
  const save = () => run(async () => {
    if (scope === 'game') await saveSystemStyle(system.definition.id, draft);
    else await saveCharacterStyle(character.id, draft);
    close();
  }, it.sheetStyleSaved);
  const useGame = () => run(async () => { await saveCharacterStyle(character.id, null); close(); }, it.sheetStyleSaved);
  const byId = new Map(sections.map(section => [section.id, section]));

  return <Modal title={it.sheetStyle} onClose={close} wide>
    <fieldset className="sheet-style-fieldset" style={{ marginTop: 0 }}>
      <legend>{it.sheetStyleScope}</legend>
      <div className="button-row" role="radiogroup">
        {(['game', 'character'] as const).map(option => <label className="check-field" key={option}>
          <input type="radio" name="sheet-style-scope" checked={scope === option} onChange={() => changeScope(option)} />
          {option === 'game' ? `${it.sheetStyleGame} ${system.definition.name}` : it.sheetStyleCharacter}
        </label>)}
      </div>
    </fieldset>

    <fieldset className="sheet-style-fieldset">
      <legend>{it.sheetStyleSections}</legend>
      <p className="muted">{it.sheetStyleSectionsHelp}</p>
      <ol className="sheet-style-list">
        {draft.sections.map((entry, index) => {
          const label = sectionLabel(byId.get(entry.id)!, evaluator) ?? entry.id;
          return <li key={entry.id} className={entry.hidden ? 'is-hidden' : undefined}>
            <span className="sheet-style-name">{label}</span>
            <button type="button" className="icon-button" aria-label={`${it.sheetStyleUp} · ${label}`} disabled={index === 0}
              onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
            <button type="button" className="icon-button" aria-label={`${it.sheetStyleDown} · ${label}`} disabled={index === draft.sections.length - 1}
              onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
            <label><input type="checkbox" checked={!entry.hidden} onChange={e => patchSection(index, { hidden: !e.target.checked })} />{it.sheetStyleVisible}</label>
            <label><input type="checkbox" checked={!!entry.half} onChange={e => patchSection(index, { half: e.target.checked })} />{it.sheetStyleHalf}</label>
          </li>;
        })}
      </ol>
    </fieldset>

    <fieldset className="sheet-style-fieldset">
      <legend>{it.sheetStyleTheme}</legend>
      <div className="sheet-style-presets">
        {sheetThemePresets.map(preset => <button type="button" key={preset}
          className={`theme-option ${draft.theme.preset === preset ? 'selected' : ''}`} aria-pressed={draft.theme.preset === preset}
          onClick={() => patchTheme({ preset })}>{it.sheetStylePresets[preset]}</button>)}
      </div>
      <div className="button-row" style={{ marginTop: 12 }}>
        <label className="field" style={{ flex: '0 1 160px' }}>{it.sheetStyleAccent}
          <input type="color" value={draft.theme.accent ?? '#e4c284'} onChange={e => patchTheme({ accent: e.target.value })} />
        </label>
        {draft.theme.accent && <button type="button" className="link-button" onClick={() => patchTheme({ accent: undefined })}>{it.sheetStyleAccentReset}</button>}
        <label className="field" style={{ flex: '1 1 160px' }}>{it.sheetStyleFont}
          <select value={draft.theme.font ?? ''} onChange={e => patchTheme({ font: (e.target.value || undefined) as SheetStyle['theme']['font'] })}>
            <option value="">{it.sheetStylePresets[draft.theme.preset]}</option>
            {sheetFonts.map(font => <option key={font} value={font}>{it.sheetStyleFonts[font]}</option>)}
          </select>
        </label>
        <label className="field" style={{ flex: '1 1 160px' }}>{it.sheetStyleDensity}
          <select value={draft.theme.density ?? 'comfortable'} onChange={e => patchTheme({ density: e.target.value === 'compact' ? 'compact' : undefined })}>
            {sheetDensities.map(density => <option key={density} value={density}>{it.sheetStyleDensities[density]}</option>)}
          </select>
        </label>
      </div>
    </fieldset>

    <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
      <button type="button" className="link-button" onClick={() => setDraft(complete(preset))}>{it.sheetStyleReset}</button>
      {scope === 'character' && character.sheetStyle && <button type="button" className="button secondary" onClick={() => void useGame()}>{it.sheetStyleUseGame}</button>}
      <button type="button" className="button secondary" onClick={close}>{it.cancel}</button>
      <button type="button" className="button primary" onClick={() => void save()}>{it.save}</button>
    </div>
  </Modal>;
}
