import {
  DEFAULT_PERIO_THRESHOLDS,
  type PerioExamDetail,
  type PerioSite,
  type PerioThresholds,
  type SavePerioMeasuresInput,
} from './perio-api';

/**
 * Modelo de la rejilla del periodontograma (DX-007): orden de dientes y
 * sitios, captura rápida por teclado y borrador local. Todo puro para poder
 * probarlo sin DOM.
 */

/** Arcada superior en orden de lectura: del 18 al 28. */
export const UPPER_TEETH: readonly number[] = [
  18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
];
/** Arcada inferior en orden de lectura: del 48 al 38. */
export const LOWER_TEETH: readonly number[] = [
  48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38,
];

export type PerioArch = 'upper' | 'lower';
export type PerioRow = 'buccal' | 'lingual';
export type PerioMeasure = 'probing' | 'recession';

export const ARCH_TEETH: Record<PerioArch, readonly number[]> = {
  upper: UPPER_TEETH,
  lower: LOWER_TEETH,
};


/** Cuadrantes FDI 1 y 2 (permanentes; 5 y 6 serían temporales, fuera de alcance). */
export function isUpperTooth(fdi: number): boolean {
  const quadrant = Math.floor(fdi / 10);
  return quadrant === 1 || quadrant === 2 || quadrant === 5 || quadrant === 6;
}

/** En los superiores la cara lingual se llama palatina. */
export function lingualLabel(upper: boolean): string {
  return upper ? 'Palatino' : 'Lingual';
}

/** Rótulo corto de un sitio («P» en vez de «L» en superiores). */
export function siteShortLabel(site: PerioSite, fdi: number): string {
  return isUpperTooth(fdi) ? site.replace('L', 'P') : site;
}

/**
 * Los tres sitios de una cara en el orden en que se VEN: el lado derecho del
 * paciente (cuadrantes 1 y 4) queda a la izquierda del gráfico, así que allí
 * va distal primero y mesial hacia la línea media; en 2 y 3, al revés.
 */
export function sitesForRow(fdi: number, row: PerioRow): PerioSite[] {
  const quadrant = Math.floor(fdi / 10);
  const rightSide = quadrant === 1 || quadrant === 4;
  const sites: PerioSite[] = row === 'buccal' ? ['MB', 'B', 'DB'] : ['ML', 'L', 'DL'];
  return rightSide ? [...sites].reverse() : sites;
}

export interface SiteCell {
  toothFdi: number;
  site: PerioSite;
}

/** Las 48 celdas (16 dientes x 3 sitios) de una fila, en orden visual. */
export function cellsInRow(arch: PerioArch, row: PerioRow): SiteCell[] {
  return ARCH_TEETH[arch].flatMap((toothFdi) =>
    sitesForRow(toothFdi, row).map((site) => ({ toothFdi, site })),
  );
}

export type ProbingTone = 'severe' | 'alert' | 'normal';

/**
 * Tono de un sondaje con los umbrales de la clínica (DX-066): ≥ severo,
 * ≥ alerta o normal. Sin umbrales, los de fábrica (4 y 6 mm).
 */
export function probingTone(
  value: number | null,
  thresholds: PerioThresholds = DEFAULT_PERIO_THRESHOLDS,
): ProbingTone {
  if (value === null) return 'normal';
  if (value >= thresholds.pdSevereMm) return 'severe';
  if (value >= thresholds.pdAlertMm) return 'alert';
  return 'normal';
}

/** Lo que el lector de pantalla oye tras el nombre de la celda (FE-038). */
export function probingToneLabel(tone: ProbingTone): string | null {
  if (tone === 'severe') return 'bolsa severa';
  if (tone === 'alert') return 'bolsa en alerta';
  return null;
}

/** Molares permanentes: 6, 7 y 8 de cada cuadrante. */
export function isMolar(fdi: number): boolean {
  const unit = fdi % 10;
  return unit >= 6 && unit <= 8;
}

