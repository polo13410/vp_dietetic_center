import type { LayoutSize } from '@vp/types';

/**
 * From which screen width the blocks of a tab sit side by side. `md`: two per row on a tablet in
 * portrait (a third, a half or two thirds are all a half there), then the 12 columns from `lg`.
 * `lg`: one per row until `lg`. Below that, every block takes the whole width (phones).
 */
export type GridProfile = 'md' | 'lg';

export const SIZE_LABELS: Record<LayoutSize, string> = {
  S: 'Petit (un tiers)',
  M: 'Moyen (une moitié)',
  L: 'Grand (deux tiers)',
  full: 'Pleine largeur',
};

const COLUMNS = 12;
const LG_SPAN: Record<LayoutSize, number> = { S: 4, M: 6, L: 8, full: 12 };
const MD_SPAN: Record<LayoutSize, number> = { S: 6, M: 6, L: 6, full: 12 };

// Written out in full so Tailwind finds them
const MD_CLASS: Record<number, string> = { 6: 'md:col-span-6', 12: 'md:col-span-12' };
const LG_CLASS: Record<number, string> = {
  4: 'lg:col-span-4',
  6: 'lg:col-span-6',
  8: 'lg:col-span-8',
  12: 'lg:col-span-12',
};

/**
 * The spans of the blocks, in order, on a 12-column row: a block left alone on its row (the next
 * one does not fit beside it, or it is the last) takes the whole width, so no gap is left beside
 * it. That is how the tabs were laid out before they could be customised (« À faire » under two
 * pairs on a tablet, a single growth chart).
 */
export function fillRows(spans: readonly number[]): number[] {
  const result = [...spans];
  let used = 0;
  spans.forEach((span, i) => {
    if (used + span > COLUMNS) used = 0;
    const startsRow = used === 0;
    used += span;
    const next = spans[i + 1];
    if (startsRow && span < COLUMNS && (next === undefined || used + next > COLUMNS)) {
      result[i] = COLUMNS;
      used = COLUMNS;
    }
  });
  return result;
}

/** The grid classes of each shown block, in order: whole width on a phone, her sizes above. */
export function blockClasses(sizes: readonly LayoutSize[], profile: GridProfile): string[] {
  const lg = fillRows(sizes.map((s) => LG_SPAN[s]));
  const md = profile === 'md' ? fillRows(sizes.map((s) => MD_SPAN[s])) : null;
  return sizes.map((_, i) => ['col-span-12', md && MD_CLASS[md[i]], LG_CLASS[lg[i]]].filter(Boolean).join(' '));
}
