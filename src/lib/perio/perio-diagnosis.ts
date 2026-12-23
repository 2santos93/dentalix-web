import type { components } from '@/lib/api/schema';
import type { PerioDiagnosisSuggestion, PerioDiagnosisVersion } from './perio-diagnosis-api';

/**
 * Textos del diagnóstico periodontal (DX-573). El cálculo es de la API; aquí
 * solo se dice en palabras qué propone y por qué. Puro, para probarlo con las
 * mismas sugerencias que la API (`__fixtures__/perio-diagnosis-suggestions.json`).
 */
export type PerioStage = components['schemas']['PerioStage'];
export type PerioGrade = components['schemas']['PerioGrade'];
export type PerioExtent = components['schemas']['PerioExtent'];
export type PerioCondition = components['schemas']['PerioCondition'];
export type PerioDiagnosisMissing = components['schemas']['PerioDiagnosisMissing'];
export type PerioDiagnosisCaution = components['schemas']['PerioDiagnosisCaution'];
type StageCriterion = PerioDiagnosisSuggestion['stageCriteria'][number];
type GradeCriterion = PerioDiagnosisSuggestion['gradeCriteria'][number];

export const STAGES: readonly PerioStage[] = ['I', 'II', 'III', 'IV'];
export const GRADES: readonly PerioGrade[] = ['A', 'B', 'C'];
export const EXTENT_LABEL: Record<PerioExtent, string> = {
  LOCALIZED: 'Localizada',
  GENERALIZED: 'Generalizada',
  MOLAR_INCISOR: 'Patrón molar-incisivo',
};

export interface Classification {
  stage: PerioStage | null;
  extent: PerioExtent | null;
  grade: PerioGrade | null;
}

