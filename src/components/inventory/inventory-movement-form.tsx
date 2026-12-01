'use client';
import * as React from 'react';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { DateField } from '@/components/ui/date-field';
import { FormField } from '@/components/shared/form-field';
import { MoneyInput } from '@/components/shared/money-input';
import { InlineError } from '@/components/errors/inline-error';
import { Callout } from '@/components/ui/callout';
import type { InventoryMovement, InventoryMovementType } from '@/lib/inventory/inventory-api';
import { isExpired, type MovementDraft } from '@/lib/inventory/inventory-rules';
import { MOVEMENT_TYPE_LABELS } from './movement-format';
import type { LotsState } from './inventory-hooks';

export const movementFormCopy = {
  typeLabel: 'Tipo',
  quantityLabel: 'Cantidad',
  reasonLabel: 'Motivo (opcional)',
  lotNumberLabel: 'Número de lote',
  lotNumberPlaceholder: 'p. ej. LD-2411',
  expiresOnLabel: 'Caducidad',
  unitCostLabel: 'Coste unitario',
  unitCostHint: 'Opcional. Sin él, la entrada toma el coste de referencia del insumo.',
  lotLabel: 'Lote',
  lotFefo: 'Automático: primero el que caduca antes',
  lotChoose: 'Elige el lote',
  lotsLoading: 'Cargando lotes…',
  lotsEmpty: 'Este insumo no tiene lotes con existencias.',
  lotOption: (number: string, expiry: string, qty: string, expired: boolean) =>
    `${number} · caduca ${expiry} · quedan ${qty}${expired ? ' · caducado' : ''}`,
  fefoHint:
    'Se descuenta primero del lote vigente que caduca antes. Los lotes caducados nunca se descuentan solos: para retirar uno, elígelo aquí.',
  adjustmentHint: 'El ajuste corrige un lote concreto: elige cuál.',
  consumedTitle: 'Movimiento registrado',
  consumedLots: { IN: 'Entró en:', OUT: 'Se descontó de:', ADJUSTMENT: 'Se ajustó:' } as Record<InventoryMovementType, string>,
  consumedLot: (number: string, qty: string, unit: string) => `Lote ${number}: ${qty} ${unit}`,
};
const copy = movementFormCopy;

const TYPES: InventoryMovementType[] = ['IN', 'OUT', 'ADJUSTMENT'];

interface MovementFieldsProps {
  idPrefix: string;
  draft: MovementDraft;
  onChange: (next: MovementDraft) => void;
  tracksLots: boolean;
  canSeeCost: boolean;
  currency: string | null;
  unit: string;
  lots: LotsState;
  /** Hoy en la sede del insumo, para marcar los caducados (`null`: sin marca). */
  today: string | null;
  civilDate: (day: string) => string;
  money: (amount: number, currency: string) => string;
  /** En una fila (la ficha, ancha) o en columna (el modal). */
  layout?: 'row' | 'stack';
}

/**
 * Los campos de un movimiento de inventario (DX-078), en la lista y en la
 * ficha: tipo, cantidad y motivo; con lotes, el nº y la caducidad en las
 * entradas y el lote en las salidas (FEFO si no se elige) y los ajustes. El
 * coste unitario solo lo escribe la administración, y solo en entradas.
 */
