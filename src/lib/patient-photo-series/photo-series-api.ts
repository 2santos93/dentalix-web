import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

// Series fotográficas del paciente (DX-444): qué foto ocupa cada toma de una
// plantilla. La foto en sí es un documento «Foto» de la ficha (DX-151).
export type PhotoSeries = components['schemas']['PhotoSeriesDto'];
export type PhotoSeriesSlot = components['schemas']['PhotoSeriesSlotDto'];
export type PhotoSeriesTemplate = components['schemas']['PhotoSeriesTemplate'];
export type CreatePhotoSeriesInput = components['schemas']['CreatePhotoSeriesDto'];

export const PHOTO_SERIES_LABEL_MAX = 80;

export const PHOTO_SERIES_TEMPLATE_LABELS: Record<PhotoSeriesTemplate, string> = {
  ORTHODONTICS: 'Ortodoncia',
  AESTHETIC_BEFORE_AFTER: 'Antes/después',
};

/** Qué tomas trae cada plantilla, para elegirla. */
export const PHOTO_SERIES_TEMPLATE_HINTS: Record<PhotoSeriesTemplate, string> = {
  ORTHODONTICS: '8 tomas: 3 de la cara y 5 intraorales.',
  AESTHETIC_BEFORE_AFTER: '4 tomas: sonrisa e intraoral frontal, antes y después.',
};

export const PHOTO_SERIES_TEMPLATES = Object.keys(PHOTO_SERIES_TEMPLATE_LABELS) as PhotoSeriesTemplate[];

/** Crear series y poner fotos: el personal clínico. La API lo vuelve a comprobar. */
export function canWritePhotoSeries(role: ClinicRole | null): boolean {
  return role === 'ADMIN' || role === 'DENTIST' || role === 'ASSISTANT';
}

/** Anula quien la creó o un ADMIN, y solo una viva. */
export function canVoidPhotoSeries(
  role: ClinicRole | null,
  series: { voidedAt: string | null; createdById: string },
  userId: string | null,
): boolean {
  if (!canWritePhotoSeries(role) || series.voidedAt !== null) return false;
  return role === 'ADMIN' || (userId !== null && series.createdById === userId);
}

/** La toma tiene una foto que cuenta (una anulada después vuelve a faltar). */
export function isSlotFilled(slot: PhotoSeriesSlot): boolean {
  return slot.photo !== null && !slot.photo.documentVoided;
}

/**
 * Pone en `current` solo la toma `position` de `fresh`. Con varias subidas a la
 * vez las respuestas llegan desordenadas: cambiar la serie entera borraría de
 * la pantalla una foto ya puesta.
 */
export function mergeSlot(current: PhotoSeries, fresh: PhotoSeries, position: number): PhotoSeries {
  const next = fresh.slots.find((s) => s.position === position);
  if (!next) return current;
  const slots = current.slots.map((s) => (s.position === position ? next : s));
  return { ...current, slots, completed: slots.filter(isSlotFilled).length };
}

/**
 * La foto de la misma toma en la serie anterior con la misma plantilla, o null.
 * `all` viene de la API: la más reciente primero.
 */
export function previousSlotPhoto(
  all: PhotoSeries[],
  current: PhotoSeries,
  position: number,
): { documentId: string; series: PhotoSeries } | null {
  const older = all.slice(all.findIndex((s) => s.id === current.id) + 1);
  for (const series of older) {
    if (series.voidedAt !== null || series.template !== current.template) continue;
    const slot = series.slots.find((s) => s.position === position);
    if (slot?.photo?.inlineViewable && isSlotFilled(slot)) return { documentId: slot.photo.documentId, series };
  }
  return null;
}

function seriesPath(patientId: string, suffix = ''): string {
  return `/patients/${encodeURIComponent(patientId)}/photo-series${suffix}`;
}

/** Más reciente primero, anuladas incluidas. */
export function listPhotoSeries(token: string, patientId: string): Promise<PhotoSeries[]> {
  return apiFetch<PhotoSeries[]>(seriesPath(patientId), { token });
}

export function createPhotoSeries(
  token: string,
  patientId: string,
  input: CreatePhotoSeriesInput,
): Promise<PhotoSeries> {
  return apiFetch<PhotoSeries>(seriesPath(patientId), { method: 'POST', token, body: input });
}

/** Pone (o reemplaza) la foto de una toma. Repetir la misma no cambia nada. */
export function linkSeriesPhoto(
  token: string,
  patientId: string,
  seriesId: string,
  position: number,
  documentId: string,
): Promise<PhotoSeries> {
  return apiFetch<PhotoSeries>(seriesPath(patientId, `/${encodeURIComponent(seriesId)}/slots/${position}`), {
    method: 'PUT',
    token,
    body: { documentId },
  });
}

export function voidPhotoSeries(
  token: string,
  patientId: string,
  seriesId: string,
  reason: string,
): Promise<PhotoSeries> {
  return apiFetch<PhotoSeries>(seriesPath(patientId, `/${encodeURIComponent(seriesId)}/void`), {
    method: 'POST',
    token,
    body: { reason },
  });
}
