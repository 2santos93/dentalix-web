import { apiFetch, apiFetchOrNull } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { civilDateLabel } from '@/lib/format/date';
import type { RegionalFormat } from '@/lib/format/regional-format';

// DX-126: recordatorios por WhatsApp Business. Los tipos salen del contrato.
export type WhatsappChannel = components['schemas']['WhatsappChannelDto'];
export type UpdateWhatsappChannelInput = components['schemas']['UpdateWhatsappChannelDto'];
export type LocationWhatsappSettings = components['schemas']['LocationWhatsappSettingsDto'];
export type UpdateLocationWhatsappInput = components['schemas']['UpdateLocationWhatsappSettingsDto'];
export type WhatsappLocationStats = components['schemas']['WhatsappLocationStatsDto'];
export type WhatsappMessagePage = components['schemas']['WhatsappMessagePageDto'];
export type WhatsappMessage = components['schemas']['WhatsappMessageDto'];
export type WhatsappReplyContact = components['schemas']['WhatsappReplyContactDto'];
export type WhatsappAssistantSettings = components['schemas']['WhatsappAssistantSettingsDto'];
export type UpdateWhatsappAssistantInput = components['schemas']['UpdateWhatsappAssistantSettingsDto'];
export type WhatsappAssistantOption = components['schemas']['WhatsappAssistantOption'];

/** DX-575: las opciones del menú del asistente, en el orden en que las ofrece. */
export const ASSISTANT_OPTIONS: readonly WhatsappAssistantOption[] = ['CONFIRM', 'RESCHEDULE', 'BOOK'];
/** Como las lee el paciente en el botón (los textos de la API). */
export const ASSISTANT_OPTION_LABELS: Record<WhatsappAssistantOption, string> = {
  CONFIRM: 'Confirmar mi cita',
  RESCHEDULE: 'Cambiar mi cita',
  BOOK: 'Pedir una cita',
};
export const ASSISTANT_WELCOME_MAX = 500;
/** Los mismos textos que da la API en su 400. */
export const ASSISTANT_MESSAGES = {
  welcomeTooLong: `El mensaje de bienvenida admite hasta ${ASSISTANT_WELCOME_MAX} caracteres.`,
  days: 'Elige al menos un día de atención.',
  hours: 'La hora de cierre de recepción debe ser posterior a la de apertura.',
} as const;

/** Un minuto del día (0–1440) con el reloj de la sede; 1440 es la medianoche del final del día. */
export function assistantClock(minute: number, fmt: RegionalFormat): string {
  return minute === 1440 ? 'medianoche' : fmt.clock(Math.floor(minute / 60), minute % 60);
}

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

/** `GET /whatsapp/assistant`: el asistente de cada sede (DX-575, solo ADMIN). */
export function listWhatsappAssistants(token: string): Promise<WhatsappAssistantSettings[]> {
  return apiFetch<WhatsappAssistantSettings[]>('/whatsapp/assistant', { token });
}

/** `PUT /whatsapp/assistant/:id`: reemplaza el asistente de una sede. */
export function saveWhatsappAssistant(
  token: string,
  locationId: string,
  input: UpdateWhatsappAssistantInput,
): Promise<WhatsappAssistantSettings> {
  return apiFetch<WhatsappAssistantSettings>(`/whatsapp/assistant/${encodeURIComponent(locationId)}`, {
    method: 'PUT',
    body: input,
    token,
  });
}

/** `GET /whatsapp/stats`: panel «Mensajes», el mes de cada sede. */
export function getWhatsappStats(token: string): Promise<WhatsappLocationStats[]> {
  return apiFetch<WhatsappLocationStats[]>('/whatsapp/stats', { token });
}

/** `GET /whatsapp/messages`: el detalle del mes de una sede, 20 por página (DX-126-bis). */
export function getWhatsappMessages(token: string, locationId: string, page = 1): Promise<WhatsappMessagePage> {
  const q = new URLSearchParams({ locationId, page: String(page) });
  return apiFetch<WhatsappMessagePage>(`/whatsapp/messages?${q.toString()}`, { token });
}

/** `POST /appointments/:id/whatsapp-reply/resolve`: «Atendida» (DX-126-bis). */
export async function resolveWhatsappReply(token: string, appointmentId: string): Promise<void> {
  // 204 sin cuerpo.
  await apiFetchOrNull<null>(`/appointments/${encodeURIComponent(appointmentId)}/whatsapp-reply/resolve`, {
    method: 'POST',
    token,
  });
}

/**
 * `GET /appointments/:id/whatsapp-reply/contact` (DX-126-ter): el móvil con el
 * que se contesta «Respondió por WhatsApp». Lo decide la API con la regla del
 * envío (el responsable de avisos, si lo hay): la web no calcula el destinatario.
 */
export function getWhatsappReplyContact(token: string, appointmentId: string): Promise<WhatsappReplyContact> {
  return apiFetch<WhatsappReplyContact>(
    `/appointments/${encodeURIComponent(appointmentId)}/whatsapp-reply/contact`,
    { token },
  );
}

/** Dígitos del número internacional («+58 414-1234567» → «584141234567»). */
export function waDigits(international: string | null | undefined): string | null {
  const digits = international?.replace(/\D/g, '') ?? '';
  return digits.length >= 8 ? digits : null;
}

/** Páginas del detalle (al menos 1). */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
}

/** ¿Hay algo que enseñar en el panel? (sin envíos: estado vacío). */
export function hasAnyMessage(rows: readonly WhatsappLocationStats[]): boolean {
  return rows.some((r) => r.sent + r.failed + r.capped + r.skipped + r.pending > 0);
}

/** «diciembre de 2026» a partir de «2026-12» (día civil, sin zona). */
export function monthLabel(month: string): string {
  return civilDateLabel(`${month}-01`, { month: 'long', year: 'numeric' }, month);
}
