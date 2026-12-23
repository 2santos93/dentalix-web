import suggestions from './__fixtures__/perio-diagnosis-suggestions.json';
import type { PerioDiagnosisSuggestion, PerioDiagnosisVersion } from './perio-diagnosis-api';
import {
  CAUTION_TEXT,
  classificationText,
  followsSuggestion,
  gradeCriterionText,
  patientExplanation,
  stageCriterionText,
  suggestionText,
  teethText,
} from './perio-diagnosis';

// Copia de lo que propone la API para sus vectores (casos publicados):
// dentalix-api/src/modules/periodontal/domain/__fixtures__.
const VECTORS = suggestions as unknown as Record<string, PerioDiagnosisSuggestion>;
const fmt = { civilDate: (d: string) => d, number: (n: number) => String(n).replace('.', ',') };

/** Lo que decide el estadio y el grado, en palabras. */
function decisive(id: string): string[] {
  const s = VECTORS[id];
  return [
    ...s.stageCriteria.filter((c) => c.decisive).map(stageCriterionText),
    ...s.gradeCriteria.filter((c) => c.decisive).map((c) => gradeCriterionText(c, fmt)),
  ];
}

describe('textos del diagnóstico periodontal (DX-573)', () => {
  it('dice lo que propone cada vector de la API', () => {
    expect(Object.fromEntries(Object.entries(VECTORS).map(([id, s]) => [id, suggestionText(s)]))).toEqual({
      'ravida-1': 'Periodontitis estadio III, generalizada, grado B',
      'ravida-2': 'Periodontitis estadio III, generalizada, grado C',
      'ravida-3': 'Periodontitis estadio III, generalizada, grado B',
      'ravida-4': 'Periodontitis estadio IV, generalizada, grado C',
      'ravida-5': 'Periodontitis estadio III, localizada, grado C',
      'ravida-6': 'Periodontitis estadio III, generalizada, grado B',
      'ravida-7': 'Periodontitis estadio III, generalizada, grado C',
      'ravida-9': 'Periodontitis estadio IV, generalizada, grado C',
      'ravida-10': 'Periodontitis estadio IV, generalizada, grado C',
      'tabla-estadio-I': 'Periodontitis estadio I, localizada, grado A',
      'tabla-estadio-II': 'Periodontitis estadio II, localizada, grado B',
      'ticket-dx573': 'Periodontitis estadio III, localizada, grado B',
      'tabla-furca-sube': 'Periodontitis estadio III, localizada, grado B',
      'tabla-estadio-IV-dientes': 'Periodontitis estadio IV, localizada, grado B',
      'tabla-grado-C-progresion': 'Periodontitis estadio II, localizada, grado C',
      'tabla-grado-A-estable': 'Periodontitis estadio II, localizada, grado A',
      'caso-vecinos': 'Lo medido no cumple la definición de periodontitis',
      'caso-sano': 'Lo medido no cumple la definición de periodontitis',
    });
  });

  it('explica el criterio que decide', () => {
    expect(decisive('ticket-dx573')).toEqual([
      'Pérdida de inserción interproximal máxima de 5 mm (diente 16)',
      'Furca de clase II (diente 16)',
      'Sin datos de progresión se parte del grado B',
    ]);
    expect(decisive('ravida-4')).toEqual([
      'Quedan 16 dientes (menos de 20)',
      'Necesita rehabilitación compleja',
      'Fuma 10 cigarrillos o más al día',
    ]);
    expect(decisive('ravida-9')).toEqual([
      'Movilidad de grado 2 (dientes 31 y 41)',
      'Pérdida ósea dividida por la edad: 1,48',
    ]);
    expect(decisive('tabla-estadio-IV-dientes')[0]).toBe('5 dientes perdidos por periodontitis');
    expect(decisive('tabla-grado-C-progresion')[1]).toBe(
      'Perdió 2 mm de inserción desde el examen del 2024-06-01 (diente 17)',
    );
    expect(decisive('tabla-grado-A-estable')[1]).toBe('Sin pérdida de inserción desde el examen del 2021-10-01');
  });

  it('ningún criterio ni aviso de los vectores se queda sin texto', () => {
    for (const s of Object.values(VECTORS)) {
      for (const c of s.stageCriteria) expect(stageCriterionText(c)).not.toMatch(/undefined|null/);
      for (const c of s.gradeCriteria) expect(gradeCriterionText(c, fmt)).not.toMatch(/undefined|null/);
      for (const c of s.cautions) expect(CAUTION_TEXT[c]).toBeTruthy();
    }
  });

  it('nombra los dientes sin alargar la lista', () => {
    expect(teethText([])).toBe('');
    expect(teethText([16, 26, 36])).toBe(' (dientes 16, 26 y 36)');
    expect(teethText([11, 12, 13, 14, 15, 16, 17, 18])).toBe(' (dientes 11, 12, 13, 14, 15, 16 y 2 más)');
  });

  it('lo que falta no se escribe', () => {
    expect(classificationText({ stage: 'II', extent: null, grade: 'B' })).toBe('Periodontitis estadio II, grado B');
  });

  it('sabe si el profesional cambió lo sugerido', () => {
    const base = {
      condition: 'PERIODONTITIS',
      stage: 'III',
      extent: 'LOCALIZED',
      grade: 'B',
      suggestion: VECTORS['ticket-dx573'],
    } as PerioDiagnosisVersion;
    expect(followsSuggestion(base)).toBe(true);
    expect(followsSuggestion({ ...base, grade: 'C' })).toBe(false);
    expect(followsSuggestion({ ...base, condition: 'NO_PERIODONTITIS', suggestion: VECTORS['caso-sano'] })).toBe(true);
  });

  it('al paciente se lo cuenta sin estadios ni grados', () => {
    expect(patientExplanation({ condition: 'PERIODONTITIS', stage: 'III', grade: 'C' })).toBe(
      'Tienes periodontitis, la enfermedad que afecta al soporte de los dientes, y es grave: hay riesgo de perder dientes. Avanza deprisa: es importante no retrasar el tratamiento.',
    );
    expect(patientExplanation({ condition: 'NO_PERIODONTITIS', stage: null, grade: null })).toMatch(
      /^No tienes periodontitis/,
    );
  });
});
