/**
 * The customisable tabs of the patient's file and their blocks: the whitelist of every layout the
 * API accepts in her saved preferences. A copy of PATIENT_LAYOUTS in packages/types (the API
 * cannot import that package at run time); patient-layout.spec.ts checks the two stay the same.
 * A layout is a display preference only: block ids, widths and whether a block is hidden, never
 * anything about a patient.
 */
export const LAYOUT_SIZES = ['S', 'M', 'L', 'full'] as const;
export type LayoutSize = (typeof LAYOUT_SIZES)[number];

export interface LayoutBlockDef {
  id: string;
  title: string;
  sizes: readonly LayoutSize[];
  size: LayoutSize;
  hidden: boolean;
  hideable: boolean;
}

export interface LayoutBlock {
  id: string;
  size: LayoutSize;
  hidden: boolean;
  chart?: ChartTile;
}

/** Copy of ChartTile / readChartTile (@vp/types): a chart pinned on a dashboard. */
export interface ChartTile {
  title: string;
  source: string;
  metric: string;
  x: string;
  breakdown?: string;
  range: string;
}
const CHART_KEY = /^[a-zA-Z]{1,40}$/;
const CHART_RANGE = /^[a-z0-9.-]{2,30}$/;
export const MAX_TILE_TITLE = 80;

export function readChartTile(value: unknown): ChartTile | null {
  if (!value || typeof value !== 'object') return null;
  const { title, source, metric, x, breakdown, range } = value as Record<string, unknown>;
  const key = (v: unknown): v is string => typeof v === 'string' && CHART_KEY.test(v);
  if (typeof title !== 'string' || !title.trim() || title.length > MAX_TILE_TITLE) return null;
  if (!key(source) || !key(metric) || !key(x) || (breakdown !== undefined && !key(breakdown))) return null;
  if (typeof range !== 'string' || !CHART_RANGE.test(range)) return null;
  return { title: title.trim(), source, metric, x, ...(breakdown !== undefined && { breakdown }), range };
}

const ANY_SIZE = ['S', 'M', 'L', 'full'] as const;
const NOT_SMALL = ['M', 'L', 'full'] as const;

