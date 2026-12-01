import {
  SEXTANTS,
  indexTrend,
  overallStatus,
  sextantSummaries,
  sextantTrend,
} from './perio-report';

const T = { pdAlertMm: 4, pdSevereMm: 6 };

function s(toothFdi: number, probingMm: number | null, bleeding = false) {
  return {
    toothFdi,
    site: 'B' as const,
    probingMm,
    recessionMm: null,
    calMm: probingMm,
    furcation: null,
    bleeding,
    suppuration: false,
    plaque: false,
    calculus: false,
  };
}

describe('sextantes del informe (DX-066)', () => {
  it('los 32 dientes en 6 sextantes, sin repetir', () => {
    const all = SEXTANTS.flatMap((x) => x.teeth);
    expect(all).toHaveLength(32);
    expect(new Set(all).size).toBe(32);
  });

  it('semáforo: rojo ≥ severo, ámbar ≥ alerta o sangrado > 10 %, verde, y gris sin revisar', () => {
    const exam = {
      sites: [
        s(16, 7), // S1 → tratar
        s(11, 2), // S2 → bien
        s(26, 4), // S3 → vigilar (bolsa en alerta)
        s(46, 3, true), // S6 → vigilar (100 % de sangrado)
        s(31, 3),
      ],
      teeth: [{ toothFdi: 36, mobility: null, skipped: true }],
    };
    const byId = Object.fromEntries(sextantSummaries(exam, T).map((x) => [x.sextant.id, x.status]));
    expect(byId).toEqual({ 1: 'treat', 2: 'healthy', 3: 'watch', 6: 'watch', 5: 'healthy', 4: 'none' });
    expect(overallStatus(sextantSummaries(exam, T))).toBe('treat');
  });

  it('los umbrales del ADMIN cambian el semáforo', () => {
    const exam = { sites: [s(16, 6)], teeth: [] };
    expect(sextantSummaries(exam, T)[0].status).toBe('treat');
    expect(sextantSummaries(exam, { pdAlertMm: 5, pdSevereMm: 7 })[0].status).toBe('watch');
  });

  it('un diente omitido no cuenta', () => {
    const exam = { sites: [s(16, 8)], teeth: [{ toothFdi: 16, mobility: null, skipped: true }] };
    expect(sextantSummaries(exam, T)[0].status).toBe('none');
    expect(overallStatus(sextantSummaries(exam, T))).toBe('none');
  });

  it('comparación con el anterior', () => {
    expect(sextantTrend('healthy', 'watch')).toBe('better');
    expect(sextantTrend('treat', 'watch')).toBe('worse');
    expect(sextantTrend('watch', 'watch')).toBe('same');
    expect(sextantTrend('watch', null)).toBeNull();
    expect(sextantTrend('none', 'watch')).toBeNull();
    expect(indexTrend(10, 25)).toBe('better');
    expect(indexTrend(30, 25)).toBe('worse');
    expect(indexTrend(3, null)).toBeNull();
  });
});
