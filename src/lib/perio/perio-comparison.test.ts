import {
  MAX_COMPARE,
  comparisonSiteLabel,
  countSites,
  defaultSelection,
  deltaTone,
  evolutionPoints,
  filterSites,
  finalExams,
  formatDelta,
  niceCeiling,
  selectionIsValid,
  toggleSelection,
} from './perio-comparison';
import type { PerioComparisonSite, PerioExamSummary } from './perio-api';

const INDICES = {
  sitesExamined: 6,
  bopPercent: 0,
  plaquePercent: 0,
  sites4mmOrMore: 0,
  sites6mmOrMore: 0,
  sitesAlertOrMore: 0,
  sitesSevereOrMore: 0,
};

function summary(id: string, status: 'DRAFT' | 'FINAL'): PerioExamSummary {
  return {
    id,
    tenantId: 't1',
    patientId: 'p1',
    providerId: 'u1',
    providerName: 'Dra. Perio',
    examDate: '2026-10-01',
    notes: null,
    status,
    finalizedAt: status === 'FINAL' ? '2026-10-01T15:00:00.000Z' : null,
    createdAt: '2026-10-01T15:00:00.000Z',
    updatedAt: '2026-10-01T15:00:00.000Z',
    indices: INDICES,
  };
}

function site(toothFdi: number, s: PerioComparisonSite['site'], worsened: boolean, improved: boolean): PerioComparisonSite {
  return { toothFdi, site: s, values: [], deltaProbingMm: null, deltaCalMm: null, worsened, improved };
}

describe('selección de 2 a 4 exámenes FINAL', () => {
  const list = [summary('d', 'DRAFT'), summary('a', 'FINAL'), summary('b', 'FINAL'), summary('c', 'FINAL')];

  it('solo se ofrecen los FINAL; por defecto, los dos más recientes', () => {
    expect(finalExams(list).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(defaultSelection(list)).toEqual(['a', 'b']);
  });

  it('marca y desmarca; con 4 no entra un quinto', () => {
    expect(toggleSelection(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleSelection(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggleSelection(['a', 'b', 'c', 'd'], 'e')).toEqual(['a', 'b', 'c', 'd']);
    expect(MAX_COMPARE).toBe(4);
  });

  it('válida entre 2 y 4', () => {
    expect(selectionIsValid(['a'])).toBe(false);
    expect(selectionIsValid(['a', 'b'])).toBe(true);
    expect(selectionIsValid(['a', 'b', 'c', 'd'])).toBe(true);
    expect(selectionIsValid(['a', 'b', 'c', 'd', 'e'])).toBe(false);
  });
});

describe('Δ por sitio', () => {
  it('signo tipográfico: +2, −1, 0 y vacío sin dato', () => {
    expect(formatDelta(2)).toBe('+2');
    expect(formatDelta(-1)).toBe('−1');
    expect(formatDelta(0)).toBe('0');
    expect(formatDelta(null)).toBe('');
  });

  it('resalta desde 2 mm: empeora (+) o mejora (−); ±1 no se marca', () => {
    expect(deltaTone(2, 2)).toBe('worse');
    expect(deltaTone(3, 2)).toBe('worse');
    expect(deltaTone(1, 2)).toBeNull();
    expect(deltaTone(-1, 2)).toBeNull();
    expect(deltaTone(-2, 2)).toBe('better');
    expect(deltaTone(null, 2)).toBeNull();
  });

  it('filtra y cuenta empeoran / mejoran (un sitio puede tener los dos)', () => {
    const sites = [site(16, 'MB', true, false), site(16, 'B', false, true), site(11, 'B', false, false), site(36, 'L', true, true)];
    expect(countSites(sites)).toEqual({ worsened: 2, improved: 2 });
    expect(filterSites(sites, 'worsened').map(comparisonSiteLabel)).toEqual(['16 MB', '36 L']);
    expect(filterSites(sites, 'improved').map(comparisonSiteLabel)).toEqual(['16 B', '36 L']);
    expect(filterSites(sites, 'all')).toHaveLength(4);
  });

  it('rótulo con «P» en superiores (MP/DP) y «L» en inferiores', () => {
    expect(comparisonSiteLabel({ toothFdi: 16, site: 'ML' })).toBe('16 MP');
    expect(comparisonSiteLabel({ toothFdi: 26, site: 'DL' })).toBe('26 DP');
    expect(comparisonSiteLabel({ toothFdi: 36, site: 'DL' })).toBe('36 DL');
  });
});

describe('evolución', () => {
  it('un punto por examen, en el orden de la API (ascendente)', () => {
    const exams = [
      { id: 'a', examDate: '2026-01-10', indices: { ...INDICES, bopPercent: 40, sitesAlertOrMore: 12, sitesSevereOrMore: 3 } },
      { id: 'b', examDate: '2026-07-10', indices: { ...INDICES, bopPercent: 18, sitesAlertOrMore: 5, sitesSevereOrMore: 1 } },
    ];
    expect(evolutionPoints({ exams } as never)).toEqual([
      { examId: 'a', examDate: '2026-01-10', bopPercent: 40, sitesAlertOrMore: 12, sitesSevereOrMore: 3 },
      { examId: 'b', examDate: '2026-07-10', bopPercent: 18, sitesAlertOrMore: 5, sitesSevereOrMore: 1 },
    ]);
  });

  it('techo redondo y par para el eje de conteos', () => {
    expect(niceCeiling(0)).toBe(4);
    expect(niceCeiling(3)).toBe(4);
    expect(niceCeiling(5)).toBe(6);
    expect(niceCeiling(7)).toBe(10);
    expect(niceCeiling(12)).toBe(20);
    expect(niceCeiling(41)).toBe(60);
    expect(niceCeiling(140)).toBe(200);
  });
});
