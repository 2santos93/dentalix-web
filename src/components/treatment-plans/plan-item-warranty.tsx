'use client';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import {
  REDO_REASON_LABELS,
  type ItemRedo,
  type ItemWarranty,
  type PlanWarranties,
} from '@/lib/treatment-plans/plan-warranties-api';
import type { TreatmentPlanItem } from '@/lib/treatment-plans/treatment-plans-api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { itemRefText, type ItemRef } from './treatment-plans-tab-copy';

export const itemWarrantyCopy = {
  active: (date: string) => `En garantía hasta ${date}`,
  expired: 'Garantía vencida',
  conditions: (text: string) => `Condiciones: ${text}`,
  register: 'Registrar retratamiento',
  registerFor: (item: ItemRef) => `Registrar retratamiento del ${itemRefText(item)}`,
  redone: 'Ya tiene un retratamiento registrado.',
  redoneElsewhere: 'Ya tiene un retratamiento registrado, en otro plan.',
  viewPlan: 'Ver plan',
  viewPlanFor: (item: ItemRef) => `Ver plan del retratamiento del ${itemRefText(item)}`,
  redoOf: (procedure: string, detail: string) => `Retratamiento de: ${procedure}${detail ? ` (${detail})` : ''}`,
  reason: (label: string, note: string | null) => `Motivo: ${label}${note ? ` · ${note}` : ''}`,
  waived: (amount: string) => `Sin cobro · valor no cobrado: ${amount}`,
  waivedCourtesy: (amount: string) => `Sin cobro por cortesía · valor no cobrado: ${amount}`,
};

/** Lo que la tabla de ítems necesita para pintar garantías y retratamientos (DX-217). */
export interface ItemWarrantyContext {
  /** `null` mientras carga o si falló: solo se pinta lo que trae el propio ítem. */
  warranties: PlanWarranties | null;
  /** Sin ella (recepción) no se ofrece registrar. */
  onRegisterRedo?: (item: TreatmentPlanItem) => void;
  onViewPlan: (planId: string) => void;
}

function WarrantyOfDone({
  item,
  itemRef,
  warranty,
  context,
  stamp,
}: {
  item: TreatmentPlanItem;
  itemRef: ItemRef;
  warranty: ItemWarranty;
  context: ItemWarrantyContext;
  stamp: SedePainters;
}) {
  const { onRegisterRedo, onViewPlan } = context;
  const elsewhere = warranty.redoPlanId !== null && warranty.redoPlanId !== item.planId ? warranty.redoPlanId : null;
  const canRegister = onRegisterRedo && !warranty.redoItemId && !item.cancellationFeeAppointmentId && !item.membershipFee;
  return (
    <>
      {warranty.warrantyUntil ? (
        <Badge variant={warranty.warrantyActive ? 'success' : 'neutral'} dot>
          {warranty.warrantyActive
            ? itemWarrantyCopy.active(stamp.civilDate(warranty.warrantyUntil, item.performedLocationId))
            : itemWarrantyCopy.expired}
        </Badge>
      ) : null}
      {warranty.warrantyUntil && warranty.warrantyConditions ? (
        <span className="max-w-[40ch] whitespace-pre-line break-words">
          {itemWarrantyCopy.conditions(warranty.warrantyConditions)}
        </span>
      ) : null}
      {warranty.redoItemId ? (
        <span className="flex flex-wrap items-center gap-x-2">
          <span>{elsewhere ? itemWarrantyCopy.redoneElsewhere : itemWarrantyCopy.redone}</span>
          {elsewhere ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-2"
              aria-label={itemWarrantyCopy.viewPlanFor(itemRef)}
              onClick={() => onViewPlan(elsewhere)}
            >
              {itemWarrantyCopy.viewPlan}
            </Button>
          ) : null}
        </span>
      ) : null}
      {canRegister ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 px-2"
          aria-label={itemWarrantyCopy.registerFor(itemRef)}
          onClick={() => onRegisterRedo(item)}
        >
          {itemWarrantyCopy.register}
        </Button>
      ) : null}
    </>
  );
}

function RedoOf({ redo, stamp }: { redo: ItemRedo; stamp: SedePainters }) {
  const { original, reason, reasonNote } = redo;
  const detail = [original.completedOn ? stamp.civilDate(original.completedOn) : null, original.performedByName]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <span className="font-medium text-ink">{itemWarrantyCopy.redoOf(original.procedureName, detail)}</span>
      {/* El motivo es dato clínico: a recepción la API no se lo manda. */}
      {reason ? (
        <span className="max-w-[40ch] whitespace-pre-line break-words">
          {itemWarrantyCopy.reason(REDO_REASON_LABELS[reason], reasonNote)}
        </span>
      ) : null}
    </>
  );
}

/**
 * DX-217: bajo un ítem realizado, su garantía («En garantía hasta …») y
 * «Registrar retratamiento»; bajo un retratamiento, qué tratamiento repite, por
 * qué y cuánto no se cobró.
 */
export function ItemWarrantyLine({
  item,
  itemRef,
  context,
  money,
  stamp,
}: {
  item: TreatmentPlanItem;
  itemRef: ItemRef;
  context: ItemWarrantyContext;
  money: (amount: number) => string;
  stamp: SedePainters;
}) {
  const warranty = context.warranties?.items.find((w) => w.itemId === item.id);
  const redo = context.warranties?.redos.find((r) => r.itemId === item.id);
  const waived = item.redoWaivedAmount;
  const showWarranty = item.status === 'DONE' && warranty !== undefined;
  if (!showWarranty && !redo && waived == null) return null;
  return (
    <span className="flex flex-col items-start gap-1 t-caption text-muted">
      {redo ? <RedoOf redo={redo} stamp={stamp} /> : null}
      {waived != null ? (
        <span className="tabular-nums">
          {(redo?.courtesy ? itemWarrantyCopy.waivedCourtesy : itemWarrantyCopy.waived)(money(waived))}
        </span>
      ) : null}
      {showWarranty ? (
        <WarrantyOfDone item={item} itemRef={itemRef} warranty={warranty} context={context} stamp={stamp} />
      ) : null}
    </span>
  );
}
