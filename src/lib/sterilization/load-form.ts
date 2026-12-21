import { addCivilDays } from '@/lib/time/wall-clock';
import type { CreateLoadInput, SterilizationCheckResult } from './sterilization-api';
import { LOAD_CONTENTS_MAX, LOAD_PROGRAM_MAX } from './sterilization-api';

/**
 * El formulario de «Nueva carga» (DX-192) en texto, tal como se escribe en el
 * móvil junto al autoclave, y su paso al cuerpo de `POST /sterilization/loads`.
 * Las cifras aceptan coma o punto decimal (el teclado del móvil trae una u otro).
 */
export interface LoadDraft {
  sterilizerId: string;
  /** Día del ciclo (`AAAA-MM-DD`, en la sede) y hora (`HH:mm`). */
  day: string | null;
  time: string | null;
  program: string;
  durationMinutes: string;
  temperatureC: string;
  pressureBar: string;
  physicalResult: SterilizationCheckResult | '';
  chemicalResult: SterilizationCheckResult | '';
  biologicalResult: 'NOT_RUN' | 'PENDING';
  containsImplants: boolean;
  packageCount: string;
  contents: string;
  expiresOn: string | null;
}

export type LoadDraftField =
  | 'sterilizerId'
  | 'day'
  | 'time'
  | 'program'
  | 'durationMinutes'
  | 'temperatureC'
  | 'pressureBar'
  | 'physicalResult'
  | 'chemicalResult'
  | 'packageCount'
  | 'contents'
  | 'expiresOn';

export type LoadDraftErrors = Partial<Record<LoadDraftField, string>>;

export const loadFormErrors = {
  sterilizer: 'Elige el autoclave.',
  day: 'Escribe el día del ciclo.',
  time: 'Escribe la hora de inicio del ciclo.',
  future: 'El ciclo no puede empezar en el futuro.',
  program: 'Escribe el programa del ciclo.',
  programLong: `El programa admite hasta ${LOAD_PROGRAM_MAX} caracteres.`,
  duration: 'Escribe el tiempo en minutos (de 0,1 a 600).',
  temperature: 'Escribe la temperatura en °C (de 20 a 250).',
  pressure: 'La presión va de 0 a 10 bar, con hasta dos decimales.',
  physical: 'Indica si los parámetros físicos fueron correctos.',
  chemical: 'Indica el resultado del indicador químico.',
  packages: 'Escribe cuántos paquetes lleva la carga (de 1 a 999).',
  contents: 'Escribe qué lleva la carga (instrumental y materiales).',
  contentsLong: `El contenido admite hasta ${LOAD_CONTENTS_MAX} caracteres.`,
  expires: 'El vencimiento va del día del ciclo a un año después.',
};

export function emptyLoadDraft(sterilizerId: string, day: string | null, time: string | null): LoadDraft {
  return {
    sterilizerId,
    day,
    time,
    program: '',
    durationMinutes: '',
    temperatureC: '',
    pressureBar: '',
    physicalResult: '',
    chemicalResult: '',
    biologicalResult: 'NOT_RUN',
    containsImplants: false,
    packageCount: '',
    contents: '',
    expiresOn: null,
  };
}

/**
 * Un número escrito con coma o punto decimal y como mucho `decimals` cifras
 * tras él. `null` si está vacío o no es un número así («1.5.0», «12a»).
 */
export function parseDecimal(text: string, decimals: number): number | null {
  const value = text.trim().replace(',', '.');
  if (!value) return null;
  const pattern = decimals > 0 ? new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`) : /^\d+$/;
  if (!pattern.test(value)) return null;
  return Number.parseFloat(value);
}

/**
 * Valida el borrador. `startedAt` es el instante ya calculado (día + hora en
 * la zona de la sede) o `null` si falta alguno; `nowIso` lo da quien llama.
 */
export function validateLoadDraft(
  draft: LoadDraft,
  startedAt: string | null,
  nowIso: string,
): { errors: LoadDraftErrors; input: CreateLoadInput | null } {
  const errors: LoadDraftErrors = {};
  if (!draft.sterilizerId) errors.sterilizerId = loadFormErrors.sterilizer;
  if (!draft.day) errors.day = loadFormErrors.day;
  if (!draft.time) errors.time = loadFormErrors.time;
  if (startedAt && Date.parse(startedAt) > Date.parse(nowIso)) errors.time = loadFormErrors.future;

  const program = draft.program.trim();
  if (!program) errors.program = loadFormErrors.program;
  else if (program.length > LOAD_PROGRAM_MAX) errors.program = loadFormErrors.programLong;

  const duration = parseDecimal(draft.durationMinutes, 1);
  if (duration === null || duration < 0.1 || duration > 600) errors.durationMinutes = loadFormErrors.duration;

  const temperature = parseDecimal(draft.temperatureC, 1);
  if (temperature === null || temperature < 20 || temperature > 250) errors.temperatureC = loadFormErrors.temperature;

  let pressure: number | null = null;
  if (draft.pressureBar.trim()) {
    pressure = parseDecimal(draft.pressureBar, 2);
    if (pressure === null || pressure > 10) errors.pressureBar = loadFormErrors.pressure;
  }

  if (!draft.physicalResult) errors.physicalResult = loadFormErrors.physical;
  if (!draft.chemicalResult) errors.chemicalResult = loadFormErrors.chemical;

  const packages = parseDecimal(draft.packageCount, 0);
  if (packages === null || packages < 1 || packages > 999) errors.packageCount = loadFormErrors.packages;

  const contents = draft.contents.trim();
  if (!contents) errors.contents = loadFormErrors.contents;
  else if (contents.length > LOAD_CONTENTS_MAX) errors.contents = loadFormErrors.contentsLong;

  if (draft.expiresOn && draft.day && (draft.expiresOn < draft.day || draft.expiresOn > addCivilDays(draft.day, 366))) {
    errors.expiresOn = loadFormErrors.expires;
  }

  if (Object.keys(errors).length > 0 || !startedAt) return { errors, input: null };
  return {
    errors,
    input: {
      sterilizerId: draft.sterilizerId,
      startedAt,
      program,
      durationMinutes: duration as number,
      temperatureC: temperature as number,
      pressureBar: pressure,
      physicalResult: draft.physicalResult as SterilizationCheckResult,
      chemicalResult: draft.chemicalResult as SterilizationCheckResult,
      biologicalResult: draft.biologicalResult,
      containsImplants: draft.containsImplants,
      packageCount: packages as number,
      contents,
      expiresOn: draft.expiresOn,
    },
  };
}
