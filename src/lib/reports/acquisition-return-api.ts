import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { AcquisitionFilters } from './acquisition-api';

// DX-557: lo que la clínica invierte cada mes en cada fuente y su retorno. Solo ADMIN.
type Schemas = components['schemas'];

export type AcquisitionReturn = Schemas['AcquisitionReturnReportDto'];
export type AcquisitionReturnRow = Schemas['AcquisitionReturnRowDto'];
export type AcquisitionSpendMonth = Schemas['AcquisitionSpendMonthDto'];
export type AcquisitionSpendItem = Schemas['AcquisitionSpendItemDto'];
export type AcquisitionSpendLine = Schemas['AcquisitionSpendLineDto'];

/** `GET /reports/acquisition-return`; sin `currency`, la de la sede (o la principal). */
export function getAcquisitionReturn(
  token: string,
  filters: AcquisitionFilters,
  currency?: string,
): Promise<AcquisitionReturn> {
  const p = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.locationId) p.set('locationId', filters.locationId);
  if (currency) p.set('currency', currency);
  return apiFetch<AcquisitionReturn>(`/reports/acquisition-return?${p.toString()}`, { token });
}

/** `GET /acquisition-spends`: el mes AAAA-MM de una sede o, sin ella, de toda la clínica. */
export function getAcquisitionSpends(
  token: string,
  month: string,
  locationId?: string,
): Promise<AcquisitionSpendMonth> {
  const p = new URLSearchParams({ month });
  if (locationId) p.set('locationId', locationId);
  return apiFetch<AcquisitionSpendMonth>(`/acquisition-spends?${p.toString()}`, { token });
}

/** `PUT /acquisition-spends`: todas las líneas o ninguna; una fuente que no va se queda como está. */
export function saveAcquisitionSpends(
  token: string,
  input: { month: string; locationId?: string; items: AcquisitionSpendLine[] },
): Promise<AcquisitionSpendMonth> {
  return apiFetch<AcquisitionSpendMonth>('/acquisition-spends', {
    token,
    method: 'PUT',
    body: { ...input, locationId: input.locationId ?? null },
  });
}
