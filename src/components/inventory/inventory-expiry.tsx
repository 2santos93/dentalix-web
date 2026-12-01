'use client';
import { StatusBadge } from '@/components/ui/status-badge';
import type { NextExpiry } from '@/lib/inventory/inventory-api';
import { daysBetweenCivil, expiryWhen } from '@/lib/inventory/inventory-rules';

/** Un lote que caduca dentro de este plazo se marca «Caduca pronto». */
export const EXPIRY_SOON_DAYS = 30;

export const expiryCellCopy = {
  lot: (n: string) => `Lote ${n}`,
};

export type ExpiryState = 'EXPIRED' | 'SOON' | 'VALID';

export function expiryState(daysToExpiry: number): ExpiryState {
  if (daysToExpiry < 0) return 'EXPIRED';
  if (daysToExpiry <= EXPIRY_SOON_DAYS) return 'SOON';
  return 'VALID';
}

/**
 * Columna «Caduca» (DX-078): el lote con existencias que caduca antes —
 * caducados incluidos— con su fecha (formato de la sede del insumo) y, si está
 * caducado o caduca en ≤ 30 días, el aviso. Sin lotes, nada (la celda vacía).
 */
export function NextExpiryCell({
  nextExpiry,
  today,
  civilDate,
  compact = false,
}: {
  nextExpiry: NextExpiry | null | undefined;
  today: string | null;
  civilDate: (day: string) => string;
  compact?: boolean;
}) {
  if (!nextExpiry) return null;
  const days = today ? daysBetweenCivil(today, nextExpiry.expiresOn) : null;
  const state = days === null ? null : expiryState(days);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span className="inline-flex flex-wrap items-center gap-2">
        <time dateTime={nextExpiry.expiresOn} className="t-data">
          {civilDate(nextExpiry.expiresOn)}
        </time>
        {state === 'EXPIRED' || state === 'SOON' ? <StatusBadge kind="inventoryLotExpiry" status={state} /> : null}
      </span>
      {compact ? null : (
        <span className="text-xs text-muted">
          {expiryCellCopy.lot(nextExpiry.lotNumber)}
          {days !== null && state !== 'VALID' ? ` · ${expiryWhen(days)}` : ''}
        </span>
      )}
    </span>
  );
}