export const PATIENT_LAYOUTS = {
  recapitulatif: [
    { id: 'allergies', title: 'Allergies', sizes: ['full'], size: 'full', hidden: false, hideable: false },
    { id: 'identity', title: 'Patient', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'keyFigures', title: 'Chiffres clés', sizes: NOT_SMALL, size: 'L', hidden: false, hideable: true },
    { id: 'lastSession', title: 'Dernière séance', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'aversions', title: 'Aversions et goûts', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'todo', title: 'À faire et prise en charge', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'gpReports', title: 'Compte rendu au médecin', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
  ],
  dossier: [
    { id: 'identity', title: 'Patient', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'baseMeasures', title: 'Mesures', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'file:HEALTH', title: 'Santé, maladies', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:FAMILY_HISTORY', title: 'Antécédents familiaux', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:PSYCHOLOGY', title: 'Psy', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:PHYSICAL_ACTIVITY', title: 'Activité physique et sportive', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:WEIGHT_HISTORY', title: 'Histoire du poids et régimes', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:ALLERGIES', title: 'Allergies', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: false },
    { id: 'file:BLOOD_GLUCOSE', title: 'Glycémie', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:CHOLESTEROL_TRIGLYCERIDES', title: 'Cholestérol et triglycérides', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:AVERSIONS', title: 'Aversions', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'file:TASTES', title: 'Goûts', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
  ],
  mesures: [
    { id: 'weight', title: 'Poids', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'bmi', title: 'IMC', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'corpulence', title: 'IMC de l’enfant selon l’âge', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'height', title: 'Taille', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'extras', title: 'Mesures complémentaires', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'timeline', title: 'Toutes les mesures', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
  ],
  // The admin's security dashboard (Journal d’accès › Surveillance): not a patient's file, same grid
  audit: [
    { id: 'activity', title: 'Activité par jour', sizes: NOT_SMALL, size: 'L', hidden: false, hideable: true },
    { id: 'topPatients', title: 'Dossiers les plus consultés', sizes: ANY_SIZE, size: 'S', hidden: false, hideable: true },
    { id: 'heatmap', title: 'Heures d’activité', sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true },
    { id: 'networks', title: 'Réseaux', sizes: ANY_SIZE, size: 'M', hidden: false, hideable: true },
    { id: 'users', title: 'Utilisateurs', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
    { id: 'history', title: 'Historique des actions', sizes: NOT_SMALL, size: 'full', hidden: false, hideable: true },
  ],
  // Her charts on the home dashboard: only the ones she pins
  charts: [],
} as const satisfies Record<string, readonly LayoutBlockDef[]>;

export type LayoutTab = keyof typeof PATIENT_LAYOUTS;

export const LAYOUT_TABS = Object.keys(PATIENT_LAYOUTS) as LayoutTab[];
/** More than any tab has blocks: bounds what a request may hold */
export const MAX_LAYOUT_BLOCKS = 40;

/** Copies of CHART_LAYOUT_TABS, CHART_BLOCK_ID, MAX_CHART_TILES, chartBlockDef (@vp/types). */
export const CHART_LAYOUT_TABS: readonly LayoutTab[] = ['audit', 'charts'];
export const CHART_BLOCK_ID = /^chart:[a-z0-9]{1,24}$/;
export const MAX_CHART_TILES = 20;
export function chartBlockDef(id: string, chart: ChartTile): LayoutBlockDef {
  return { id, title: chart.title, sizes: NOT_SMALL, size: 'M', hidden: false, hideable: true };
}

export function isLayoutTab(value: unknown): value is LayoutTab {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PATIENT_LAYOUTS, value);
}

export function layoutBlockDef(tab: LayoutTab, id: unknown): LayoutBlockDef | undefined {
  return (PATIENT_LAYOUTS[tab] as readonly LayoutBlockDef[]).find((b) => b.id === id);
}

/**
 * Why a layout sent for a tab is refused, or null when it is valid: every block must be one of the
 * tab's, once, at a width it takes, and a block that cannot be hidden must be shown.
 */
export function layoutError(tab: LayoutTab, blocks: readonly LayoutBlock[]): string | null {
  const seen = new Set<string>();
  if (blocks.filter((b) => b.chart).length > MAX_CHART_TILES) return `Pas plus de ${MAX_CHART_TILES} graphiques par tableau de bord.`;
  for (const block of blocks) {
    if (block.chart || CHART_BLOCK_ID.test(block.id)) {
      if (!CHART_LAYOUT_TABS.includes(tab)) return 'Cet onglet ne prend pas de graphiques.';
      const chart = readChartTile(block.chart);
      if (!CHART_BLOCK_ID.test(block.id) || !chart) return 'Ce graphique est mal formé.';
      if (seen.has(block.id)) return 'Un bloc ne peut apparaître qu’une fois.';
      seen.add(block.id);
      if (!chartBlockDef(block.id, chart).sizes.includes(block.size)) return `Cette largeur n’est pas possible pour « ${chart.title} ».`;
      continue;
    }
    const def = layoutBlockDef(tab, block.id);
    if (!def) return 'Ce bloc n’existe pas dans cet onglet.';
    if (seen.has(def.id)) return 'Un bloc ne peut apparaître qu’une fois.';
    seen.add(def.id);
    if (!def.sizes.includes(block.size)) return `Cette largeur n’est pas possible pour « ${def.title} ».`;
    if (block.hidden && !def.hideable) return `« ${def.title} » ne peut pas être masqué.`;
  }
  return null;
}

/**
 * A saved layout of a tab with only what is still valid (a block may have gone since it was
 * saved). Null when nothing usable is saved. The same rules as readLayout in packages/types.
 */
export function readLayout(tab: LayoutTab, value: unknown): LayoutBlock[] | null {
  const blocks = value && typeof value === 'object' ? (value as { blocks?: unknown }).blocks : undefined;
  if (!Array.isArray(blocks)) return null;
  const seen = new Set<string>();
  const result: LayoutBlock[] = [];
  for (const raw of blocks) {
    if (!raw || typeof raw !== 'object') continue;
    const { id, size, hidden, chart: rawChart } = raw as { id?: unknown; size?: unknown; hidden?: unknown; chart?: unknown };
    const chart = readChartTile(rawChart);
    if (CHART_LAYOUT_TABS.includes(tab) && typeof id === 'string' && CHART_BLOCK_ID.test(id) && chart) {
      if (seen.has(id)) continue;
      seen.add(id);
      const def = chartBlockDef(id, chart);
      result.push({ id, size: def.sizes.includes(size as LayoutSize) ? (size as LayoutSize) : def.size, hidden: hidden === true, chart });
      continue;
    }
    const def = layoutBlockDef(tab, id);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    result.push({
      id: def.id,
      size: def.sizes.includes(size as LayoutSize) ? (size as LayoutSize) : def.size,
      hidden: def.hideable ? (typeof hidden === 'boolean' ? hidden : def.hidden) : false,
    });
  }
  return result.length > 0 ? result : null;
}
