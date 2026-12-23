import type { RegionalFormat } from './regional-format';

/** Una hora entera de una franja de envío, con el reloj de la sede; 24 es la medianoche del final del día. */
export function windowHourLabel(hour: number, fmt: RegionalFormat | null): string {
  if (hour === 24) return 'medianoche';
  return fmt ? fmt.clock(hour, 0) : `${hour} h`;
}
