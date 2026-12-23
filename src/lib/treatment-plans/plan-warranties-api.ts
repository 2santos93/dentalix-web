import { apiFetch } from '@/lib/api/client';
import { idempotencyHeaders } from '@/lib/api/idempotency-key';
import type { components } from '@/lib/api/schema';
import type { TreatmentPlanItem } from '@/lib/treatment-plans/treatment-plans-api';

// Garantías y retratamientos (DX-217). Las formas salen del Swagger de la API.
export type PlanWarranties = components['schemas']['PlanWarrantiesDto'];
export type ItemWarranty = components['schemas']['ItemWarrantyDto'];
export type ItemRedo = components['schemas']['ItemRedoDto'];
export type RegisterRedoInput = components['schemas']['RegisterRedoDto'];
export type RedoReason = RegisterRedoInput['reason'];

/** Como `REDO_REASON_NOTE_MAX` en la API. */
export const REDO_NOTE_MAX = 300;

export const REDO_REASON_LABELS: Record<RedoReason, string> = {
  FAILURE: 'Fracaso del tratamiento',
  FRACTURE: 'Fractura',
  DEBONDING: 'Descementado o desprendido',
  PATIENT_DISSATISFIED: 'Paciente no conforme',
  OTHER: 'Otro',
};
export const REDO_REASONS = Object.keys(REDO_REASON_LABELS) as RedoReason[];

/** `GET /treatment-plans/:id/warranties`: la garantía de lo realizado y los retratamientos del plan. */
export function getPlanWarranties(token: string, planId: string): Promise<PlanWarranties> {
  return apiFetch<PlanWarranties>(`/treatment-plans/${planId}/warranties`, { token });
}

/**
 * `POST /treatment-plans/:id/items/:itemId/redo`. El ítem creado puede quedar en
 * OTRO plan (`planId`) si el del original ya no se puede editar.
 */
export function registerRedo(
  token: string,
  planId: string,
  itemId: string,
  input: RegisterRedoInput,
  idempotencyKey: string,
): Promise<TreatmentPlanItem> {
  return apiFetch<TreatmentPlanItem>(`/treatment-plans/${planId}/items/${itemId}/redo`, {
    method: 'POST',
    body: input,
    token,
    ...idempotencyHeaders(idempotencyKey),
  });
}

/** ¿Es un retratamiento sin cobro? Su precio (0) y su descuento no cambian: la API responde 409. */
export function isWaivedRedo(item: Pick<TreatmentPlanItem, 'redoWaivedAmount'>): boolean {
  return item.redoWaivedAmount != null;
}
