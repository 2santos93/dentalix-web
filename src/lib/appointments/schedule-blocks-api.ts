import { apiFetch, apiFetchOrNull } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

// DX-122: la API documenta los bloqueos con @ApiProperty, así que los tipos
// salen tal cual del contrato generado.
// DX-446: el listado de la agenda trae además los tipos reservados, su
// liberación y si ya se liberó.
export type ScheduleBlock = components['schemas']['ScheduleBlockListItemDto'];
export type SavedScheduleBlock = components['schemas']['ScheduleBlockDto'];
export type CreateScheduleBlockInput = components['schemas']['CreateScheduleBlockDto'];
export type AffectedAppointment = components['schemas']['AffectedAppointmentDto'];
/** Las primeras 50 citas afectadas por hora y cuántas hay en total. */
export type AffectedAppointmentsPage = components['schemas']['AffectedAppointmentsPageDto'];

/**
 * Quién crea, cambia y retira bloqueos (como la API): ADMIN y recepción, y el
 * odontólogo solo su propia agenda (la API responde 403 a lo demás). La
 * asistente los ve, pero no los crea.
 */
export function canWriteScheduleBlocks(role: ClinicRole | null): boolean {
  return role === 'ADMIN' || role === 'RECEPTION' || role === 'DENTIST';
}

/** El odontólogo no elige profesional ni bloquea la sede: solo su agenda. */
export function blocksOwnAgendaOnly(role: ClinicRole | null): boolean {
  return role === 'DENTIST';
}

/** `GET /schedule-blocks?from&to[&locationId][&providerIds]` (máx. 92 días). */
export async function listScheduleBlocks(
  token: string,
  params: { from: string; to: string; locationId?: string; providerIds?: string[] },
): Promise<ScheduleBlock[]> {
  const search = new URLSearchParams({ from: params.from, to: params.to });
  if (params.locationId) search.set('locationId', params.locationId);
  for (const id of params.providerIds ?? []) search.append('providerIds', id);
  return apiFetch<ScheduleBlock[]>(`/schedule-blocks?${search.toString()}`, { token });
}

/** Citas vivas que quedarían dentro de un bloqueo (antes de confirmarlo). */
export async function listAffectedAppointments(
  token: string,
  params: { start: string; end: string; providerId?: string; locationId?: string },
): Promise<AffectedAppointmentsPage> {
  const search = new URLSearchParams({ start: params.start, end: params.end });
  if (params.providerId) search.set('providerId', params.providerId);
  if (params.locationId) search.set('locationId', params.locationId);
  return apiFetch<AffectedAppointmentsPage>(
    `/schedule-blocks/affected-appointments?${search.toString()}`,
    { token },
  );
}

/** 409 si hay citas dentro y no viene `confirmAffected: true` (no se tocan). */
export async function createScheduleBlock(
  token: string,
  input: CreateScheduleBlockInput,
): Promise<SavedScheduleBlock> {
  return apiFetch<SavedScheduleBlock>('/schedule-blocks', { method: 'POST', body: input, token });
}

/** Borrado lógico; la API responde 204 sin cuerpo. */
export async function deleteScheduleBlock(token: string, id: string): Promise<void> {
  await apiFetchOrNull<null>(`/schedule-blocks/${id}`, { method: 'DELETE', token });
}

export type UpdateScheduleBlockInput = components['schemas']['UpdateScheduleBlockDto'];

/**
 * DX-471: cambia un bloqueo (rango, nota, tipos y liberación de un reservado).
 * 409 si el nuevo rango cubre citas y no viene `confirmAffected: true`.
 */
export async function updateScheduleBlock(
  token: string,
  id: string,
  input: UpdateScheduleBlockInput,
): Promise<SavedScheduleBlock> {
  return apiFetch<SavedScheduleBlock>(`/schedule-blocks/${id}`, { method: 'PATCH', body: input, token });
}

// DX-471: reservados recurrentes por día de la semana (una fila por día).
export type ReservedSeries = components['schemas']['ReservedSeriesDto'];
export type ReservedSeriesRule = components['schemas']['ReservedSeriesRuleDto'];
export type CreateReservedSeriesInput = components['schemas']['CreateReservedSeriesDto'];

/** 409 si algún día tiene citas y no viene `confirmAffected: true` (no se tocan). */
export async function createReservedSeries(
  token: string,
  input: CreateReservedSeriesInput,
): Promise<ReservedSeries> {
  return apiFetch<ReservedSeries>('/schedule-blocks/series', { method: 'POST', body: input, token });
}

/** La regla de la serie leída de sus días que quedan por delante. */
export async function getReservedSeries(token: string, seriesId: string): Promise<ReservedSeries> {
  return apiFetch<ReservedSeries>(`/schedule-blocks/series/${seriesId}`, { token });
}

/** «Este día y los siguientes»: sustituye los días desde `fromDate` que no han empezado. */
export async function updateReservedSeries(
  token: string,
  seriesId: string,
  input: ReservedSeriesRule,
): Promise<ReservedSeries> {
  return apiFetch<ReservedSeries>(`/schedule-blocks/series/${seriesId}`, { method: 'PATCH', body: input, token });
}

/** Quita los días de la serie desde `fromDate` (zona de la sede) que no han empezado. */
export async function deleteReservedSeries(token: string, seriesId: string, fromDate?: string): Promise<void> {
  const query = fromDate ? `?fromDate=${encodeURIComponent(fromDate)}` : '';
  await apiFetch<{ retired: number }>(`/schedule-blocks/series/${seriesId}${query}`, { method: 'DELETE', token });
}
