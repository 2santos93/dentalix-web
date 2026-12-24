import type { PlanBalance } from '@/lib/payments/payments-api';

/**
 * Campos de opción, presentación y rechazo (DX-040) de un plan suelto, para los
 * planes de ejemplo de los tests.
 */
export const PLAN_WITHOUT_OPTIONS = {
  optionGroupId: null,
  optionLabel: null,
  presentedAt: null,
  presentedLocationId: null,
  rejectedAt: null,
  rejectionReason: null,
  rejectionNote: null,
  // DX-379: sin validez guardada (plan anterior o sin presentar ni imprimir).
  quoteIssuedOn: null,
  quoteValidUntil: null,
  quoteExpired: false,
  // DX-417: no es el pendiente de una aceptación parcial.
  splitFromPlanId: null,
} as const;

/**
 * Campos de descuento (DX-204) de un ítem sin descuento, para los tests. Sin
 * precio de catálogo (SEC-041): un ítem libre, su precio no es una rebaja.
 */
export const ITEM_WITHOUT_DISCOUNT = {
  catalogPrice: null,
  discountReason: null,
  discountReasonNote: null,
  discountById: null,
  discountAt: null,
  discountLocationId: null,
  // DX-105: sin convenio ni lista, el ítem no lleva foto de origen del precio.
  basePrice: null,
  // DX-502: sin precio de catálogo, sin su moneda.
  catalogCurrency: null,
  priceSource: null,
  // DX-513-bis: sin foto de la referencia (como un ítem libre).
  referenceCurrency: null,
  referencePriceInPlan: null,
  basePriceInPlan: null,
  referenceRate: null,
  baseRate: null,
  agreementId: null,
  agreementName: null,
  pricingLocationId: null,
  // DX-050: sin realizar (o realizado antes de DX-050): sin atribución.
  performedById: null,
  performedByName: null,
  performedLocationId: null,
  performedLocationName: null,
  completedAt: null,
  // SEC-050: no es el ítem de un cargo por inasistencia.
  cancellationFeeAppointmentId: null,
  // DX-217: no repite otro tratamiento.
  redoOfItemId: null,
  redoWaivedAmount: null,
  // DX-206: sin plan de socio, ni es una de sus cuotas.
  membershipId: null,
  membershipName: null,
  membershipFee: false,
} as const;

/**
 * DX-375: la tasa de un abono en la moneda de su plan (no necesita tasa), para
 * los abonos de ejemplo de los tests.
 */
export const PAYMENT_IN_PLAN_CURRENCY = {
  exchangeRateCurrency: null,
  frozenRate: null,
  // DX-586: sin conversión no hay tasa usada.
  rateUsed: null,
  exchangeRateStatus: 'NOT_NEEDED',
} as const;

/**
 * Campos de la imputación (DX-051) de un saldo sin abonos imputados ni ítems,
 * para los saldos de ejemplo de los tests.
 */
export const BALANCE_WITHOUT_ALLOCATIONS: Pick<
  PlanBalance,
  | 'allocated'
  | 'unallocated'
  | 'unconvertedPaymentsCount'
  | 'manualPaymentIds'
  | 'items'
  | 'paymentsWithoutRate'
  | 'rateProviderTimedOut'
> = {
  // DX-375: ningún abono «sin tasa».
  paymentsWithoutRate: [],
  allocated: 0,
  unallocated: 0,
  unconvertedPaymentsCount: 0,
  manualPaymentIds: [],
  items: [],
  // DX-054: el proveedor de tasas respondió a tiempo.
  rateProviderTimedOut: false,
};
