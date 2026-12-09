/**
 * @file User-owned sheet styles: section layout and theme layered over an immutable system.
 * @remarks A style never changes the imported system; it only orders, hides and sizes
 * its top-level sections and picks a visual theme.
 */
import { z } from 'zod';

export const sheetThemePresets = ['polysheet', 'pergamena', 'notte', 'contrasto'] as const;
export const sheetFonts = ['serif', 'sans', 'mono'] as const;
export const sheetDensities = ['comfortable', 'compact'] as const;

export const sheetStyleSchema = z.object({
  sections: z.array(z.object({
    id: z.string().min(1).max(500),
    hidden: z.boolean().optional(),
    half: z.boolean().optional()
  }).strict()).max(500),
  theme: z.object({
    preset: z.enum(sheetThemePresets),
    // Hex only: the value reaches a CSS custom property.
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    font: z.enum(sheetFonts).optional(),
    density: z.enum(sheetDensities).optional()
  }).strict()
}).strict();

export type SheetStyle = z.infer<typeof sheetStyleSchema>;
export type SheetStyleSection = SheetStyle['sections'][number];

export const defaultSheetStyle: SheetStyle = { sections: [], theme: { preset: 'polysheet' } };

/** Character style wins over the game style, which wins over the default. */
export function resolveSheetStyle(systemId: string, styles: Record<string, SheetStyle> | undefined, character?: SheetStyle): SheetStyle {
  return character ?? styles?.[systemId] ?? defaultSheetStyle;
}

/**
 * Apply a style's order to the system's sections. Ids the system no longer has are
 * dropped; sections the style does not know yet are appended, visible, in source order.
 */
export function orderSections<T extends { id: string }>(sections: T[], style: SheetStyle): { section: T; layout: SheetStyleSection }[] {
  const byId = new Map(sections.map(section => [section.id, section]));
  const known = style.sections.filter(entry => byId.has(entry.id));
  const seen = new Set(known.map(entry => entry.id));
  return [
    ...known.map(layout => ({ section: byId.get(layout.id)!, layout })),
    ...sections.filter(section => !seen.has(section.id)).map(section => ({ section, layout: { id: section.id } }))
  ];
}