/** «Periodontitis estadio III, generalizada, grado B»; sin los datos que falten. */
export function classificationText({ stage, extent, grade }: Classification): string {
  return [
    `Periodontitis${stage ? ` estadio ${stage}` : ''}`,
    extent ? EXTENT_LABEL[extent].toLowerCase() : null,
    grade ? `grado ${grade}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

export function diagnosisText(d: Classification & { condition: PerioCondition }): string {
  return d.condition === 'NO_PERIODONTITIS' ? 'Sin periodontitis' : classificationText(d);
}

export function suggestionText(s: PerioDiagnosisSuggestion): string {
  if (s.outcome === 'NO_CASE') return 'Lo medido no cumple la definición de periodontitis';
  if (s.outcome === 'INSUFFICIENT') return 'Faltan datos para proponer un estadio';
  return classificationText(s);
}

/** ¿Lo confirmado es justo lo que se sugirió? */
export function followsSuggestion(v: PerioDiagnosisVersion): boolean {
  const s = v.suggestion;
  if (v.condition === 'NO_PERIODONTITIS') return s.outcome === 'NO_CASE';
  return s.stage === v.stage && s.extent === v.extent && s.grade === v.grade;
}

/** «(diente 16)», «(dientes 16, 26 y 3 más)»; vacío si no hay dientes. */
export function teethText(teeth: readonly number[], max = 6): string {
  if (teeth.length === 0) return '';
  if (teeth.length === 1) return ` (diente ${teeth[0]})`;
  const extra = teeth.length - max;
  if (extra > 0) return ` (dientes ${teeth.slice(0, max).join(', ')} y ${extra} más)`;
  return ` (dientes ${teeth.slice(0, -1).join(', ')} y ${teeth[teeth.length - 1]})`;
}

const ROMAN = ['', 'I', 'II', 'III'];

export function stageCriterionText(c: StageCriterion): string {
  const at = teethText(c.teeth);
  switch (c.code) {
    case 'CAL_INTERDENTAL':
      return `Pérdida de inserción interproximal máxima de ${c.value} mm${at}`;
    case 'BONE_LOSS':
      return `Pérdida ósea radiográfica del ${c.value} % de la raíz`;
    case 'TEETH_LOST':
      return c.value === 1 ? '1 diente perdido por periodontitis' : `${c.value} dientes perdidos por periodontitis`;
    case 'PROBING_DEPTH':
      return `Sondaje máximo de ${c.value} mm${at}`;
    case 'FURCATION':
      return `Furca de clase ${ROMAN[c.value ?? 0] ?? c.value}${at}`;
    case 'VERTICAL_BONE_LOSS':
      return 'Pérdida ósea vertical de 3 mm o más';
    case 'MOBILITY':
      return `Movilidad de grado ${c.value}${at}`;
    case 'FEW_TEETH':
      return `Quedan ${c.value} dientes (menos de 20)`;
    case 'COMPLEX_REHABILITATION':
      return 'Necesita rehabilitación compleja';
  }
}

/** Los formatos de la sede que usa el grado (fecha y número). */
export interface GradeFormat {
  civilDate: (day: string) => string;
  number: (value: number) => string;
}

export function gradeCriterionText(c: GradeCriterion, fmt: GradeFormat): string {
  switch (c.code) {
    case 'PROGRESSION': {
      const since = `desde el examen del ${fmt.civilDate(c.baselineExamDate ?? '')}`;
      return c.value === 0
        ? `Sin pérdida de inserción ${since}`
        : `Perdió ${c.value} mm de inserción ${since}${teethText(c.teeth)}`;
    }
    case 'BONE_LOSS_BY_AGE':
      return `Pérdida ósea dividida por la edad: ${fmt.number(c.value ?? 0)}`;
    case 'ASSUMED_B':
      return 'Sin datos de progresión se parte del grado B';
    case 'SMOKING':
      return c.grade === 'C' ? 'Fuma 10 cigarrillos o más al día' : 'Fuma menos de 10 cigarrillos al día';
    case 'DIABETES':
      return c.grade === 'C' ? 'Diabetes con HbA1c del 7 % o más' : 'Diabetes con HbA1c por debajo del 7 %';
  }
}

export function extentReason(detail: NonNullable<PerioDiagnosisSuggestion['extentDetail']>): string {
  return `${detail.affectedTeeth} de ${detail.examinedTeeth} dientes con ${detail.thresholdMm} mm o más de pérdida de inserción interproximal`;
}

export const MISSING_LABEL: Record<PerioDiagnosisMissing, string> = {
  INTERDENTAL_PROBING: 'sondaje interproximal',
  BONE_LOSS: 'pérdida ósea en la radiografía',
  TEETH_LOST: 'dientes perdidos por periodontitis',
  VERTICAL_BONE_LOSS: 'pérdida ósea vertical',
  COMPLEX_REHABILITATION: 'rehabilitación compleja',
  SMOKING: 'tabaco',
  DIABETES: 'diabetes',
  BIRTH_DATE: 'fecha de nacimiento (en la ficha del paciente)',
};

export const CAUTION_TEXT: Record<PerioDiagnosisCaution, string> = {
  PARTIAL_EXAM:
    'Hay dientes sin sondaje interproximal. Si están ausentes, omítelos en el próximo examen para que no cuenten.',
  RECESSION_NOT_RECORDED:
    'La pérdida de inserción que decide sale de un sitio sin recesión anotada: se contó como 0 mm.',
  SHALLOW_POCKETS:
    'Ningún sondaje pasa de 3 mm y no hay recesión: comprueba que no sea encía sana con el margen por encima de la unión amelocementaria.',
  FEW_TEETH_CAUSE: 'Quedan menos de 20 dientes. Solo apunta al estadio IV si se perdieron por periodontitis.',
  STAGE_IV_FACTORS_IGNORED:
    'Hay factores del estadio IV, pero la pérdida de inserción no llega a la del III: no suben el estadio.',
  PREVIOUS_STAGE_HIGHER:
    'Un examen anterior tiene confirmado un estadio mayor. Tras el tratamiento, el estadio no suele bajar.',
  SHORT_FOLLOW_UP: 'Los exámenes anteriores no cubren 5 años: no bastan para decidir el grado.',
};

/** El diagnóstico en lenguaje llano, para el informe del paciente. */
export function patientExplanation(v: Pick<PerioDiagnosisVersion, 'condition' | 'stage' | 'grade'>): string {
  if (v.condition === 'NO_PERIODONTITIS' || !v.stage || !v.grade) {
    return 'No tienes periodontitis, la enfermedad que afecta al soporte de los dientes.';
  }
  const stage: Record<PerioStage, string> = {
    I: 'está empezando',
    II: 'es moderada',
    III: 'es grave: hay riesgo de perder dientes',
    IV: 'es muy grave: ya afecta a cómo masticas o puede hacerte perder muchos dientes',
  };
  const grade: Record<PerioGrade, string> = {
    A: 'Avanza despacio.',
    B: 'Avanza a un ritmo moderado.',
    C: 'Avanza deprisa: es importante no retrasar el tratamiento.',
  };
  return `Tienes periodontitis, la enfermedad que afecta al soporte de los dientes, y ${stage[v.stage]}. ${grade[v.grade]}`;
}