/**
 * Sitios con furca (contrato DX-066 de la API): molares superiores en B,
 * MP (sitio `ML`) y DP (sitio `DL`); molares inferiores en B y L; el resto,
 * ninguno. Por cara: la vestibular solo B; la palatina/lingual, MP+DP o L.
 */
export function furcationSites(fdi: number, row?: PerioRow): PerioSite[] {
  if (!isMolar(fdi)) return [];
  const sites: PerioSite[] = isUpperTooth(fdi) ? ['B', 'ML', 'DL'] : ['B', 'L'];
  if (row === undefined) return sites;
  return sites.filter((s) => (row === 'buccal' ? s === 'B' : s !== 'B'));
}

export function isFurcationSite(fdi: number, site: PerioSite): boolean {
  return furcationSites(fdi).includes(site);
}

/** Rótulo de la furca de un sitio: «B», «MP», «DP» o «L». */
export function furcationSiteLabel(fdi: number, site: PerioSite): string {
  if (site === 'ML' && isUpperTooth(fdi)) return 'MP';
  if (site === 'DL' && isUpperTooth(fdi)) return 'DP';
  return siteShortLabel(site, fdi);
}

/** NIC (CAL) = sondaje + recesión; sin recesión se asume margen en la UAC. */
export function calFor(site: {
  probingMm: number | null;
  recessionMm: number | null;
}): number | null {
  if (site.probingMm === null) return null;
  return Math.max(0, site.probingMm + (site.recessionMm ?? 0));
}

export type PendingPrefix = '' | '-' | '+';

export interface KeyResult {
  value: number | null;
  advance: boolean;
  pending: PendingPrefix;
}

/**
 * Captura rápida: un dígito fija el valor y salta al sitio siguiente. «-»
 * prepara un negativo (recesión con margen coronal a la UAC) y «+» suma 10
 * para 10–19 mm. Retroceso/Supr limpian. `null` = tecla no manejada.
 */
export function applyKey(
  key: string,
  current: number | null,
  pending: PendingPrefix,
): KeyResult | null {
  if (/^[0-9]$/.test(key)) {
    const digit = Number(key);
    // La recesión negativa llega como mucho a -5 mm (rango de la API).
    if (pending === '-' && digit > 5) return { value: current, advance: false, pending: '' };
    const value = pending === '-' ? -digit : pending === '+' ? 10 + digit : digit;
    return { value, advance: true, pending: '' };
  }
  if (key === '-' || key === '+') {
    return { value: current, advance: false, pending: key };
  }
  if (key === 'Backspace' || key === 'Delete') {
    return { value: null, advance: false, pending: '' };
  }
  return null;
}

/**
 * Texto que llega por `beforeinput`/`input` (teclado virtual del móvil, que no
 * siempre emite `keydown` con la tecla real): cada carácter pasa por
 * `applyKey` como si fuera una pulsación. `null` si nada era una tecla válida.
 */
export function applyText(
  text: string,
  current: number | null,
  pending: PendingPrefix,
): KeyResult | null {
  let result: KeyResult | null = null;
  let value = current;
  let prefix = pending;
  for (const char of text) {
    const step = applyKey(char, value, prefix);
    if (!step) continue;
    result = step;
    value = step.value;
    prefix = step.pending;
  }
  return result;
}

export type FlagKey = 'bleeding' | 'suppuration' | 'plaque' | 'calculus';

/**
 * Tabindex itinerante de una fila de marcas (FE-038): la celda a la que va
 * el foco con ← → Inicio Fin, saltando las deshabilitadas (dientes omitidos).
 * `null` si la tecla no mueve o no hay a dónde ir.
 */
export function nextEnabledIndex(
  from: number,
  key: string,
  length: number,
  isDisabled: (index: number) => boolean,
): number | null {
  const scan = (start: number, step: 1 | -1): number | null => {
    for (let i = start; i >= 0 && i < length; i += step) if (!isDisabled(i)) return i;
    return null;
  };
  switch (key) {
    case 'ArrowRight':
      return scan(from + 1, 1);
    case 'ArrowLeft':
      return scan(from - 1, -1);
    case 'Home':
      return scan(0, 1);
    case 'End':
      return scan(length - 1, -1);
    default:
      return null;
  }
}