export function MovementFields({
  idPrefix,
  draft,
  onChange,
  tracksLots,
  canSeeCost,
  currency,
  unit,
  lots,
  today,
  civilDate,
  money,
  layout = 'stack',
}: MovementFieldsProps) {
  const set = <K extends keyof MovementDraft>(key: K, value: MovementDraft[K]) => onChange({ ...draft, [key]: value });
  const id = (name: string) => `${idPrefix}-${name}`;
  const grid = layout === 'row' ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2';
  const costField =
    canSeeCost && draft.type === 'IN' && currency ? (
        <FormField htmlFor={id('unit-cost')} label={`${copy.unitCostLabel} (${currency})`} hint={copy.unitCostHint}>
          <MoneyInput
            id={id('unit-cost')}
            value={draft.unitCost}
            onValueChange={(text) => set('unitCost', text)}
            currency={currency}
            money={money}
          />
        </FormField>
      ) : null;

  return (
    <>
      <div className={grid}>
        <FormField htmlFor={id('type')} label={copy.typeLabel}>
          <NativeSelect
            id={id('type')}
            value={draft.type}
            onChange={(e) => set('type', e.target.value as InventoryMovementType)}
          >
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {MOVEMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={id('quantity')} label={copy.quantityLabel}>
          <Input
            id={id('quantity')}
            type="number"
            inputMode="decimal"
            step="0.001"
            min={draft.type === 'ADJUSTMENT' ? undefined : 0}
            value={draft.quantity}
            onChange={(e) => set('quantity', e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('reason')} label={copy.reasonLabel}>
          <Input id={id('reason')} type="text" value={draft.reason} onChange={(e) => set('reason', e.target.value)} />
        </FormField>
      </div>

      {tracksLots && draft.type === 'IN' ? (
        <div className={grid}>
          <FormField htmlFor={id('lot-number')} label={copy.lotNumberLabel}>
            <Input
              id={id('lot-number')}
              type="text"
              maxLength={60}
              // Sin `required` nativo: el aviso es el de la API, en español y junto al formulario.
              aria-required
              placeholder={copy.lotNumberPlaceholder}
              value={draft.lotNumber}
              onChange={(e) => set('lotNumber', e.target.value)}
            />
          </FormField>
          <FormField htmlFor={id('expires-on')} label={copy.expiresOnLabel}>
            <DateField
              id={id('expires-on')}
              value={draft.expiresOn || null}
              onChange={(value) => set('expiresOn', value ?? '')}
            />
          </FormField>
          {costField}
        </div>
      ) : (
        costField
      )}

      {tracksLots && draft.type !== 'IN' ? (
        <div className="flex flex-col gap-2">
          <FormField htmlFor={id('lot')} label={copy.lotLabel}>
            {lots.status === 'error' ? (
              <InlineError>{lots.message}</InlineError>
            ) : (
              <NativeSelect
                id={id('lot')}
                value={draft.lotId}
                disabled={lots.status !== 'ready'}
                onChange={(e) => set('lotId', e.target.value)}
              >
                <option value="">
                  {lots.status !== 'ready'
                    ? copy.lotsLoading
                    : draft.type === 'OUT'
                      ? copy.lotFefo
                      : copy.lotChoose}
                </option>
                {lots.status === 'ready'
                  ? lots.lots.map((lot) => (
                      <option key={lot.id} value={lot.id}>
                        {copy.lotOption(
                          lot.lotNumber,
                          civilDate(lot.expiresOn),
                          `${lot.quantity} ${unit}`,
                          today !== null && isExpired(lot.expiresOn, today),
                        )}
                      </option>
                    ))
                  : null}
              </NativeSelect>
            )}
          </FormField>
          {lots.status === 'ready' && lots.lots.length === 0 ? (
            <p className="text-sm text-muted">{copy.lotsEmpty}</p>
          ) : null}
          <p className="text-sm text-muted">{draft.type === 'OUT' ? copy.fefoHint : copy.adjustmentHint}</p>
        </div>
      ) : null}

    </>
  );
}

/** Los lotes que tocó un movimiento (una salida FEFO puede repartirse en varios). */
export function ConsumedLots({ movements, unit }: { movements: InventoryMovement[]; unit: string }) {
  const withLot = movements.filter((m) => m.lotNumber);
  if (withLot.length === 0) return null;
  return (
    <Callout tone="success" title={copy.consumedTitle} role="status">
      <p>{copy.consumedLots[withLot[0].type]}</p>
      <ul className="mt-1 list-disc pl-5">
        {withLot.map((m) => (
          <li key={m.id}>{copy.consumedLot(m.lotNumber ?? '', String(m.quantity), unit)}</li>
        ))}
      </ul>
    </Callout>
  );
}
