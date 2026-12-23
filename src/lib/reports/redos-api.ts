import { apiFetch, apiFetchText } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

// «Retratamientos» (DX-217). Las formas salen del Swagger de la API.
export type RedosReport = components['schemas']['RedosReportDto'];
export type RedoFigures = components['schemas']['RedoFiguresDto'];
export type RedoProfessionalRow = components['schemas']['RedoProfessionalRowDto'];
export type RedoProcedureRow = components['schemas']['RedoProcedureRowDto'];

export interface RedosFilters {
  from: string;
  to: string;
  locationId?: string;
  /** Quien realizó el tratamiento ORIGINAL. */
  professionalId?: string;
}

const searchOf = (filters: RedosFilters) => `?${new URLSearchParams({ ...filters }).toString()}`;

/** `GET /reports/redos`: de lo realizado en el período, cuánto hubo que rehacer (solo ADMIN). */
export function getRedos(token: string, filters: RedosFilters): Promise<RedosReport> {
  return apiFetch<RedosReport>(`/reports/redos${searchOf(filters)}`, { token });
}

/** `GET /reports/redos.csv`: los mismos filtros. */
export function downloadRedosCsv(token: string, filters: RedosFilters): Promise<string> {
  return apiFetchText(`/reports/redos.csv${searchOf(filters)}`, { token });
}
