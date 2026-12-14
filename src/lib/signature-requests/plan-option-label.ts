import { PLAN_STATUS_LABELS } from '@/lib/treatment-plans/plan-status';
import type { SignatureRequestOptions } from './signature-requests-api';

/** Un plan del selector de consentimientos (`…/signature-requests/options`, DX-421). */
export type SignaturePlanOption = SignatureRequestOptions['plans'][number];

/** Cómo pinta la pantalla una fecha y un importe: con el formato de la sede (nunca a mano). */
export interface PlanOptionPainters {
  date(iso: string): string;
  /** El importe con el formato de la sede y el código ISO de su moneda (`moneyWithCode`/`stamp.money`). */
  amount(amount: number, currency: string): string;
}

export const planOptionCopy = {
  noProcedures: 'Sin procedimientos',
  procedures: (n: number) => (n === 1 ? '1 procedimiento' : `${n} procedimientos`),
  more: (names: string, n: number) => `${names} y ${n} más`,
};

/**
 * DX-421: los procedimientos de un plan para su etiqueta: los primeros (hasta
 * 3, los que manda la API en su orden) y «y N más» con el resto
 * (`procedureCount − procedures.length`).
 */
export function planProceduresSummary(plan: Pick<SignaturePlanOption, 'procedures' | 'procedureCount'>): string {
  if (plan.procedureCount <= 0) return planOptionCopy.noProcedures;
  if (plan.procedures.length === 0) return planOptionCopy.procedures(plan.procedureCount);
  const names = plan.procedures.join(', ');
  const rest = plan.procedureCount - plan.procedures.length;
  return rest > 0 ? planOptionCopy.more(names, rest) : names;
}

/**
 * DX-421: la etiqueta de un plan en el selector de la firma en la clínica y de
 * la firma a distancia: [nombre de la opción] · estado · fecha de creación ·
 * procedimientos · total en la moneda del plan (la de su sede), p. ej.
 * «Aceptado · 31/08/2026 · Endodoncia, Corona, Implante dental y 2 más · USD 810,49».
 */
export function planOptionLabel(plan: SignaturePlanOption, paint: PlanOptionPainters): string {
  return [
    plan.optionLabel,
    PLAN_STATUS_LABELS[plan.status],
    paint.date(plan.createdAt),
    planProceduresSummary(plan),
    paint.amount(plan.total, plan.currency),
  ]
    .filter(Boolean)
    .join(' · ');
}
