import {
  BASE_SLOT_DURATIONS,
  EXTENDED_SLOT_DURATIONS,
  durationOptionsWith,
  suggestVisitDuration,
} from './visit-duration';

describe('suggestVisitDuration (DX-283-bis)', () => {
  it('sin ítems o sin ninguna duración: 30 min, no sugerida, opciones de siempre', () => {
    for (const items of [[], [{ durationMinutes: null }, {}]]) {
      expect(suggestVisitDuration(items)).toEqual({
        minutes: 30,
        fromProcedures: false,
        options: BASE_SLOT_DURATIONS,
      });
    }
  });

  it('suma solo los que la tienen', () => {
    expect(suggestVisitDuration([{ durationMinutes: 30 }, { durationMinutes: null }, { durationMinutes: 15 }])).toEqual({
      minutes: 45,
      fromProcedures: true,
      options: BASE_SLOT_DURATIONS,
    });
  });

  it.each([
    [5, 30],
    [30, 30],
    [35, 45],
    [50, 60],
    [75, 90],
    [120, 120],
  ])('%i min sube a la opción %i', (total, expected) => {
    const result = suggestVisitDuration([{ durationMinutes: total }]);
    expect(result.minutes).toBe(expected);
    expect(result.options).toBe(BASE_SLOT_DURATIONS);
  });

  it.each([
    [125, 150],
    [180, 180],
    [200, 210],
    [240, 240],
  ])('pasada de 120 (%i) amplía las opciones hasta 240 y sube a %i', (total, expected) => {
    const result = suggestVisitDuration([{ durationMinutes: total }]);
    expect(result).toEqual({ minutes: expected, fromProcedures: true, options: EXTENDED_SLOT_DURATIONS });
  });

  it('por encima de 240 se queda en 240', () => {
    expect(suggestVisitDuration([{ durationMinutes: 180 }, { durationMinutes: 120 }]).minutes).toBe(240);
  });

  it('las opciones van de 15 en 15 hasta 60 y de 30 en 30 hasta 240', () => {
    expect(EXTENDED_SLOT_DURATIONS).toEqual([30, 45, 60, 90, 120, 150, 180, 210, 240]);
  });
});

describe('durationOptionsWith', () => {
  it('mete la elegida si no está, en orden', () => {
    expect(durationOptionsWith(BASE_SLOT_DURATIONS, 180)).toEqual([30, 45, 60, 90, 120, 180]);
    expect(durationOptionsWith(BASE_SLOT_DURATIONS, 60)).toBe(BASE_SLOT_DURATIONS);
  });
});
