/**
 * Edad en años cumplidos el día civil `today`; `null` si no hay fecha de
 * nacimiento, si no se puede leer, o si todavía no se sabe qué día es hoy.
 *
 * `birthDate` es una fecha civil (se guarda como medianoche UTC del día
 * elegido; se pinta con `stamp.civilDate`, que tampoco usa zona): se leen sus
 * diez primeros caracteres, `YYYY-MM-DD`, sin pasar por `Date`.
 *
 * `today` es el día civil (`YYYY-MM-DD`) EN LA ZONA DE LA SEDE (DX-336-bis):
 * `stamp.today()` o `sedeToday(timeZone)`. Nunca el reloj del navegador: con el
 * navegador en otra zona (Asia/Tokyo frente a Caracas) la edad saldría un año
 * corrida durante unas horas el día del cumpleaños. Con `today === null` (la
 * zona cargando o en error) no hay edad: mejor ninguna que la del navegador.
 *
 * 29 de febrero: en un año no bisiesto los años se cumplen el 1 de marzo (el
 * 28 de febrero todavía no), igual que antes de DX-336-bis.
 *
 * Vivía dentro de `patient-data-panel.tsx`. Se extrae aquí porque la cabecera
 * de la ficha (`patient-record-header.tsx`) muestra la misma edad: la
 * decisión clínica (dosis, dentición temporal vs. permanente, si hace falta
 * tutor) no puede depender de abrir una pestaña.
 */
export function ageFrom(birthDate: string | null, today: string | null): number | null {
  const born = civilParts(birthDate);
  const now = civilParts(today);
  if (!born || !now) return null;
  let age = now.year - born.year;
  if (now.month < born.month || (now.month === born.month && now.day < born.day)) age -= 1;
  return age;
}

/** Año, mes y día de un `YYYY-MM-DD` (o de un ISO que empieza por él) que existe; `null` si no. */
function civilParts(value: string | null): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}
