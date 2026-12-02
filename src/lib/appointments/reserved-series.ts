/**
 * DX-471: reservados recurrentes en la web. Puro: lo prueban los tests sin DOM.
 */

/** Día de la semana (0 = domingo) de un día civil `YYYY-MM-DD`. */
export function civilWeekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
