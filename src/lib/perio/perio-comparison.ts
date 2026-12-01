import type { PerioComparison, PerioComparisonSite, PerioExamSummary } from './perio-api';

/**
 * Comparación de 2 a 4 exámenes FINAL (DX-066). La API calcula los Δ y si un
 * sitio empeora o mejora (≥ 2 mm, PD o NIC, último frente al primero); aquí
 * solo se elige qué comparar, se filtra y se formatea.
 */

export const MIN_COMPARE = 2;
export const MAX_COMPARE = 4;

/** Los FINAL del histórico, del más reciente al más antiguo (el orden de la lista). */
export function finalExams(exams: readonly PerioExamSummary[]): PerioExamSummary[] {
  return exams.filter((e) => e.status === 'FINAL');
}

/** Selección inicial: los dos FINAL más recientes. */
export function defaultSelection(exams: readonly PerioExamSummary[]): string[] {
  return finalExams(exams)
    .slice(0, MIN_COMPARE)
    .map((e) => e.id);
}

/**
 * Marca o desmarca un examen. Con 4 marcados no entra un quinto (la casilla
 * va deshabilitada); desmarcar por debajo de 2 sí se deja: la pantalla avisa.
 */
export function toggleSelection(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((s) => s !== id);
  if (selected.length >= MAX_COMPARE) return [...selected];
  return [...selected, id];
}

export function selectionIsValid(selected: readonly string[]): boolean {
  return selected.length >= MIN_COMPARE && selected.length <= MAX_COMPARE;
}

export type SiteFilter = 'all' | 'worsened' | 'improved';

export function filterSites(sites: readonly PerioComparisonSite[], filter: SiteFilter): PerioComparisonSite[] {
  if (filter === 'worsened') return sites.filter((s) => s.worsened);
  if (filter === 'improved') return sites.filter((s) => s.improved);
  return [...sites];
}

export function countSites(sites: readonly PerioComparisonSite[]): { worsened: number; improved: number } {
  let worsened = 0;
  let improved = 0;
  for (const s of sites) {
    if (s.worsened) worsened += 1;
    if (s.improved) improved += 1;
  }
  return { worsened, improved };
}

/** «+2», «−1» (signo menos tipográfico), «0»; vacío sin dato. Positivo = empeora. */
export function formatDelta(delta: number | null | undefined): string {
  if (delta === null || delta === undefined) return '';
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${Math.abs(delta)}`;
  return '0';
}

/**
 * Tono de un Δ: empeora o mejora a partir de `worseningMm` (2 mm). Por debajo
 * no se marca (el ruido de la sonda es de ±1 mm).
 */
export function deltaTone(delta: number | null | undefined, worseningMm: number): 'worse' | 'better' | null {
  if (delta === null || delta === undefined) return null;
  if (delta >= worseningMm) return 'worse';
  if (delta <= -worseningMm) return 'better';
  return null;
}

/** Rótulo del sitio con «P» en superiores (como la carta): «16 MP», «36 L». */
export function comparisonSiteLabel(site: Pick<PerioComparisonSite, 'toothFdi' | 'site'>): string {
  const quadrant = Math.floor(site.toothFdi / 10);
  const upper = quadrant === 1 || quadrant === 2;
  return `${site.toothFdi} ${upper ? site.site.replace('L', 'P') : site.site}`;
}

export interface EvolutionPoint {
  examId: string;
  examDate: string;
  bopPercent: number;
  sitesAlertOrMore: number;
  sitesSevereOrMore: number;
}

/** Serie de evolución (los índices de cada examen, del más antiguo al más reciente). */
export function evolutionPoints(comparison: Pick<PerioComparison, 'exams'>): EvolutionPoint[] {
  return comparison.exams.map((e) => ({
    examId: e.id,
    examDate: e.examDate,
    bopPercent: e.indices.bopPercent,
    sitesAlertOrMore: e.indices.sitesAlertOrMore,
    sitesSevereOrMore: e.indices.sitesSevereOrMore,
  }));
}

/**
 * Tope «redondo» del eje Y para conteos: 4, 6, 10, 20, 40, 60, 100… ≥ `max`.
 * Siempre par, para que la línea de en medio caiga en un entero (mínimo 4:
 * una serie en 0 no se pega al techo).
 */
export function niceCeiling(max: number): number {
  const target = Math.max(4, Math.ceil(max));
  const magnitude = 10 ** Math.floor(Math.log10(target));
  for (const step of [1, 2, 4, 6, 10]) {
    const value = step * magnitude;
    if (value >= target && value % 2 === 0) return value;
  }
  return 10 * magnitude;
}
