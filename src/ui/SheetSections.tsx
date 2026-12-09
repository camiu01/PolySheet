/** @file Sheet content in the user's style order, with keyboard-accessible section shortcuts. */
import { createEvaluator } from '../engine/formulas';
import { object, type StoredSystem } from '../domain/model';
import { defaultSheetStyle, orderSections, type SheetStyle } from '../domain/sheet-style';
import { RenderView, textValue, type RenderContext } from './renderer';
import { readableId } from './view-support';
import { it } from './it';

type Sections = StoredSystem['definition']['character_sheet_sections'];
type Evaluator = ReturnType<typeof createEvaluator>;

/** The source title of a section, or its readable id; null when the source hides it. */
export function sectionLabel(section: Sections[number], evaluator: Evaluator): string | null {
  try {
    const node = object(section.view);
    if (node.is_visible != null && evaluator.evaluate(node.is_visible) === false) return null;
    if (!Array.isArray(node.header)) return readableId(section.id);
    const title = node.header.map(item => object(item)).find(v => v.type === 'text' && ['title', 'headline', 'section'].includes(String(v.style)));
    const label = title?.text ? textValue(evaluator.evaluate(title.text)) : '';
    return label || readableId(section.id);
  } catch { return readableId(section.id); }
}

export function sheetEvaluator(context: RenderContext) {
  return createEvaluator(context.stats, context.values, undefined, {
    ...context, variables: { $edit_mode: false, ...context.variables }
  });
}

/** Read source titles without inventing labels or changing source content; the style only orders, hides and sizes. */
export function SheetSections({ sections, context, style = defaultSheetStyle }: {
  sections: Sections; context: RenderContext; style?: SheetStyle;
}) {
  const evaluator = sheetEvaluator(context);
  const shown = orderSections(sections, style).filter(entry => !entry.layout.hidden);
  const links = shown.flatMap(({ section }) => {
    const node = object(section.view);
    if (!Array.isArray(node.header)) return [];
    const label = sectionLabel(section, evaluator);
    return label === null ? [] : [{ id: `sheet-section-${sections.indexOf(section)}`, label }];
  });
  return <>
    {links.length > 1 && <nav className="sheet-navigation" aria-label={it.sheetSections}>
      <div className="sheet-navigation-links">{links.map(link => <a key={link.id} href={`#${link.id}`}>{link.label}</a>)}
        <a href="#sheet-base-values">{it.baseValuesShort}</a>
        <a href="#sheet-related-resources">{it.assigned}</a>
      </div>
    </nav>}
    <div className="sheet-sections">
      {shown.map(({ section, layout }) => <div className={`sheet-anchor${layout.half ? ' sheet-half' : ''}`}
        id={`sheet-section-${sections.indexOf(section)}`} tabIndex={-1} key={section.id}>
        <RenderView input={section.view} context={context} />
      </div>)}
    </div>
  </>;
}
