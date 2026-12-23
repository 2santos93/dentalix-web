import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

// «Urgencias» (DX-471-bis).
type Schemas = components['schemas'];

/** Tasas de 0 a 1; `null` sin base. */
export type UrgencyFigures = Schemas['UrgencyFiguresDto'];
export type UrgencySlotFigures = Schemas['UrgencySlotFiguresDto'];
export type UrgencySignalFigures = Schemas['UrgencySignalFiguresDto'];
export type LocationUrgencies = Schemas['LocationUrgenciesDto'];
export type UrgenciesReport = Schemas['UrgenciesReportDto'];

export interface UrgenciesFilters {
  /** Días civiles de la sede, AAAA-MM-DD. */
  from: string;
  to: string;
  locationId?: string;
}

/** `GET /reports/urgencies` (solo ADMIN): la sede va en `locationId`, no en la cabecera. */
export function getUrgencies(token: string, filters: UrgenciesFilters): Promise<UrgenciesReport> {
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.locationId) params.set('locationId', filters.locationId);
  return apiFetch<UrgenciesReport>(`/reports/urgencies?${params.toString()}`, { token });
}
