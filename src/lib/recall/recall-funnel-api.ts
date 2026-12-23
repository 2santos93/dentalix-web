import { apiFetch, apiFetchText } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

// Embudo de recall (DX-391): aparte de `recall-api.ts`, que carga el shell en todas las rutas.
type Schemas = components['schemas'];

/** Tasas de 0 a 1 sobre los vencidos; `null` sin vencidos. */
export type RecallFunnelMetrics = Schemas['RecallFunnelMetricsDto'];
export type RecallFunnelTypeRow = Schemas['RecallFunnelByTypeDto'];
export type RecallFunnelProviderRow = Schemas['RecallFunnelByProviderDto'];
export type RecallFunnelReport = Schemas['RecallFunnelReportDto'];

export interface RecallFunnelFilters {
  /** Días civiles del vencimiento, AAAA-MM-DD; los que aún no vencen no cuentan. */
  from: string;
  to: string;
  locationId?: string;
  typeId?: string;
  providerId?: string;
}

function search(filters: RecallFunnelFilters): string {
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.locationId) params.set('locationId', filters.locationId);
  if (filters.typeId) params.set('typeId', filters.typeId);
  if (filters.providerId) params.set('providerId', filters.providerId);
  return `?${params.toString()}`;
}

/** `GET /recall/funnel` (solo ADMIN): la sede va en `locationId`, no en la cabecera. */
export function getRecallFunnel(token: string, filters: RecallFunnelFilters): Promise<RecallFunnelReport> {
  return apiFetch<RecallFunnelReport>(`/recall/funnel${search(filters)}`, { token });
}

/** `GET /recall/funnel.csv` (solo ADMIN): los mismos filtros. */
export function downloadRecallFunnelCsv(token: string, filters: RecallFunnelFilters): Promise<string> {
  return apiFetchText(`/recall/funnel.csv${search(filters)}`, { token });
}
