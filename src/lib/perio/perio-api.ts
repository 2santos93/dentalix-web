import { statusLabels } from '@/lib/status/tones';
import { apiFetch, apiFetchOrNull } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

export type PerioExamSummary = components['schemas']['PerioExamSummaryDto'];
export type PerioExamDetail = components['schemas']['PerioExamDetailDto'];
export type PerioIndices = components['schemas']['PerioIndicesDto'];
export type PerioSiteMeasure = components['schemas']['PerioSiteMeasureDto'];
export type PerioToothMeasure = components['schemas']['PerioToothMeasureDto'];
export type PerioSite = components['schemas']['PerioSite'];
export type PerioExamStatus = components['schemas']['PerioExamStatus'];
export type CreatePerioExamInput = components['schemas']['CreatePerioExamDto'];
export type SavePerioMeasuresInput = components['schemas']['SavePerioMeasuresDto'];
export type PerioThresholds = components['schemas']['PerioThresholdsDto'];
export type PerioSettings = components['schemas']['PerioSettingsDto'];
export type UpdatePerioSettingsInput = components['schemas']['UpdatePerioSettingsDto'];
export type PerioComparison = components['schemas']['PerioComparisonDto'];
export type PerioComparisonExam = components['schemas']['PerioComparisonExamDto'];
export type PerioComparisonSite = components['schemas']['PerioComparisonSiteDto'];
export type PerioComparisonValue = components['schemas']['PerioComparisonValueDto'];

/** Umbrales de fábrica de la API (DX-066): alerta ≥ 4 mm, severo ≥ 6 mm. */
export const DEFAULT_PERIO_THRESHOLDS: PerioThresholds = { pdAlertMm: 4, pdSevereMm: 6 };

/**
 * Quién usa el periodontograma: los mismos roles que la API (CLINICAL_ROLES).
 * Recepción no. Solo decide qué se PINTA; el servidor vuelve a comprobarlo.
 */
export const PERIO_ROLES: readonly ClinicRole[] = ['DENTIST', 'ASSISTANT', 'ADMIN'];

/** `null` (sin sesión de clínica legible) cuenta como "sin permiso". */
export function canUsePerio(role: ClinicRole | null): boolean {
  return role !== null && PERIO_ROLES.includes(role);
}

export { canManagePerioSettings } from './perio-roles';

function examsPath(patientId: string): string {
  return `/patients/${encodeURIComponent(patientId)}/perio-exams`;
}

function examPath(patientId: string, examId: string): string {
  return `${examsPath(patientId)}/${encodeURIComponent(examId)}`;
}

/**
 * `GET /patients/:id/perio-exams` — histórico, fecha desc, con índices y sin
 * medidas (DX-103: como mucho los 100 más recientes).
 */
export async function listPerioExams(
  token: string,
  patientId: string,
): Promise<PerioExamSummary[]> {
  return apiFetch<PerioExamSummary[]>(examsPath(patientId), { token });
}

/** `POST /patients/:id/perio-exams` — crea un borrador. */
export async function createPerioExam(
  token: string,
  patientId: string,
  input: CreatePerioExamInput,
): Promise<PerioExamDetail> {
  return apiFetch<PerioExamDetail>(examsPath(patientId), {
    method: 'POST',
    body: input,
    token,
  });
}

/** `GET /patients/:id/perio-exams/:examId` — medidas con NIC calculado. */
export async function getPerioExam(
  token: string,
  patientId: string,
  examId: string,
): Promise<PerioExamDetail> {
  return apiFetch<PerioExamDetail>(examPath(patientId, examId), { token });
}

/**
 * `PUT .../measures` — upsert de los sitios/dientes que vienen (un sitio
 * vacío limpia la celda). 400 con el detalle si algo está fuera de rango; 409
 * si el examen ya está finalizado.
 */
export async function savePerioMeasures(
  token: string,
  patientId: string,
  examId: string,
  input: SavePerioMeasuresInput,
): Promise<PerioExamDetail> {
  return apiFetch<PerioExamDetail>(`${examPath(patientId, examId)}/measures`, {
    method: 'PUT',
    body: input,
    token,
  });
}

/** `PATCH .../:examId` — solo las notas de un DRAFT (409 si es FINAL). */
export async function updatePerioNotes(
  token: string,
  patientId: string,
  examId: string,
  notes: string | null,
): Promise<PerioExamDetail> {
  return apiFetch<PerioExamDetail>(examPath(patientId, examId), {
    method: 'PATCH',
    body: { notes },
    token,
  });
}

/**
 * `GET .../perio-exams/compare?examIds=` — 2 a 4 exámenes FINAL, por fecha
 * ascendente, con PD/NIC por sitio y su Δ (DX-066).
 */
export async function comparePerioExams(
  token: string,
  patientId: string,
  examIds: readonly string[],
): Promise<PerioComparison> {
  const query = new URLSearchParams({ examIds: examIds.join(',') });
  return apiFetch<PerioComparison>(`${examsPath(patientId)}/compare?${query.toString()}`, { token });
}

/** `GET /perio/settings` — umbrales de la clínica (roles clínicos). */
export async function getPerioSettings(token: string): Promise<PerioSettings> {
  return apiFetch<PerioSettings>('/perio/settings', { token });
}

/** `PUT /perio/settings` — solo ADMIN. */
export async function updatePerioSettings(
  token: string,
  input: UpdatePerioSettingsInput,
): Promise<PerioSettings> {
  return apiFetch<PerioSettings>('/perio/settings', { method: 'PUT', body: input, token });
}

/** `POST .../finalize` — el examen queda inmutable. */
export async function finalizePerioExam(
  token: string,
  patientId: string,
  examId: string,
): Promise<PerioExamDetail> {
  return apiFetch<PerioExamDetail>(`${examPath(patientId, examId)}/finalize`, {
    method: 'POST',
    token,
  });
}

/** `DELETE .../:examId` — solo borradores. */
export async function deletePerioExam(
  token: string,
  patientId: string,
  examId: string,
): Promise<void> {
  // 204 sin cuerpo.
  await apiFetchOrNull<void>(examPath(patientId, examId), {
    method: 'DELETE',
    token,
  });
}

export const PERIO_STATUS_LABELS: Record<PerioExamStatus, string> = statusLabels('perioExam');

/**
 * Mensaje a mostrar ante un fallo de la API de periodontograma: el helper común
 * (`apiErrorMessage`, DX-063) conserva el texto del servidor cuando ya viene en
 * español (rangos, fecha, examen ya finalizado) y sustituye el resto; 5xx y
 * errores desconocidos caen en el `fallback` de la pantalla.
 */
export function perioErrorMessage(err: unknown, fallback: string): string {
  return apiErrorMessage(err, fallback);
}

/** Vista imprimible del informe para el paciente (DX-066); se abre en otra pestaña. */
export function perioReportPrintHref(patientId: string, examId: string): string {
  return `/print/patients/${encodeURIComponent(patientId)}/perio-report?exam=${encodeURIComponent(examId)}`;
}

/** Máximo de las notas del examen (la API rechaza más con 400). */
export const PERIO_NOTES_MAX = 2000;
