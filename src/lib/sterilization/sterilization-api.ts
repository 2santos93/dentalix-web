import { apiFetch, apiFetchBlob, type ApiBlob } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

type Schemas = components['schemas'];

// Libro de esterilización por autoclave (DX-192): tipos del cliente generado.
export type SterilizationSettings = Schemas['SterilizationSettingsDto'];
export type Sterilizer = Schemas['SterilizerDto'];
export type CreateSterilizerInput = Schemas['CreateSterilizerDto'];
export type UpdateSterilizerInput = Schemas['UpdateSterilizerDto'];
export type SterilizationLoad = Schemas['LoadDto'];
export type SterilizationLoadPage = Schemas['LoadListDto'];
export type SterilizationLoadStatus = Schemas['SterilizationLoadStatus'];
export type SterilizationCheckResult = Schemas['SterilizationCheckResult'];
export type SterilizationBiResult = Schemas['SterilizationBiResult'];
export type BiWarning = Schemas['BiWarningDto'];
export type CreateLoadInput = Schemas['CreateLoadDto'];
export type BiologicalResultInput = Schemas['BiologicalResultDto'];
export type AffectedList = Schemas['AffectedDto'];
export type AffectedUse = Schemas['AffectedUseDto'];
export type PackageUse = Schemas['PackageUseDto'];

/** Inventario › Esterilización: el libro de la sede. */
export const STERILIZATION_HREF = '/inventory/esterilizacion';
/** Ajustes › Esterilización: autoclaves y frecuencia del biológico (ADMIN). */
export const STERILIZATION_SETTINGS_HREF = '/settings/esterilizacion';

/** La etiqueta imprimible de una carga. */
export function sterilizationLabelHref(loadId: string): string {
  return `/print/sterilization/${encodeURIComponent(loadId)}`;
}

/** Los afectados por un biológico positivo (solo ADMIN). */
export function sterilizationAffectedHref(loadId: string): string {
  return `${STERILIZATION_HREF}/${encodeURIComponent(loadId)}/afectados`;
}

/** El libro, la carga y los paquetes usados: CLINICAL_ROLES en la API (recepción, nada). */
export function canUseSterilization(role: ClinicRole | null): boolean {
  return role === 'ADMIN' || role === 'DENTIST' || role === 'ASSISTANT';
}

/** Autoclaves, frecuencia del biológico y lista de afectados: solo ADMIN. */
export function canManageSterilization(role: ClinicRole | null): boolean {
  return role === 'ADMIN';
}

/** Topes de la API (`CreateLoadDto`, `RejectLoadDto`, `RegisterPackageUseDto`). */
export const LOAD_PROGRAM_MAX = 80;
export const LOAD_CONTENTS_MAX = 1000;
export const LOAD_REJECT_REASON_MAX = 500;
export const BI_CORRECTION_REASON_MAX = 250;
export const PACKAGE_DESCRIPTION_MAX = 200;
export const BI_MAX_DAYS_MIN = 1;
export const BI_MAX_DAYS_MAX = 30;
export const BI_MAX_DAYS_DEFAULT = 7;

/** Patrón del código de la etiqueta (el de la API: `S<sede>-A<autoclave>-<nº>`). */
const CODE_PATTERN = /^S(\d{1,4})-A(\d{1,3})-(\d{1,7})$/;

/**
 * El código tal como lo pide la API: sin espacios alrededor, en mayúsculas y
 * con guiones normales (un lector o el teclado del móvil pueden traer – o —).
 * `null` si no tiene la forma `S1-A1-125`.
 */
export function normalizeLoadCode(raw: string): string | null {
  const code = raw
    .trim()
    .toUpperCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}

function query(filters: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== '' && value !== false) search.set(key, String(value));
  }
  const q = search.toString();
  return q ? `?${q}` : '';
}

const loadPath = (id: string) => `/sterilization/loads/${encodeURIComponent(id)}`;

// --- Ajuste de la clínica ---------------------------------------------------

export function getSterilizationSettings(token: string): Promise<SterilizationSettings> {
  return apiFetch<SterilizationSettings>('/sterilization/settings', { token });
}

export function updateSterilizationSettings(
  token: string,
  biologicalIndicatorMaxDays: number,
): Promise<SterilizationSettings> {
  return apiFetch<SterilizationSettings>('/sterilization/settings', {
    token,
    method: 'PUT',
    body: { biologicalIndicatorMaxDays },
  });
}

// --- Autoclaves -------------------------------------------------------------

export function listSterilizers(
  token: string,
  opts: { locationId?: string | null; includeInactive?: boolean } = {},
): Promise<Sterilizer[]> {
  return apiFetch<Sterilizer[]>(`/sterilization/sterilizers${query(opts)}`, { token });
}