export interface CellRef {
  arch: PerioArch;
  row: PerioRow;
  measure: PerioMeasure;
  /** 0..47 dentro de la fila. */
  index: number;
}

const ROW_LENGTH = 48;

/**
 * `next`/`prev`: paso del recorrido en S (autoavance tras un dígito).
 * `left`/`right`: la celda vecina EN PANTALLA dentro de la misma fila.
 * `up`/`down`: misma columna en la fila de arriba o de abajo, cruzando de
 * arcada (vestibular sup. → palatino sup. → vestibular inf. → lingual inf.).
 */
export type FocusMove = 'next' | 'prev' | 'left' | 'right' | 'up' | 'down';

interface PathLeg {
  arch: PerioArch;
  row: PerioRow;
  /** +1 = de izquierda a derecha en pantalla (índice creciente); -1 = al revés. */
  dir: 1 | -1;
}

/**
 * Recorrido en S fijo del sondaje (DX-403), el clásico de periodoncia, sin
 * levantar la sonda al cambiar de cara ni de arcada:
 *
 *   1. Superior vestibular, 18 → 28 (izquierda a derecha en pantalla).
 *   2. Superior palatino,   28 → 18 (vuelve de derecha a izquierda).
 *   3. Inferior lingual,    48 → 38 (del 18 se baja al 48, de izquierda a derecha).
 *   4. Inferior vestibular, 38 → 48 (vuelve de derecha a izquierda).
 *
 * Dentro de cada diente los sitios van en el orden en que se ven (distal y
 * mesial según el lado, ver `sitesForRow`). Sondaje y recesión siguen el mismo
 * recorrido, cada uno en su fila de medida. Los dientes omitidos se saltan.
 */
export const S_PATH: readonly PathLeg[] = [
  { arch: 'upper', row: 'buccal', dir: 1 },
  { arch: 'upper', row: 'lingual', dir: -1 },
  { arch: 'lower', row: 'lingual', dir: 1 },
  { arch: 'lower', row: 'buccal', dir: -1 },
];

/** Filas de arriba abajo tal como se ven las dos arcadas, para ↑ y ↓. */
const VISUAL_ROWS: readonly { arch: PerioArch; row: PerioRow }[] = [
  { arch: 'upper', row: 'buccal' },
  { arch: 'upper', row: 'lingual' },
  { arch: 'lower', row: 'buccal' },
  { arch: 'lower', row: 'lingual' },
];

const PATH_LENGTH = S_PATH.length * ROW_LENGTH;

/** Posición 0..191 de una celda en el recorrido en S. */
export function pathPosition(ref: CellRef): number {
  const leg = S_PATH.findIndex((l) => l.arch === ref.arch && l.row === ref.row);
  const offset = S_PATH[leg].dir === 1 ? ref.index : ROW_LENGTH - 1 - ref.index;
  return leg * ROW_LENGTH + offset;
}

function cellAtPosition(position: number, measure: PerioMeasure): CellRef {
  const leg = S_PATH[Math.floor(position / ROW_LENGTH)];
  const offset = position % ROW_LENGTH;
  const index = leg.dir === 1 ? offset : ROW_LENGTH - 1 - offset;
  return { arch: leg.arch, row: leg.row, measure, index };
}

/** El diente de una celda. */
export function toothOfCell(ref: CellRef): number {
  return cellsInRow(ref.arch, ref.row)[ref.index].toothFdi;
}

function oneStep(from: CellRef, move: FocusMove): CellRef | null {
  switch (move) {
    case 'next':
    case 'prev': {
      const position = pathPosition(from) + (move === 'next' ? 1 : -1);
      if (position < 0 || position >= PATH_LENGTH) return null;
      return cellAtPosition(position, from.measure);
    }
    case 'right':
      return from.index < ROW_LENGTH - 1 ? { ...from, index: from.index + 1 } : null;
    case 'left':
      return from.index > 0 ? { ...from, index: from.index - 1 } : null;
    case 'up':
    case 'down': {
      const at = VISUAL_ROWS.findIndex((r) => r.arch === from.arch && r.row === from.row);
      const to = VISUAL_ROWS[at + (move === 'down' ? 1 : -1)];
      return to ? { ...from, ...to } : null;
    }
  }
}

