import { ApiError, apiFetch, apiFetchOrNull } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

// DX-578: claves de la API pública de la clínica y destinos de avisos (webhooks).
type Schemas = components['schemas'];

export type ApiKeyScope = Schemas['ApiKeyScope'];
export type ApiKey = Schemas['ApiKeyDto'];
export type CreatedApiKey = Schemas['CreatedApiKeyDto'];
export type WebhookEvent = Schemas['WebhookEvent'];
export type WebhookEndpoint = Schemas['WebhookEndpointDto'];
export type CreatedWebhookEndpoint = Schemas['CreatedWebhookEndpointDto'];
export type WebhookDelivery = Schemas['WebhookDeliveryDto'];

/** Límites que también valida la API. */
export const INTEGRATION_NAME_MAX = 80;
export const WEBHOOK_URL_MAX = 500;

export const API_KEY_SCOPES: { value: ApiKeyScope; label: string; hint: string }[] = [
  { value: 'appointments:read', label: 'Citas', hint: 'Hora, estado, sede, profesional y paciente. Sin el motivo ni las notas.' },
  { value: 'availability:read', label: 'Huecos libres', hint: 'Las horas disponibles de cada profesional.' },
  { value: 'patients:read', label: 'Pacientes', hint: 'Nombre, teléfono y correo. Nunca la historia clínica.' },
  { value: 'payments:read', label: 'Cobros', hint: 'Importe, moneda, fecha, medio de pago y anulaciones.' },
];

export const WEBHOOK_EVENTS: { value: WebhookEvent; label: string }[] = [
  { value: 'appointment.created', label: 'Cita creada' },
  { value: 'appointment.updated', label: 'Cita cambiada' },
  { value: 'appointment.cancelled', label: 'Cita cancelada' },
  { value: 'payment.created', label: 'Cobro registrado' },
  { value: 'payment.voided', label: 'Cobro anulado' },
];

const labelIn = <T extends string>(list: { value: T; label: string }[], value: T) =>
  list.find((item) => item.value === value)?.label ?? value;
export const scopeLabel = (value: ApiKeyScope) => labelIn(API_KEY_SCOPES, value);
export const eventLabel = (value: WebhookEvent) => labelIn(WEBHOOK_EVENTS, value);

/** Solo ADMIN (como la API, que además pide la verificación en dos pasos). */
export function canManageIntegrations(role: ClinicRole | null): boolean {
  return role === 'ADMIN';
}

export function isMfaRequired(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'INTEGRATIONS_MFA_REQUIRED';
}

/** `true` si la dirección tiene pinta de valer; quien decide es la API. */
export function looksLikeWebhookUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.');
  } catch {
    return false;
  }
}

const id = encodeURIComponent;

export function listApiKeys(token: string): Promise<ApiKey[]> {
  return apiFetch<ApiKey[]>('/integrations/api-keys', { token });
}

export function createApiKey(token: string, input: Schemas['CreateApiKeyDto']): Promise<CreatedApiKey> {
  return apiFetch<CreatedApiKey>('/integrations/api-keys', { method: 'POST', body: input, token });
}

export function revokeApiKey(token: string, keyId: string): Promise<ApiKey> {
  return apiFetch<ApiKey>(`/integrations/api-keys/${id(keyId)}/revoke`, { method: 'POST', token });
}

export function listWebhooks(token: string): Promise<WebhookEndpoint[]> {
  return apiFetch<WebhookEndpoint[]>('/integrations/webhooks', { token });
}

export function createWebhook(token: string, input: Schemas['CreateWebhookEndpointDto']): Promise<CreatedWebhookEndpoint> {
  return apiFetch<CreatedWebhookEndpoint>('/integrations/webhooks', { method: 'POST', body: input, token });
}

export function updateWebhook(
  token: string,
  webhookId: string,
  input: Schemas['UpdateWebhookEndpointDto'],
): Promise<WebhookEndpoint> {
  return apiFetch<WebhookEndpoint>(`/integrations/webhooks/${id(webhookId)}`, { method: 'PATCH', body: input, token });
}

export async function removeWebhook(token: string, webhookId: string): Promise<void> {
  // 204 sin cuerpo: `apiFetch` fallaría al leerlo como JSON.
  await apiFetchOrNull<never>(`/integrations/webhooks/${id(webhookId)}`, { method: 'DELETE', token });
}

export function listWebhookDeliveries(token: string, webhookId: string): Promise<WebhookDelivery[]> {
  return apiFetch<WebhookDelivery[]>(`/integrations/webhooks/${id(webhookId)}/deliveries`, { token });
}

export function resendWebhookDelivery(token: string, deliveryId: string): Promise<WebhookDelivery> {
  return apiFetch<WebhookDelivery>(`/integrations/webhook-deliveries/${id(deliveryId)}/resend`, { method: 'POST', token });
}
