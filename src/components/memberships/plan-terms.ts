import type { MembershipInterval } from '@/lib/memberships/memberships-api';

type Money = (amount: number, currency: string) => string;

export const INTERVAL_LABELS: Record<MembershipInterval, string> = {
  MONTHLY: 'Mensual',
  YEARLY: 'Anual',
};

/** «USD 20,00 al mes». */
export function feeText(plan: { fee: number; currency: string; interval: MembershipInterval }, money: Money): string {
  return `${money(plan.fee, plan.currency)} ${plan.interval === 'MONTHLY' ? 'al mes' : 'al año'}`;
}

/** «2 × Limpieza dental, 1 × Radiografía»; null sin prestaciones. */
export function includedText(benefits: readonly { label: string; quantityPerYear: number }[]): string | null {
  return benefits.length > 0 ? benefits.map((b) => `${b.quantityPerYear} × ${b.label}`).join(', ') : null;
}

export function monthsText(months: number): string {
  return months === 1 ? '1 mes' : `${months} meses`;
}