/**
 * Siguiente celda para `move`, o `null` si no hay a dónde ir. En el recorrido
 * (`next`/`prev`) y en la fila (`left`/`right`) se saltan las celdas de los
 * dientes para los que `isSkipped` dice que sí (omitidos/ausentes); ↑ y ↓
 * conservan la columna aunque caiga en un omitido.
 */
export function moveFocus(
  from: CellRef,
  move: FocusMove,
  isSkipped: (toothFdi: number) => boolean = () => false,
): CellRef | null {
  let next = oneStep(from, move);
  if (move === 'up' || move === 'down') return next;
  while (next && isSkipped(toothOfCell(next))) next = oneStep(next, move);
  return next;
}

export interface SiteValues {
  probingMm: number | null;
  recessionMm: number | null;
  furcation: number | null;
  bleeding: boolean;
  suppuration: boolean;
  plaque: boolean;
  calculus: boolean;
}

export interface ToothValues {
  mobility: number | null;
  skipped: boolean;
}

export const EMPTY_SITE: SiteValues = {
  probingMm: null,
  recessionMm: null,
  furcation: null,
  bleeding: false,
  suppuration: false,
  plaque: false,
  calculus: false,
};

export const EMPTY_TOOTH: ToothValues = { mobility: null, skipped: false };

export interface PerioDraft {
  /** Clave `${diente}:${sitio}`. */
  sites: Map<string, SiteValues>;
  teeth: Map<number, ToothValues>;
}

export function siteKey(toothFdi: number, site: PerioSite): string {
  return `${toothFdi}:${site}`;
}

export function emptyDraft(): PerioDraft {
  return { sites: new Map(), teeth: new Map() };
}

export function draftFromExam(exam: Pick<PerioExamDetail, 'sites' | 'teeth'>): PerioDraft {
  const draft = emptyDraft();
  for (const s of exam.sites) {
    draft.sites.set(siteKey(s.toothFdi, s.site), {
      probingMm: s.probingMm,
      recessionMm: s.recessionMm,
      furcation: s.furcation,
      bleeding: s.bleeding,
      suppuration: s.suppuration,
      plaque: s.plaque,
      calculus: s.calculus,
    });
  }
  for (const t of exam.teeth) {
    draft.teeth.set(t.toothFdi, { mobility: t.mobility, skipped: t.skipped });
  }
  return draft;
}

/**
 * Sitios con una furca guardada donde ya no se admite (exámenes de antes de
 * DX-066: la web la ponía en B/L de todos los dientes). Viajan con el próximo
 * guardado con `furcation: null`.
 */
export function legacyFurcationKeys(draft: PerioDraft): string[] {
  const keys: string[] = [];
  for (const [key, values] of draft.sites) {
    if (values.furcation === null) continue;
    const [tooth, site] = key.split(':');
    if (!isFurcationSite(Number(tooth), site as PerioSite)) keys.push(key);
  }
  return keys;
}

/** Solo lo tocado viaja al servidor; lo tocado y vacío limpia la celda. */
export function toSavePayload(
  draft: PerioDraft,
  dirtySites: ReadonlySet<string>,
  dirtyTeeth: ReadonlySet<number>,
): SavePerioMeasuresInput {
  const sites = [...dirtySites].map((key) => {
    const [tooth, site] = key.split(':');
    const values = draft.sites.get(key) ?? EMPTY_SITE;
    const toothFdi = Number(tooth);
    return {
      toothFdi,
      site: site as PerioSite,
      ...values,
      // DX-066: la API rechaza (400) la furca fuera de B/MP/DP/L de molares;
      // un valor heredado ahí se limpia al guardar.
      furcation: isFurcationSite(toothFdi, site as PerioSite) ? values.furcation : null,
    };
  });
  const teeth = [...dirtyTeeth].map((toothFdi) => ({
    toothFdi,
    ...(draft.teeth.get(toothFdi) ?? EMPTY_TOOTH),
  }));
  return { sites, teeth };
}