export function createSterilizer(token: string, input: CreateSterilizerInput): Promise<Sterilizer> {
  return apiFetch<Sterilizer>('/sterilization/sterilizers', { token, method: 'POST', body: input });
}

export function updateSterilizer(token: string, id: string, input: UpdateSterilizerInput): Promise<Sterilizer> {
  return apiFetch<Sterilizer>(`/sterilization/sterilizers/${encodeURIComponent(id)}`, {
    token,
    method: 'PATCH',
    body: input,
  });
}

// --- Cargas -----------------------------------------------------------------

export interface LoadFilters {
  locationId?: string | null;
  sterilizerId?: string | null;
  status?: SterilizationLoadStatus | null;
  /** Días civiles `AAAA-MM-DD` en la zona de la sede. */
  from?: string | null;
  to?: string | null;
  page?: number;
  pageSize?: number;
}

/** `GET /sterilization/loads`: el libro, lo más reciente primero, con el aviso del biológico. */
export function listLoads(token: string, filters: LoadFilters = {}): Promise<SterilizationLoadPage> {
  return apiFetch<SterilizationLoadPage>(`/sterilization/loads${query({ ...filters })}`, { token });
}

export function getLoad(token: string, id: string): Promise<SterilizationLoad> {
  return apiFetch<SterilizationLoad>(loadPath(id), { token });
}

export function createLoad(token: string, input: CreateLoadInput): Promise<SterilizationLoad> {
  return apiFetch<SterilizationLoad>('/sterilization/loads', { token, method: 'POST', body: input });
}

export function releaseLoad(token: string, id: string): Promise<SterilizationLoad> {
  return apiFetch<SterilizationLoad>(`${loadPath(id)}/release`, { token, method: 'POST' });
}

export function rejectLoad(token: string, id: string, reason: string): Promise<SterilizationLoad> {
  return apiFetch<SterilizationLoad>(`${loadPath(id)}/reject`, { token, method: 'POST', body: { reason } });
}

/** Lectura (o corrección, con motivo) del indicador biológico: un evento nuevo, no una edición. */
export function recordBiologicalResult(
  token: string,
  id: string,
  input: BiologicalResultInput,
): Promise<SterilizationLoad> {
  return apiFetch<SterilizationLoad>(`${loadPath(id)}/biological-result`, { token, method: 'POST', body: input });
}

/** `GET …/affected` (solo ADMIN; auditada por paciente). */
export function listAffected(token: string, id: string): Promise<AffectedList> {
  return apiFetch<AffectedList>(`${loadPath(id)}/affected`, { token });
}

export type ExportFormat = 'csv' | 'pdf';

/** `GET /sterilization/loads/export`: el libro de una sede y un rango, en CSV o PDF (auditado). */
export function exportLoads(
  token: string,
  format: ExportFormat,
  filters: { from: string; to: string; locationId?: string | null; sterilizerId?: string | null },
): Promise<ApiBlob> {
  return apiFetchBlob(`/sterilization/loads/export${query({ format, ...filters })}`, { token });
}

// --- Paquetes usados --------------------------------------------------------

export function registerPackageUse(
  token: string,
  input: { appointmentId: string; code: string; packageDescription?: string | null },
): Promise<PackageUse> {
  return apiFetch<PackageUse>('/sterilization/uses', { token, method: 'POST', body: input });
}

export function listPackageUses(
  token: string,
  by: { appointmentId: string } | { patientId: string },
): Promise<PackageUse[]> {
  return apiFetch<{ items: PackageUse[] }>(`/sterilization/uses${query({ ...by })}`, { token }).then((r) => r.items);
}

// --- Presentación -----------------------------------------------------------

export const CHECK_RESULT_LABELS: Record<SterilizationCheckResult, string> = { OK: 'Correcto', FAIL: 'Fallo' };

/** «Carga 125». */
export function loadNumberLabel(loadNumber: number): string {
  return `Carga ${loadNumber}`;
}

const USE_STATUS_WORD: Record<SterilizationLoadStatus, string> = {
  QUARANTINE: 'en cuarentena',
  RELEASED: 'liberada',
  REJECTED: 'rechazada',
};

/**
 * «Paquete de la carga 125 (14/12, liberada)»: el día del ciclo lo pinta la
 * sede (`day`, ya formateado); sin él, el paréntesis lleva solo el estado.
 */
export function packageUseLabel(use: Pick<PackageUse, 'loadNumber' | 'loadStatus'>, day: string | null): string {
  const status = USE_STATUS_WORD[use.loadStatus];
  return `Paquete de la carga ${use.loadNumber} (${day ? `${day}, ${status}` : status})`;
}

/** Mensaje claro del 404 del código: no es de una carga liberada de la sede de la cita. */
export const LOAD_CODE_NOT_FOUND_MESSAGE = 'Ese código no es de una carga liberada de esta sede';
