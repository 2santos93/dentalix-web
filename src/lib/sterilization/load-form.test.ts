import { emptyLoadDraft, loadFormErrors, parseDecimal, validateLoadDraft, type LoadDraft } from './load-form';

const NOW = '2026-12-14T12:00:00.000Z';
const STARTED = '2026-12-14T09:30:00.000Z';

function filled(overrides: Partial<LoadDraft> = {}): LoadDraft {
  return {
    ...emptyLoadDraft('st1', '2026-12-14', '09:30'),
    program: '134 °C · 4 min',
    durationMinutes: '4',
    temperatureC: '134,0',
    pressureBar: '2,1',
    physicalResult: 'OK',
    chemicalResult: 'OK',
    packageCount: '6',
    contents: 'Kits de exodoncia',
    ...overrides,
  };
}

describe('formulario de «Nueva carga» (DX-192)', () => {
  it('lee cifras con coma o punto y como mucho los decimales que admite la API', () => {
    expect(parseDecimal('134,5', 1)).toBe(134.5);
    expect(parseDecimal('2.15', 2)).toBe(2.15);
    expect(parseDecimal('2.155', 2)).toBeNull();
    expect(parseDecimal('6', 0)).toBe(6);
    expect(parseDecimal('6,5', 0)).toBeNull();
    expect(parseDecimal('', 1)).toBeNull();
    expect(parseDecimal('1.5.0', 1)).toBeNull();
  });

  it('un borrador completo da el cuerpo de POST /sterilization/loads', () => {
    const { errors, input } = validateLoadDraft(filled(), STARTED, NOW);
    expect(errors).toEqual({});
    expect(input).toEqual({
      sterilizerId: 'st1',
      startedAt: STARTED,
      program: '134 °C · 4 min',
      durationMinutes: 4,
      temperatureC: 134,
      pressureBar: 2.1,
      physicalResult: 'OK',
      chemicalResult: 'OK',
      biologicalResult: 'NOT_RUN',
      containsImplants: false,
      packageCount: 6,
      contents: 'Kits de exodoncia',
      expiresOn: null,
    });
  });

  it('nombra cada campo que falta o se sale de rango, y no manda nada', () => {
    const { errors, input } = validateLoadDraft(
      filled({
        sterilizerId: '',
        program: ' ',
        durationMinutes: '0',
        temperatureC: '300',
        pressureBar: '11',
        physicalResult: '',
        chemicalResult: '',
        packageCount: '1000',
        contents: '',
        expiresOn: '2026-12-01',
      }),
      STARTED,
      NOW,
    );
    expect(input).toBeNull();
    expect(errors).toEqual({
      sterilizerId: loadFormErrors.sterilizer,
      program: loadFormErrors.program,
      durationMinutes: loadFormErrors.duration,
      temperatureC: loadFormErrors.temperature,
      pressureBar: loadFormErrors.pressure,
      physicalResult: loadFormErrors.physical,
      chemicalResult: loadFormErrors.chemical,
      packageCount: loadFormErrors.packages,
      contents: loadFormErrors.contents,
      expiresOn: loadFormErrors.expires,
    });
  });

  it('un ciclo en el futuro no se registra; la presión es opcional', () => {
    expect(validateLoadDraft(filled(), '2026-12-14T13:00:00.000Z', NOW).errors.time).toBe(loadFormErrors.future);
    expect(validateLoadDraft(filled({ pressureBar: '' }), STARTED, NOW).input?.pressureBar).toBeNull();
    expect(validateLoadDraft(filled({ day: null }), null, NOW).errors.day).toBe(loadFormErrors.day);
  });
});
