import { apiFetch, apiFetchOrNull } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

// DX-126: recordatorios por WhatsApp Business. Los tipos salen del contrato.
export type WhatsappChannel = components['schemas']['WhatsappChannelDto'];
export type UpdateWhatsappChannelInput = components['schemas']['UpdateWhatsappChannelDto'];
export type LocationWhatsappSettings = components['schemas']['LocationWhatsappSettingsDto'];
export type UpdateLocationWhatsappInput = components['schemas']['UpdateLocationWhatsappSettingsDto'];
export type WhatsappLocationStats = components['schemas']['WhatsappLocationStatsDto'];

/** `GET /whatsapp/channel`: el canal de la clínica, sin secretos (solo ADMIN). */
export function getWhatsappChannel(token: string): Promise<WhatsappChannel> {
  return apiFetch<WhatsappChannel>('/whatsapp/channel', { token });
}

/** `PUT /whatsapp/channel`: alta o cambio. Un secreto sin enviar se conserva. */
export function saveWhatsappChannel(token: string, input: UpdateWhatsappChannelInput): Promise<WhatsappChannel> {
  return apiFetch<WhatsappChannel>('/whatsapp/channel', { method: 'PUT', body: input, token });
}

/** `DELETE /whatsapp/channel`: quita el canal y borra sus credenciales. */
export async function removeWhatsappChannel(token: string): Promise<void> {
  // 204 sin cuerpo.
  await apiFetchOrNull<null>('/whatsapp/channel', { method: 'DELETE', token });
}

/** `GET /whatsapp/locations`: WhatsApp de cada sede. */
export function listWhatsappLocations(token: string): Promise<LocationWhatsappSettings[]> {
  return apiFetch<LocationWhatsappSettings[]>('/whatsapp/locations', { token });
}

/** `PUT /whatsapp/locations/:id`: activo, antelaciones y tope de una sede. */
export function saveWhatsappLocation(
  token: string,
  locationId: string,
  input: UpdateLocationWhatsappInput,
): Promise<LocationWhatsappSettings> {
  return apiFetch<LocationWhatsappSettings>(`/whatsapp/locations/${encodeURIComponent(locationId)}`, {
    method: 'PUT',
    body: input,
    token,
  });
}

/** `GET /whatsapp/stats`: panel «Mensajes», el mes de cada sede. */
export function getWhatsappStats(token: string): Promise<WhatsappLocationStats[]> {
  return apiFetch<WhatsappLocationStats[]>('/whatsapp/stats', { token });
}

/** ¿Hay algo que enseñar en el panel? (sin envíos: estado vacío). */
export function hasAnyMessage(rows: readonly WhatsappLocationStats[]): boolean {
  return rows.some((r) => r.sent + r.failed + r.capped + r.pending > 0);
}

/** «diciembre de 2026» a partir de «2026-12» (día civil, sin zona). */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}
