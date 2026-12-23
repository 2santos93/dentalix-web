'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { TreatmentPlan, TreatmentPlanItem, TreatmentPlanItemStatus } from '@/lib/treatment-plans/treatment-plans-api';
import type { DentalCatalogItem } from '@/lib/odontogram/catalog-api';
import type { DiscountRules } from '@/lib/discounts/discount-rules';
import type { PlanPrimaryAction } from '@/lib/treatment-plans/plan-primary-action';
import type { SedeStamp } from '@/lib/locations/sede-stamp';
import type { readyFormat } from '@/lib/locations/use-sede-format';
import type { ClinicRole } from '@/lib/me/me-api';
import { canWriteClinicalHistory } from '@/lib/clinical/clinical-roles';
import { getPlanWarranties, isWaivedRedo, type PlanWarranties } from '@/lib/treatment-plans/plan-warranties-api';
import { FieldError } from '@/components/errors/field-error';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/errors/section-error';
import { PlanVisitsBoard } from './plan-visits-board';
import { ItemsTable } from './plan-items-table';
import { copy, feeReferences, procedureName } from './treatment-plans-tab-copy';

// DX-217: «Registrar retratamiento» llega en su propio trozo (presupuesto de la ficha, DX-266).
const RegisterRedoModal = dynamic(() => import('./register-redo-modal').then((m) => m.RegisterRedoModal), {
  ssr: false,
  loading: () => null,
});

/*
 * DX-117 (FE-021): el bloque de ítems de la pestaña «Plan de tratamiento»: el
 * aviso del diente en foco, la selección para «Descuento %» y las visitas con
 * su tabla de ítems. Solo pinta: el estado y las acciones viven en
 * `TreatmentPlansTab`, salvo las garantías (DX-217), que solo se usan aquí.
 */

/**
 * DX-217: las garantías y retratamientos del plan. Se releen cada vez que
 * cambia el plan; sin nada realizado ni repetido no se piden.
 */