export interface DraftIndices {
  sitesExamined: number;
  bopPercent: number;
  plaquePercent: number;
  sites4mmOrMore: number;
  sites6mmOrMore: number;
  sitesAlertOrMore: number;
  sitesSevereOrMore: number;
}

/**
 * Mismos índices que calcula la API (computePerioIndices), en vivo sobre el
 * borrador: % BOP, % placa, sitios ≥4 y ≥6 mm y ≥ alerta / ≥ severo con los
 * umbrales de la clínica (DX-066), sin dientes omitidos.
 */
export function computeDraftIndices(
  draft: PerioDraft,
  thresholds: PerioThresholds = DEFAULT_PERIO_THRESHOLDS,
): DraftIndices {
  let examined = 0;
  let bop = 0;
  let plaque = 0;
  let deep4 = 0;
  let deep6 = 0;
  let alert = 0;
  let severe = 0;
  for (const [key, s] of draft.sites) {
    const tooth = Number(key.split(':')[0]);
    if (draft.teeth.get(tooth)?.skipped) continue;
    const hasData = s.probingMm !== null || s.bleeding || s.suppuration || s.plaque || s.calculus;
    if (!hasData) continue;
    examined += 1;
    if (s.bleeding) bop += 1;
    if (s.plaque) plaque += 1;
    if ((s.probingMm ?? 0) >= 4) deep4 += 1;
    if ((s.probingMm ?? 0) >= 6) deep6 += 1;
    if ((s.probingMm ?? 0) >= thresholds.pdAlertMm) alert += 1;
    if ((s.probingMm ?? 0) >= thresholds.pdSevereMm) severe += 1;
  }
  const pct = (n: number) => (examined === 0 ? 0 : Math.round((n / examined) * 1000) / 10);
  return {
    sitesExamined: examined,
    bopPercent: pct(bop),
    plaquePercent: pct(plaque),
    sites4mmOrMore: deep4,
    sites6mmOrMore: deep6,
    sitesAlertOrMore: alert,
    sitesSevereOrMore: severe,
  };
}

/** Diferencia de sondaje respecto al examen anterior. */
export function probingTrend(
  current: number | null,
  previous: number | null,
): 'better' | 'worse' | 'same' | null {
  if (current === null || previous === null) return null;
  if (current < previous) return 'better';
  if (current > previous) return 'worse';
  return 'same';
}

function siteHasData(s: SiteValues): boolean {
  return (
    s.probingMm !== null ||
    s.recessionMm !== null ||
    s.furcation !== null ||
    s.bleeding ||
    s.suppuration ||
    s.plaque ||
    s.calculus
  );
}

export interface AbsentDefaults {
  /** El borrador con los ausentes omitidos. */
  draft: PerioDraft;
  /** Dientes omitidos aquí, aún sin guardar: viajan con el próximo guardado. */
  implied: number[];
}

/**
 * DX-403: los dientes ausentes en el odontograma se omiten por defecto. Solo
 * se toca un diente del que el examen no dice nada todavía (sin fila de
 * diente y sin ningún dato en sus sitios): si alguien lo incluyó u omitió a
 * mano, o ya lo sondó, manda lo del examen. Así «Incluir diente 18» se
 * respeta, porque deja una fila con `skipped: false`.
 */
export function withAbsentTeeth(draft: PerioDraft, absent: ReadonlySet<number>): AbsentDefaults {
  const implied: number[] = [];
  for (const fdi of [...absent].sort((a, b) => a - b)) {
    if (draft.teeth.has(fdi)) continue;
    const touched = [...draft.sites].some(
      ([key, values]) => Number(key.split(':')[0]) === fdi && siteHasData(values),
    );
    if (!touched) implied.push(fdi);
  }
  if (implied.length === 0) return { draft, implied };
  const teeth = new Map(draft.teeth);
  for (const fdi of implied) teeth.set(fdi, { ...EMPTY_TOOTH, skipped: true });
  return { draft: { sites: draft.sites, teeth }, implied };
}
