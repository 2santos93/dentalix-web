import { apiFetch, apiFetchText } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

/**
 * DX-171 · Encuesta de satisfacción tras la visita: ajustes por sede, el
 * estado de la encuesta de una cita (y su wa.me), la página pública y el
 * informe «Satisfacción». Los tipos salen del contrato generado.
 */
type Schemas = components['schemas'];

export type LocationSurveySettings = Schemas['LocationSurveySettingsDto'];
export type UpdateSurveySettingsInput = Schemas['UpdateSurveySettingsDto'];
export type AppointmentSurvey = Schemas['AppointmentSurveyDto'];
export type SurveyWhatsAppLink = Schemas['SurveyWhatsAppLinkDto'];
export type SurveySkipReason = Schemas['SatisfactionSurveySkipReason'];
export type PublicSurvey = Schemas['PublicSurveyDto'];
export type PublicSurveyAnswer = Schemas['PublicSurveyAnswerDto'];
export type SatisfactionReport = Schemas['SatisfactionReportDto'];

/** Límites de la API (DTO y CHECK de la tabla). */
export const SURVEY_LIMITS = {
  delayHours: { min: 1, max: 72 },
  minIntervalDays: { min: 0, max: 365 },
  sendFromHour: { min: 0, max: 23 },
  sendUntilHour: { min: 1, max: 24 },
  reviewUrlMax: 500,
  commentMax: 500,
} as const;

/** Lo que trae una sede sin configurar (la API). */
export const DEFAULT_SURVEY_SETTINGS: UpdateSurveySettingsInput = {
  enabled: false,
  emailEnabled: true,
  whatsappEnabled: true,
  delayHours: 2,
  minIntervalDays: 30,
  sendFromHour: 9,
  sendUntilHour: 19,
  reviewUrl: null,
};

/** Los mensajes de la API, para validar antes de enviar con sus mismos textos. */
export const SURVEY_MESSAGES = {
  delay: `La encuesta sale de ${SURVEY_LIMITS.delayHours.min} a ${SURVEY_LIMITS.delayHours.max} horas después de terminar la visita.`,
  interval: `El intervalo entre encuestas a un mismo paciente va de ${SURVEY_LIMITS.minIntervalDays.min} a ${SURVEY_LIMITS.minIntervalDays.max} días.`,
  window: 'La franja horaria debe terminar después de empezar (por ejemplo, de 9 a 19).',
  channel: 'Elige al menos un canal (email o WhatsApp) para activar la encuesta.',
  reviewUrl: `El enlace de reseña tiene que empezar por https://, sin espacios y con ${SURVEY_LIMITS.reviewUrlMax} caracteres como máximo.`,
} as const;

/** El enlace vale 7 días desde el envío (la API). */
export const SURVEY_LINK_DAYS = 7;

/** Configurar la encuesta y ver el informe: solo ADMIN (la API responde 403 a los demás). */
export function canManageSurvey(role: ClinicRole | null): boolean {
  return role === 'ADMIN';
}

/** ¿Vale como enlace de reseña? El mismo criterio que la API: https, sin espacios, con dominio, ≤ 500. Vacío vale (= sin enlace). */
export function isValidReviewUrl(value: string): boolean {
  const url = value.trim();
  if (!url) return true;
  if (url.length > SURVEY_LIMITS.reviewUrlMax || /\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

/** `GET /satisfaction-survey-settings`: una fila por sede viva. */
export function listSurveySettings(token: string): Promise<LocationSurveySettings[]> {
  return apiFetch<LocationSurveySettings[]>('/satisfaction-survey-settings', { token });
}

/** `PUT /satisfaction-survey-settings/:locationId`: reemplaza los ajustes de una sede. */
export function updateSurveySettings(
  token: string,
  locationId: string,
  input: UpdateSurveySettingsInput,
): Promise<LocationSurveySettings> {
  return apiFetch<LocationSurveySettings>(`/satisfaction-survey-settings/${encodeURIComponent(locationId)}`, {
    method: 'PUT',
    body: input,
    token,
  });
}

/** `GET /appointments/:id/satisfaction-survey`: el estado, sin la nota ni el comentario. */
export function getAppointmentSurvey(token: string, appointmentId: string): Promise<AppointmentSurvey> {
  return apiFetch<AppointmentSurvey>(`/appointments/${encodeURIComponent(appointmentId)}/satisfaction-survey`, {
    token,
  });
}

/** `POST /appointments/:id/satisfaction-survey/whatsapp`: el wa.me (la primera vez la marca enviada). */
export function sendSurveyWhatsApp(token: string, appointmentId: string): Promise<SurveyWhatsAppLink> {
  return apiFetch<SurveyWhatsAppLink>(
    `/appointments/${encodeURIComponent(appointmentId)}/satisfaction-survey/whatsapp`,
    { method: 'POST', token },
  );
}

/** `GET /public/satisfaction-surveys/:token` (sin sesión; la clínica sale del host). */
export function getPublicSurvey(linkToken: string): Promise<PublicSurvey> {
  return apiFetch<PublicSurvey>(`/public/satisfaction-surveys/${encodeURIComponent(linkToken)}`);
}

/** `POST /public/satisfaction-surveys/:token`: la respuesta (una sola vez). */
export function answerPublicSurvey(
  linkToken: string,
  input: { score: number; comment?: string | null },
): Promise<PublicSurveyAnswer> {
  return apiFetch<PublicSurveyAnswer>(`/public/satisfaction-surveys/${encodeURIComponent(linkToken)}`, {
    method: 'POST',
    body: input,
  });
}

export interface SatisfactionFilters {
  /** Días civiles AAAA-MM-DD (día del envío en la zona de cada sede). */
  from: string;
  to: string;
  locationId?: string;
  providerId?: string;
}

function params(filters: SatisfactionFilters): string {
  const p = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.locationId) p.set('locationId', filters.locationId);
  if (filters.providerId) p.set('providerId', filters.providerId);
  return p.toString();
}

/** `GET /reports/satisfaction` (solo ADMIN). */
export function getSatisfactionReport(token: string, filters: SatisfactionFilters): Promise<SatisfactionReport> {
  return apiFetch<SatisfactionReport>(`/reports/satisfaction?${params(filters)}`, { token });
}

/** `GET /reports/satisfaction.csv` (solo ADMIN): los mismos filtros, sin datos del paciente. */
export function downloadSatisfactionCsv(token: string, filters: SatisfactionFilters): Promise<string> {
  return apiFetchText(`/reports/satisfaction.csv?${params(filters)}`, { token });
}

/** Por qué no salió la encuesta de una cita, en una frase para recepción. */
export const SURVEY_SKIP_LABELS: Record<SurveySkipReason, string> = {
  OPTED_OUT: 'El paciente se dio de baja de los avisos.',
  CHANNEL_NONE: 'El paciente no quiere recibir avisos.',
  CHANNEL_DISABLED: 'Su canal preferido está apagado en la sede.',
  NO_EMAIL: 'No tiene email (ni un responsable con email).',
  NO_PHONE: 'No tiene un móvil válido para WhatsApp.',
  NO_CONSENT: 'Revocó el consentimiento de tratamiento de datos.',
  RECENT_SURVEY: 'Ya respondió o recibió una encuesta hace poco.',
  NO_LINK_HOST: 'La clínica no tiene dirección web para los enlaces.',
};

/** NPS con signo: «+30», «0», «−20». */
export function npsText(nps: number | null): string {
  if (nps === null) return '—';
  if (nps > 0) return `+${nps}`;
  if (nps < 0) return `−${Math.abs(nps)}`;
  return '0';
}
