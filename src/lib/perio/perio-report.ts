import type { PerioExamDetail, PerioThresholds } from './perio-api';

/**
 * Informe del periodontograma para el paciente (DX-066): un semáforo por
 * sextante en lenguaje llano y la comparación con el examen anterior. Puro,
 * para probarlo sin DOM.
 */

export type SextantId = 1 | 2 | 3 | 4 | 5 | 6;

export interface Sextant {
  id: SextantId;
  /** Nombre llano: «Arriba, lado derecho». */
  name: string;
  /** Dientes FDI, en el orden en que se ven. */
  teeth: readonly number[];
}

/**
 * Los seis sextantes, en el orden en que se ven al mirar la boca de frente:
 * arriba de derecha (del paciente) a izquierda y abajo de izquierda a derecha
 * en pantalla (48 → 38).
 */
export const SEXTANTS: readonly Sextant[] = [
  { id: 1, name: 'Arriba, lado derecho', teeth: [18, 17, 16, 15, 14] },
  { id: 2, name: 'Arriba, dientes de delante', teeth: [13, 12, 11, 21, 22, 23] },
  { id: 3, name: 'Arriba, lado izquierdo', teeth: [24, 25, 26, 27, 28] },
  { id: 6, name: 'Abajo, lado derecho', teeth: [48, 47, 46, 45, 44] },
  { id: 5, name: 'Abajo, dientes de delante', teeth: [43, 42, 41, 31, 32, 33] },
  { id: 4, name: 'Abajo, lado izquierdo', teeth: [34, 35, 36, 37, 38] },
];

/** Verde, ámbar, rojo y gris (sin revisar). */
export type SextantStatus = 'healthy' | 'watch' | 'treat' | 'none';

/**
 * Sangrado al sondaje por encima del cual un sextante sin bolsas pasa a
 * «vigilar» (> 10 %: el umbral habitual de encía estable).
 */
export const BLEEDING_WATCH_PERCENT = 10;

const RANK: Record<Exclude<SextantStatus, 'none'>, number> = { healthy: 0, watch: 1, treat: 2 };

export interface SextantSummary {
  sextant: Sextant;
  status: SextantStatus;
  sitesExamined: number;
  bleedingSites: number;
  deepestMm: number | null;
}

type ExamSites = Pick<PerioExamDetail, 'sites' | 'teeth'>;

/**
 * Estado de cada sextante: rojo si algún sitio llega al umbral severo; ámbar
 * si alguno llega al de alerta o sangra más del 10 % de los sitios; verde si
 * no; gris si no se examinó ningún sitio (todos omitidos o vacíos).
 */
export function sextantSummaries(exam: ExamSites, thresholds: PerioThresholds): SextantSummary[] {
  const skipped = new Set(exam.teeth.filter((t) => t.skipped).map((t) => t.toothFdi));
  return SEXTANTS.map((sextant) => {
    let examined = 0;
    let bleeding = 0;
    let deepest: number | null = null;
    for (const s of exam.sites) {
      if (!sextant.teeth.includes(s.toothFdi) || skipped.has(s.toothFdi)) continue;
      const hasData = s.probingMm !== null || s.bleeding || s.suppuration || s.plaque || s.calculus;
      if (!hasData) continue;
      examined += 1;
      if (s.bleeding) bleeding += 1;
      if (s.probingMm !== null) deepest = deepest === null ? s.probingMm : Math.max(deepest, s.probingMm);
    }
    let status: SextantStatus = 'none';
    if (examined > 0) {
      if (deepest !== null && deepest >= thresholds.pdSevereMm) status = 'treat';
      else if (
        (deepest !== null && deepest >= thresholds.pdAlertMm) ||
        (bleeding / examined) * 100 > BLEEDING_WATCH_PERCENT
      ) {
        status = 'watch';
      } else status = 'healthy';
    }
    return { sextant, status, sitesExamined: examined, bleedingSites: bleeding, deepestMm: deepest };
  });
}

/** El peor sextante revisado (el resumen de la cabecera); `none` si no se revisó ninguno. */
export function overallStatus(summaries: readonly Pick<SextantSummary, 'status'>[]): SextantStatus {
  let worst: SextantStatus = 'none';
  for (const { status } of summaries) {
    if (status === 'none') continue;
    if (worst === 'none' || RANK[status] > RANK[worst]) worst = status;
  }
  return worst;
}

export type Trend = 'better' | 'worse' | 'same';

/** Cómo cambió un sextante frente al examen anterior; `null` si falta uno de los dos. */
export function sextantTrend(now: SextantStatus, before: SextantStatus | null): Trend | null {
  if (before === null || now === 'none' || before === 'none') return null;
  if (RANK[now] < RANK[before]) return 'better';
  if (RANK[now] > RANK[before]) return 'worse';
  return 'same';
}

/** Cambio de un índice donde menos es mejor (sangrado, bolsas). */
export function indexTrend(now: number, before: number | null): Trend | null {
  if (before === null) return null;
  if (now < before) return 'better';
  if (now > before) return 'worse';
  return 'same';
}

export const SEXTANT_STATUS_LABEL: Record<SextantStatus, string> = {
  healthy: 'Bien',
  watch: 'Vigilar',
  treat: 'Necesita tratamiento',
  none: 'Sin revisar',
};

export const SEXTANT_STATUS_HINT: Record<SextantStatus, string> = {
  healthy: 'Encía sana: sin bolsas y casi sin sangrado.',
  watch: 'Hay algo de sangrado o alguna bolsa que conviene vigilar.',
  treat: 'Hay bolsas profundas que necesitan tratamiento.',
  none: 'No se revisó en este examen.',
};

export const TREND_LABEL: Record<Trend, string> = {
  better: 'Mejor que antes',
  worse: 'Peor que antes',
  same: 'Igual que antes',
};
