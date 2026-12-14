/**
 * DX-283-bis: la duración del hueco que «Agendar visita» propone.
 *
 * Las opciones del selector van de 15 en 15 hasta la hora y de 30 en 30
 * después. Hasta 120 min son las de siempre; si la suma de los procedimientos
 * pasa de 120, se amplían de 30 en 30 hasta 240 (el tope).
 */
export const BASE_SLOT_DURATIONS = [30, 45, 60, 90, 120] as const;
export const EXTENDED_SLOT_DURATIONS = [...BASE_SLOT_DURATIONS, 150, 180, 210, 240] as const;
/** Sin ningún procedimiento con duración: lo de antes de DX-283-bis. */
export const DEFAULT_SLOT_DURATION = 30;
export const MAX_SLOT_DURATION = 240;

export interface VisitDurationSuggestion {
  /** Minutos propuestos: siempre una de `options`. */
  minutes: number;
  /** true si sale de sumar la duración de los procedimientos. */
  fromProcedures: boolean;
  /** Las opciones del selector. */
  options: readonly number[];
}

/**
 * Suma la duración de los ítems que la tienen y la sube a la opción más
 * cercana por arriba (tope 240). Sin ninguna, 30 min y las opciones de
 * siempre.
 */
export function suggestVisitDuration(
  items: readonly { durationMinutes?: number | null }[],
): VisitDurationSuggestion {
  const known = items
    .map((item) => item.durationMinutes)
    .filter((minutes): minutes is number => typeof minutes === 'number' && minutes > 0);
  if (known.length === 0) {
    return { minutes: DEFAULT_SLOT_DURATION, fromProcedures: false, options: BASE_SLOT_DURATIONS };
  }
  const total = known.reduce((sum, minutes) => sum + minutes, 0);
  const options = total > BASE_SLOT_DURATIONS[BASE_SLOT_DURATIONS.length - 1] ? EXTENDED_SLOT_DURATIONS : BASE_SLOT_DURATIONS;
  const minutes = options.find((option) => option >= total) ?? MAX_SLOT_DURATION;
  return { minutes, fromProcedures: true, options };
}

/** Las opciones del selector con `current` dentro (una elegida a mano nunca desaparece). */
export function durationOptionsWith(options: readonly number[], current: number): readonly number[] {
  return options.includes(current) ? options : [...options, current].sort((a, b) => a - b);
}
