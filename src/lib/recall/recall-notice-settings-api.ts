import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

type Schemas = components['schemas'];

/** DX-391 · Avisos automáticos de recall por sede (Ajustes › Recall). Solo ADMIN, también al leer. */
export type LocationRecallNoticeSettings = Schemas['LocationRecallNoticeSettingsDto'];
export type UpdateRecallNoticeSettingsInput = Schemas['UpdateRecallNoticeSettingsDto'];

/** Los campos que se escriben a mano; las horas se eligen de una lista. */
export type RecallNoticeNumberField = 'daysBefore' | 'repeatEveryDays' | 'maxNotices' | 'maxMonthsOverdue';

/** Límites y textos de la API (`RECALL_NOTICE_LIMITS`). */
export const RECALL_NOTICE_LIMITS: Record<RecallNoticeNumberField, { min: number; max: number; message: string }> = {
  daysBefore: { min: 0, max: 60, message: 'El aviso previo va de 0 (sin aviso) a 60 días antes.' },
  repeatEveryDays: { min: 7, max: 180, message: 'Los avisos se repiten cada 7 a 180 días.' },
  maxNotices: { min: 1, max: 12, message: 'El tope de avisos va de 1 a 12.' },
  maxMonthsOverdue: { min: 1, max: 24, message: 'Se avisa hasta 1 a 24 meses después del vencimiento.' },
};
export const RECALL_NOTICE_FIELDS = Object.keys(RECALL_NOTICE_LIMITS) as RecallNoticeNumberField[];
export const RECALL_NOTICE_WINDOW_MESSAGE =
  'La franja horaria debe terminar después de empezar (por ejemplo, de 9 a 19).';

export type RecallNoticeField = RecallNoticeNumberField | 'window';

/** A qué campo va un 400 de la API, por su texto; `null` si no es de ninguno. */
export function recallNoticeErrorField(message: string): RecallNoticeField | null {
  if (message === RECALL_NOTICE_WINDOW_MESSAGE) return 'window';
  return RECALL_NOTICE_FIELDS.find((f) => RECALL_NOTICE_LIMITS[f].message === message) ?? null;
}

/** `GET /recall-notice-settings`: una fila por sede viva; sin configurar, los valores por defecto y apagado. */
export function listRecallNoticeSettings(token: string): Promise<LocationRecallNoticeSettings[]> {
  return apiFetch<LocationRecallNoticeSettings[]>('/recall-notice-settings', { token });
}

/** `PUT /recall-notice-settings/:locationId`. 409 `LOCATION_TIMEZONE_REQUIRED` si la sede no tiene zona horaria. */
export function updateRecallNoticeSettings(
  token: string,
  locationId: string,
  input: UpdateRecallNoticeSettingsInput,
): Promise<LocationRecallNoticeSettings> {
  return apiFetch<LocationRecallNoticeSettings>(`/recall-notice-settings/${encodeURIComponent(locationId)}`, {
    token,
    method: 'PUT',
    body: input,
  });
}
