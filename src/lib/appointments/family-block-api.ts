import { apiFetch } from '@/lib/api/client';
import { ApiError } from '@/lib/api/api-error';
import type { components } from '@/lib/api/schema';

/**
 * DX-563: citas del grupo familiar en un paso. Cliente de las tres rutas de
 * `/appointments/family-block`: los miembros de la familia de un paciente, los
 * huecos para varios a la vez y crear sus citas (todas o ninguna). Los textos
 * de las razones los manda la API (`reasons[].message`).
 */

export type FamilyMember = components['schemas']['FamilyMemberDto'];
export type SearchFamilyBlockInput = components['schemas']['SearchFamilyBlockDto'];
export type FamilyBlockOpenings = components['schemas']['FamilyBlockOpeningsDto'];
export type FamilyBlockOption = components['schemas']['FamilyBlockOptionDto'];
export type ConfirmFamilyBlockInput = components['schemas']['ConfirmFamilyBlockDto'];
export type CreatedFamilyBlock = components['schemas']['CreatedFamilyBlockDto'];
export type FamilyBlockConflictItem = components['schemas']['FamilyBlockConflictItemDto'];

/** Pacientes de un bloque, contando el de la cita de partida. */
export const FAMILY_BLOCK_MIN = 2;
export const FAMILY_BLOCK_MAX = 6;
/** Profesionales que acepta una búsqueda. */
export const FAMILY_BLOCK_MAX_PROVIDERS = 6;

/** 409 de crear: alguna cita ya no cabe y no se creó ninguna. */
export const APPOINTMENT_FAMILY_BLOCK_CONFLICT = 'APPOINTMENT_FAMILY_BLOCK_CONFLICT';
/** 409 de crear: la cita de partida cambió a la vez. */
export const APPOINTMENT_FAMILY_BLOCK_STALE = 'APPOINTMENT_FAMILY_BLOCK_STALE';

const BASE = '/appointments/family-block';

function locationHeaders(locationId?: string) {
  return locationId ? { headers: { 'X-Location-Id': locationId } } : {};
}

/** `GET …/members`: el resto de la familia, con su próxima cita o su recall vencido. */
export function listFamilyMembers(token: string, patientId: string): Promise<FamilyMember[]> {
  return apiFetch<FamilyMember[]>(`${BASE}/members?patientId=${encodeURIComponent(patientId)}`, { token });
}

/** `POST …`: huecos seguidos o a la vez. No escribe nada. */
export function searchFamilyBlock(
  token: string,
  input: SearchFamilyBlockInput,
  locationId?: string,
): Promise<FamilyBlockOpenings> {
  return apiFetch<FamilyBlockOpenings>(BASE, { method: 'POST', body: input, token, ...locationHeaders(locationId) });
}

/**
 * `POST …/confirm`: crea todas las citas o ninguna. El 409
 * `APPOINTMENT_FAMILY_BLOCK_CONFLICT` trae en `ApiError.familyBlockConflicts`
 * las que no caben.
 */
export function confirmFamilyBlock(
  token: string,
  input: ConfirmFamilyBlockInput,
  locationId?: string,
): Promise<CreatedFamilyBlock> {
  return apiFetch<CreatedFamilyBlock>(`${BASE}/confirm`, {
    method: 'POST',
    body: input,
    token,
    ...locationHeaders(locationId),
  });
}

/** Las citas del 409 `APPOINTMENT_FAMILY_BLOCK_CONFLICT`, o `null` si el error es otro. */
export function familyBlockConflictsOf(err: unknown): readonly FamilyBlockConflictItem[] | null {
  return err instanceof ApiError && err.status === 409 && err.code === APPOINTMENT_FAMILY_BLOCK_CONFLICT
    ? (err.familyBlockConflicts ?? [])
    : null;
}

/** El 409 `APPOINTMENT_FAMILY_BLOCK_STALE`: hay que recargar la agenda y repetir. */
export function isFamilyBlockStale(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === APPOINTMENT_FAMILY_BLOCK_STALE;
}