function usePlanWarranties(token: string, plan: TreatmentPlan) {
  const [loaded, setLoaded] = useState<PlanWarranties | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const needed = (plan.items ?? []).some((i) => i.status === 'DONE' || i.redoOfItemId != null);
  useEffect(() => {
    if (!needed) return;
    let cancelled = false;
    getPlanWarranties(token, plan.id)
      .then((next) => {
        if (cancelled) return;
        setLoaded(next);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, plan, needed, reloadKey]);
  return {
    // Las de otro plan (se acaba de cambiar) o de antes de un fallo no valen.
    warranties: needed && !failed && loaded?.planId === plan.id ? loaded : null,
    failed: needed && failed,
    retry: () => setReloadKey((k) => k + 1),
  };
}

type ItemsTableProps = React.ComponentProps<typeof ItemsTable>;

export function PlanItemsSection({
  token,
  role,
  planDetail,
  focusedToothOnPlan,
  headingRef,
  discountable,
  selectedItemIds,
  setSelectedItemIds,
  discountRules,
  onOpenBulkDiscount,
  signed,
  closed,
  bulkNotice,
  feeStale,
  feeReloadFailed,
  onRetryFeeReload,
  onPlanChanged,
  primary,
  onSchedulableChange,
  catalogById,
  updatingItemId,
  odontogramHref,
  implantHref,
  labOrderHref,
  onItemStatusChange,
  onRemoveItem,
  sessionUserId,
  onCorrectAttribution,
  onVoidFee,
  itemBalances,
  sedeFmt,
  stamp,
  onRedoSaved,
  onViewPlan,
}: {
  token: string;
  role: ClinicRole | null;
  planDetail: TreatmentPlan;
  focusedToothOnPlan: string | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  discountable: boolean;
  selectedItemIds: ReadonlySet<string>;
  setSelectedItemIds: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  discountRules: DiscountRules | null;
  onOpenBulkDiscount: () => void;
  signed: boolean;
  closed: boolean;
  bulkNotice: string | null;
  feeStale: boolean;
  feeReloadFailed: boolean;
  onRetryFeeReload: () => void;
  onPlanChanged: () => Promise<void>;
  primary: PlanPrimaryAction | null;
  onSchedulableChange: (schedulable: boolean) => void;
  catalogById: Map<string, DentalCatalogItem>;
  updatingItemId: string | null;
  odontogramHref?: (toothNumber: string) => string;
  implantHref?: (item: TreatmentPlanItem) => string;
  labOrderHref?: (item: TreatmentPlanItem) => string;
  onItemStatusChange: (itemId: string, status: TreatmentPlanItemStatus) => void;
  onRemoveItem: (itemId: string) => void;
  sessionUserId: string | null;
  onCorrectAttribution?: (itemId: string) => void;
  onVoidFee?: (item: TreatmentPlanItem) => void;
  itemBalances: ItemsTableProps['itemBalances'];
  sedeFmt: ReturnType<typeof readyFormat>;
  stamp: SedeStamp;
  /** DX-217: el retratamiento creado (puede estar en otro plan). */
  onRedoSaved: (saved: TreatmentPlanItem) => void;
  onViewPlan: (planId: string) => void;
}) {
  const { warranties, failed: warrantiesFailed, retry: retryWarranties } = usePlanWarranties(token, planDetail);
  const [redo, setRedo] = useState<{ item: TreatmentPlanItem; key: number; open: boolean } | null>(null);
  const redoWarranty = redo ? warranties?.items.find((w) => w.itemId === redo.item.id) : undefined;
  // Un cargo o un retratamiento sin cobro no admiten descuento: «Seleccionar todos» no los marca.
  const selectableItems = (planDetail.items ?? []).filter((i) => !i.cancellationFeeAppointmentId && !isWaivedRedo(i));
  const allSelected = selectedItemIds.size === selectableItems.length;
  return (
    <div className="flex flex-col gap-4 border-t border-border-subtle pt-6">
      {/* El diente que trajo al usuario desde el odontograma, dicho
          antes de la tabla para que se entienda por qué hay filas
          resaltadas. */}
      {focusedToothOnPlan && (
        <p role="status" className="text-sm font-medium text-ink">
          {copy.focusedToothNotice(focusedToothOnPlan)}
        </p>
      )}

      {/* DX-343: destino del foco cuando la fila del cargo desaparece. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 ref={headingRef} tabIndex={-1} className="t-title text-ink">
          {copy.itemsTableCaption}
        </h3>
        {discountable && selectableItems.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted tabular-nums">{copy.selectedCount(selectedItemIds.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setSelectedItemIds(allSelected ? new Set() : new Set(selectableItems.map((i) => i.id)))
                }
              >
                {allSelected ? copy.clearSelection : copy.selectAll}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={selectedItemIds.size === 0 || discountRules === null}
                onClick={onOpenBulkDiscount}
              >
                {copy.bulkDiscount}
              </Button>
          </div>
        ) : null}
      </div>
      {planDetail.status === 'ACCEPTED' && !signed ? (
        <p role="status" className="text-sm text-muted">
          {copy.acceptedDiscountNotice}
        </p>
      ) : null}
      <p role="status" className={bulkNotice ? 'text-sm text-success-text' : 'sr-only'}>
        {bulkNotice}
      </p>

      {warrantiesFailed ? (
        <FieldError
          label={copy.warrantiesLoadError}
          onRetry={retryWarranties}
          retryLabel={copy.warrantiesRetry}
          className="h-11 self-start md:h-10"
        />
      ) : null}

      {/* DX-343: tras un 409 la lista de ítems ya no es fiable. Si
          releerla falla, cede su sitio al error de sección (escalón
          1): no queda una tabla vieja con un aviso de «actualizando»
          que ya no es verdad. */}
      {feeStale && feeReloadFailed ? (
        <SectionError description={copy.genericPlanDetailRefreshError} onRetry={onRetryFeeReload} />
      ) : (
        <>
          {feeStale ? (
            <p role="status" className="text-sm text-muted">
              {copy.feeRefreshing}
            </p>
          ) : null}
          <PlanVisitsBoard
            key={planDetail.id}
            token={token}
            plan={planDetail}
            role={role}
            onChanged={onPlanChanged}
            primaryScheduling={primary === 'scheduleVisit'}
            onSchedulableChange={onSchedulableChange}
            procedureOf={(item) => procedureName(item, catalogById)}
            renderItems={(visitItems, { visit, ordered }) => (
              <ItemsTable
                items={visitItems}
                visit={visit}
                catalogById={catalogById}
                currency={planDetail.currency}
                feeStale={feeStale}
                feeRefs={feeReferences(ordered)}
                updatingItemId={updatingItemId}
                focusedTooth={focusedToothOnPlan}
                odontogramHref={odontogramHref}
                implantHref={implantHref}
                labOrderHref={labOrderHref}
                onStatusChange={onItemStatusChange}
                onRemove={onRemoveItem}
                canLeaveDone={(item) => role === 'ADMIN' || item.performedById === sessionUserId}
                onCorrectAttribution={onCorrectAttribution}
                onVoidFee={onVoidFee}
                itemBalances={itemBalances}
                fmt={sedeFmt}
                stamp={stamp}
                warranty={{
                  warranties,
                  onRegisterRedo: canWriteClinicalHistory(role)
                    ? (item) => setRedo((prev) => ({ item, key: (prev?.key ?? 0) + 1, open: true }))
                    : undefined,
                  onViewPlan,
                }}
                locked={signed}
                closed={closed}
                markDoneOnly={planDetail?.status === 'COMPLETED'}
                selection={
                  discountable
                    ? {
                        selectedIds: selectedItemIds,
                        onToggle: (itemId, checked) =>
                          setSelectedItemIds((prev) => {
                            const next = new Set(prev);
                            if (checked) next.add(itemId);
                            else next.delete(itemId);
                            return next;
                          }),
                      }
                    : undefined
                }
              />
            )}
          />
        </>
      )}

      {redo && redoWarranty ? (
        <RegisterRedoModal
          key={redo.key}
          open={redo.open}
          onOpenChange={(open) => setRedo((prev) => (prev ? { ...prev, open } : prev))}
          token={token}
          item={redo.item}
          warranty={redoWarranty}
          subject={
            redo.item.toothNumber
              ? copy.markDoneSubject(procedureName(redo.item, catalogById), redo.item.toothNumber)
              : procedureName(redo.item, catalogById)
          }
          role={role}
          stamp={stamp}
          onSaved={(saved) => {
            setRedo((prev) => (prev ? { ...prev, open: false } : prev));
            onRedoSaved(saved);
          }}
        />
      ) : null}
    </div>
  );
}
