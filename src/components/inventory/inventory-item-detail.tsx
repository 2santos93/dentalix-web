'use client';
import * as React from 'react';
import { useCatalogCurrency } from '@/lib/odontogram/use-catalog-currency';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  getInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  recordInventoryMovementDetailed,
  type InventoryItem as InventoryItemDetailData,
  type InventoryLot,
  type InventoryMovement,
} from '@/lib/inventory/inventory-api';
import {
  buildMovementInput,
  daysBetweenCivil,
  EMPTY_MOVEMENT_DRAFT,
  expiryWhen,
  inventoryErrorMessage,
  stockSemaphore,
  type MovementDraft,
} from '@/lib/inventory/inventory-rules';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/ui/status-badge';
import { Switch } from '@/components/ui/switch';
import { SectionHeader } from '@/components/ui/section-header';
import { DescriptionList, DescriptionItem } from '@/components/ui/description-list';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FormModal } from '@/components/shared/form-modal';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { PageHeader } from '@/components/shared/page-header';
import { SectionError } from '@/components/errors/section-error';
import { InlineError } from '@/components/errors/inline-error';
import { useSedeStamp, type SedePainters } from '@/lib/locations/sede-stamp';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { MOVEMENT_TYPE_VARIANT, MOVEMENT_TYPE_LABELS, signedQuantity } from '@/components/inventory/movement-format';
import {
  useInventoryAbilities,
  useInventoryCurrency,
  useItemLots,
  useLocationToday,
  useSuppliers,
} from '@/components/inventory/inventory-hooks';
import {
  buildUpdateItemPayload,
  itemDraftFrom,
  ItemFormFields,
  savedSalePrice,
  type ItemDraft,
} from '@/components/inventory/inventory-item-form';
import { ConsumedLots, MovementFields } from '@/components/inventory/inventory-movement-form';
import { expiryState } from '@/components/inventory/inventory-expiry';

// Copy as constants (i18n-ready) — es first, matches the rest of the copy
// until next-intl wiring lands.
const copy = {
  title: 'Detalle del insumo',
  back: 'Inventario',
  loading: 'Cargando insumo…',
  // Sin "Intenta de nuevo." — `SectionError` trae su propio botón.
  genericLoadError: 'No pudimos cargar el insumo.',
  forbidden: 'No tienes permiso para ver el inventario.',
  stockLabel: 'Stock actual',
  minStockLabel: 'Stock mínimo',
  maxStockLabel: 'Stock máximo',
  supplierLabel: 'Proveedor habitual',
  unitCostLabel: 'Coste de referencia',
  tracksLotsLabel: 'Lotes',
  salePriceLabel: 'Precio de venta',
  salePriceOffLabel: 'Precio de venta (ahora no se vende)',
  tracksLotsYes: 'Controla lotes y caducidad',
  tracksLotsNo: 'Sin control de lotes',
  skuLabel: 'SKU',
  notesLabel: 'Notas',
  readOnly: 'Solo lectura: tu rol consulta el inventario sin registrar movimientos.',
  tabsLabel: 'Secciones del insumo',
  lotsTab: 'Lotes',
  movementsTab: 'Movimientos',
  lotsHeading: 'Lotes',
  lotsNoTracking: 'Este insumo no controla lotes. Actívalo en «Editar» con el stock a 0 para registrar lote y caducidad.',
  lotsNoTrackingReadOnly: 'Este insumo no controla lotes.',
  lotsEmpty: 'Sin lotes con existencias.',
  lotsEmptyHint: 'Registra una entrada con su número de lote y caducidad.',
  lotsError: 'No pudimos cargar los lotes.',
  showEmptyLots: 'Mostrar lotes agotados',
  colLot: 'Lote',
  colExpiry: 'Caducidad',
  colLotQty: 'Existencias',
  colLotCost: 'Coste unitario',
  fefoNote:
    'Las salidas descuentan primero el lote vigente que caduca antes. Un lote caducado no se descuenta solo: se retira con una salida que lo elige.',
  colMovementLot: 'Lote',
  movementLot: (n: string) => `Lote ${n}`,
  fallback: '—',
  editCta: 'Editar',
  deleteCta: 'Eliminar',
  save: 'Guardar',
  nameLabel: 'Nombre',
  genericUpdateError: 'No pudimos actualizar el insumo. Intenta de nuevo.',
  editTitle: 'Editar insumo',
  deleteTitle: 'Eliminar insumo',
  deleteDescription: (name: string) =>
    `${name} dejará de aparecer en el inventario. Sus movimientos quedan registrados.`,
  deleteConfirmYes: 'Sí, eliminar',
  genericDeleteError: 'No pudimos eliminar el insumo. Intenta de nuevo.',
  // Movement form
  movementHeading: 'Registrar movimiento',
  record: 'Registrar',
  recording: 'Registrando…',
  genericMovementError: 'No pudimos registrar el movimiento. Intenta de nuevo.',
  // Ledger
  ledgerHeading: 'Movimientos',
  ledgerEmpty: 'Sin movimientos aún.',
  colDate: 'Fecha',
  colType: 'Tipo',
  colQuantity: 'Cantidad',
  colReason: 'Motivo',
};

function ledgerColumns(stamp: Pick<SedePainters, 'date'>): DataListColumn<InventoryMovement>[] {
  return [
    { id: 'date', header: copy.colDate, cellClassName: 'tabular-nums', cell: (m) => stamp.date(m.occurredAt) },
    {
      id: 'type',
      header: copy.colType,
      mobile: 'primary',
      cell: (m) => <Badge variant={MOVEMENT_TYPE_VARIANT[m.type]}>{MOVEMENT_TYPE_LABELS[m.type]}</Badge>,
    },
    { id: 'quantity', header: copy.colQuantity, numeric: true, mobile: 'trailing', cell: (m) => signedQuantity(m) },
    {
      id: 'lot',
      header: copy.colMovementLot,
      cell: (m) => (m.lotNumber ? <span className="t-id">{m.lotNumber}</span> : null),
      mobileCell: (m) => (m.lotNumber ? copy.movementLot(m.lotNumber) : null),
    },
    {
      id: 'reason',
      header: copy.colReason,
      cell: (m) => <span className="text-muted">{m.reason ?? copy.fallback}</span>,
      mobileCell: (m) => m.reason ?? null,
    },
  ];
}

interface InventoryItemDetailProps {
  token: string;
  id: string;
}

/**
 * Detalle de un insumo: cabecera (stock actual + stock bajo), edición/borrado
 * del item, formulario para registrar un movimiento (entrada/salida/ajuste con
 * validación de cantidad por tipo) y el ledger de movimientos. Mismo patrón que
 * `inventory-view.tsx`: estado propio (sin TanStack Query), errores inline
 * `role="alert"`, confirmación de borrado inline, y refresco en sitio tras
 * cada mutación.
 */
export function InventoryItem({ token, id }: InventoryItemDetailProps) {
  const router = useRouter();
  const [item, setItem] = useState<InventoryItemDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // DX-354b: el movimiento no trae sede: sus fechas salen con la sede de la pantalla.
  const stamp = useSedeStamp(token);

  const abilities = useInventoryAbilities(token);

  // Movement form
  const [mDraft, setMDraft] = useState<MovementDraft>(EMPTY_MOVEMENT_DRAFT);
  const [recording, setRecording] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  // DX-078: los lotes que tocó el último movimiento (una salida FEFO puede repartirse).
  const [lastMovements, setLastMovements] = useState<InventoryMovement[] | null>(null);
  const [lotsReloadKey, setLotsReloadKey] = useState(0);
  const [showEmptyLots, setShowEmptyLots] = useState(false);

  // Edit form
  const [showEdit, setShowEdit] = useState(false);
  // DX-579: la moneda del precio de venta, solo con el formulario abierto.
  const saleCurrency = useCatalogCurrency(token, showEdit && abilities.canSeeCost);
  const [eDraft, setEDraft] = useState<ItemDraft>(() => itemDraftFrom());
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const tracksLots = item?.tracksLots ?? false;
  const currency = useInventoryCurrency(token, item?.locationId);
  const today = useLocationToday(token, item?.locationId);
  const suppliers = useSuppliers(token, showEdit);
  // Selector de lote del formulario (salidas y ajustes): solo con existencias.
  const formLots = useItemLots(token, id, {
    enabled: tracksLots && abilities.canWrite && mDraft.type !== 'IN',
    reloadKey: lotsReloadKey,
  });
  // Pestaña «Lotes».
  const tabLots = useItemLots(token, id, { enabled: tracksLots, includeEmpty: showEmptyLots, reloadKey: lotsReloadKey });

  // Delete (ConfirmDialog)
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await getInventoryItem(token, id);
        if (cancelled) return;
        setItem(data);
        setLoadError(null);
        setForbidden(false);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 403) {
          setForbidden(true);
          setLoadError(null);
        } else {
          setLoadError(apiErrorMessage(err, copy.genericLoadError));
          setForbidden(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, id, reloadKey]);

  function refreshInPlace(): Promise<void> {
    return getInventoryItem(token, id)
      .then((data) => {
        setItem(data);
        setLoadError(null);
      })
      .catch((err) => {
        setLoadError(apiErrorMessage(err, copy.genericLoadError));
      });
  }

  function openEdit() {
    if (!item) return;
    setEDraft(itemDraftFrom(item));
    setEditError(null);
    setShowEdit(true);
  }

  async function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEditError(null);
    if (!item) return;
    const built = buildUpdateItemPayload(eDraft, item, {
      canSeeCost: abilities.canSeeCost,
      currency,
      saleCurrency: saleCurrency ?? null,
    });
    if (!built.ok) {
      setEditError(built.error);
      return;
    }
    setSaving(true);
    try {
      await updateInventoryItem(token, id, built.payload);
      setShowEdit(false);
      await refreshInPlace();
      setLotsReloadKey((k) => k + 1);
    } catch (err) {
      setEditError(inventoryErrorMessage(err, copy.genericUpdateError));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleteError(null);
    setDeleting(true);
    try {
      await deleteInventoryItem(token, id);
      router.push('/inventory');
    } catch (err) {
      setDeleteError(apiErrorMessage(err, copy.genericDeleteError));
      setDeleting(false);
    }
  }

  async function handleRecord(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMoveError(null);
    setLastMovements(null);
    const built = buildMovementInput(mDraft, {
      tracksLots,
      canSeeCost: abilities.canSeeCost,
      currency: currency ?? '',
    });
    if (!built.ok) {
      setMoveError(built.error);
      return;
    }
    setRecording(true);
    try {
      const recorded = await recordInventoryMovementDetailed(token, id, built.input);
      setMDraft({ ...EMPTY_MOVEMENT_DRAFT, type: mDraft.type });
      setLastMovements(recorded.movements);
      await refreshInPlace();
      setLotsReloadKey((k) => k + 1);
    } catch (err) {
      setMoveError(inventoryErrorMessage(err, copy.genericMovementError));
    } finally {
      setRecording(false);
    }
  }

  const back = { href: '/inventory', label: copy.back };

  if (loading) {
    return (
      <>
        <PageHeader title={copy.title} back={back} />
        <p role="status" className="text-sm text-muted">
          {copy.loading}
        </p>
      </>
    );
  }

  if (forbidden) {
    return (
      <>
        <PageHeader title={copy.title} back={back} />
        <p role="status" className="text-sm text-muted">
          {copy.forbidden}
        </p>
      </>
    );
  }

  if (loadError) {
    return (
      <>
        <PageHeader title={copy.title} back={back} />
        <SectionError description={loadError} onRetry={() => setReloadKey((k) => k + 1)} />
      </>
    );
  }

  if (!item) return null;

  // `movements` es opcional en el DTO (el listado devuelve el ítem pelado);
  // en el detalle siempre viene, pero el ledger vacío es un caso legítimo.
  const movements = [...(item.movements ?? [])].sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
  );

  const lotColumns: DataListColumn<InventoryLot>[] = [
    {
      id: 'lot',
      header: copy.colLot,
      mobile: 'primary',
      cell: (lot) => <span className="t-id">{lot.lotNumber}</span>,
    },
    {
      id: 'expiry',
      header: copy.colExpiry,
      cell: (lot) => {
        const days = today ? daysBetweenCivil(today, lot.expiresOn) : null;
        const state = days === null ? null : expiryState(days);
        return (
          <span className="inline-flex flex-wrap items-center gap-2">
            <time dateTime={lot.expiresOn} className="t-data">
              {stamp.civilDate(lot.expiresOn, item.locationId)}
            </time>
            {state ? <StatusBadge kind="inventoryLotExpiry" status={state} /> : null}
            {days !== null && state !== 'VALID' ? <span className="text-xs text-muted">{expiryWhen(days)}</span> : null}
          </span>
        );
      },
    },
    {
      id: 'quantity',
      header: copy.colLotQty,
      numeric: true,
      mobile: 'trailing',
      cell: (lot) => `${lot.quantity} ${item.unit}`,
    },
    ...(abilities.canSeeCost
      ? [
          {
            id: 'cost',
            header: copy.colLotCost,
            numeric: true,
            cell: (lot: InventoryLot) =>
              lot.unitCost === null || lot.unitCost === undefined || !currency
                ? copy.fallback
                : stamp.money(lot.unitCost, currency, item.locationId),
          } satisfies DataListColumn<InventoryLot>,
        ]
      : []),
  ];

  const semaphore = stockSemaphore(item);

  return (
    <>
      {/* La acción primaria de la ficha es «Registrar» (el gesto frecuente);
          editar y eliminar son secundarias de la cabecera. Recepción, solo lee. */}
      <PageHeader
        title={item.name}
        back={back}
        actions={
          abilities.canWrite ? (
            <>
              <Button type="button" variant="secondary" onClick={openEdit}>
                <Pencil /> {copy.editCta}
              </Button>
              <Button
                type="button"
                variant="destructive-ghost"
                onClick={() => {
                  setDeleteError(null);
                  setConfirmingDelete(true);
                }}
              >
                <Trash2 /> {copy.deleteCta}
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-8">
        <DescriptionList columns={3}>
          <DescriptionItem label={copy.stockLabel} numeric>
            <span className="inline-flex flex-wrap items-center gap-2">
              <span>
                {item.stock ?? copy.fallback} <span className="text-muted">{item.unit}</span>
              </span>
              <StatusBadge kind="inventoryStock" status={semaphore} />
            </span>
          </DescriptionItem>
          <DescriptionItem label={copy.minStockLabel} numeric>
            {item.minStock} <span className="text-muted">{item.unit}</span>
          </DescriptionItem>
          <DescriptionItem label={copy.maxStockLabel} numeric>
            {item.maxStock === null ? (
              copy.fallback
            ) : (
              <>
                {item.maxStock} <span className="text-muted">{item.unit}</span>
              </>
            )}
          </DescriptionItem>
          <DescriptionItem label={copy.supplierLabel}>{item.supplierName ?? copy.fallback}</DescriptionItem>
          <DescriptionItem label={copy.tracksLotsLabel}>{tracksLots ? copy.tracksLotsYes : copy.tracksLotsNo}</DescriptionItem>
          <DescriptionItem label={copy.skuLabel}>
            {item.sku ? <span className="t-id">{item.sku}</span> : copy.fallback}
          </DescriptionItem>
          {abilities.canSeeCost ? (
            <DescriptionItem label={copy.unitCostLabel} numeric>
              {item.unitCost === null || item.unitCost === undefined || !currency
                ? copy.fallback
                : stamp.money(item.unitCost, currency, item.locationId)}
            </DescriptionItem>
          ) : null}
          {item.salePrice !== null && item.salePriceCurrency ? (
            <DescriptionItem label={item.sellable ? copy.salePriceLabel : copy.salePriceOffLabel} numeric>
              {stamp.money(item.salePrice, item.salePriceCurrency, item.locationId)}
            </DescriptionItem>
          ) : null}
          {item.notes ? (
            <DescriptionItem label={copy.notesLabel} wide>
              {item.notes}
            </DescriptionItem>
          ) : null}
        </DescriptionList>

        {abilities.canWrite ? (
          <section className="flex max-w-3xl flex-col gap-3" aria-labelledby="inventory-movement-heading">
            <SectionHeader title={copy.movementHeading} titleId="inventory-movement-heading" />
            <Card className="p-4 sm:p-6">
              <form onSubmit={handleRecord} aria-label={copy.movementHeading} className="flex flex-col gap-4">
                <MovementFields
                  idPrefix="movement"
                  draft={mDraft}
                  onChange={setMDraft}
                  tracksLots={tracksLots}
                  canSeeCost={abilities.canSeeCost}
                  currency={currency}
                  unit={item.unit}
                  lots={formLots}
                  today={today}
                  civilDate={(day) => stamp.civilDate(day, item.locationId)}
                  money={stamp.money}
                  layout="row"
                />
                {moveError && <InlineError>{moveError}</InlineError>}
                <Button type="submit" disabled={recording} className="max-sm:w-full sm:self-start">
                  {recording ? copy.recording : copy.record}
                </Button>
              </form>
            </Card>
            {lastMovements ? <ConsumedLots movements={lastMovements} unit={item.unit} /> : null}
          </section>
        ) : (
          <p className="text-sm text-muted">{copy.readOnly}</p>
        )}

        <Tabs defaultValue={tracksLots ? 'lots' : 'movements'} className="flex flex-col gap-4">
          <TabsList aria-label={copy.tabsLabel}>
            <TabsTrigger value="lots">{copy.lotsTab}</TabsTrigger>
            <TabsTrigger value="movements">{copy.movementsTab}</TabsTrigger>
          </TabsList>
          <TabsContent value="lots" className="flex flex-col gap-3">
            {!tracksLots ? (
              <p role="status" className="text-sm text-muted">
                {abilities.canWrite ? copy.lotsNoTracking : copy.lotsNoTrackingReadOnly}
              </p>
            ) : (
              <>
                <p className="max-w-[68ch] text-sm text-muted">{copy.fefoNote}</p>
                <Switch
                  label={copy.showEmptyLots}
                  checked={showEmptyLots}
                  onChange={(e) => setShowEmptyLots(e.target.checked)}
                />
                <AsyncSection
                  loading={tabLots.status === 'loading' || tabLots.status === 'idle'}
                  error={tabLots.status === 'error' ? tabLots.message : null}
                  onRetry={tabLots.reload}
                  isEmpty={tabLots.status === 'ready' && tabLots.lots.length === 0}
                  emptyTitle={copy.lotsEmpty}
                  emptyDescription={abilities.canWrite ? copy.lotsEmptyHint : undefined}
                  skeleton={<TableSkeleton rows={3} />}
                >
                  <DataList
                    label={copy.lotsHeading}
                    rows={tabLots.status === 'ready' ? tabLots.lots : []}
                    columns={lotColumns}
                    getRowKey={(lot) => lot.id}
                  />
                </AsyncSection>
              </>
            )}
          </TabsContent>
          <TabsContent value="movements" className="flex flex-col gap-3">
            <SedeStampNote stamp={stamp} />
            {movements.length === 0 ? (
              <p role="status" className="text-sm text-muted">
                {copy.ledgerEmpty}
              </p>
            ) : (
              <DataList
                label={copy.ledgerHeading}
                rows={movements}
                columns={ledgerColumns(stamp)}
                getRowKey={(m) => m.id}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>

      <FormModal
        open={showEdit}
        onOpenChange={(next) => {
          if (!saving) setShowEdit(next);
        }}
        title={copy.editTitle}
        onSubmit={handleEditSubmit}
        submitLabel={copy.save}
        submitting={saving}
        error={editError}
        size="lg"
        touchTargets
      >
        <ItemFormFields
          idPrefix="edit"
          draft={eDraft}
          onChange={setEDraft}
          suppliers={suppliers}
          canSeeCost={abilities.canSeeCost}
          currency={currency}
          saleCurrency={saleCurrency}
          savedPrice={savedSalePrice(item)}
          money={stamp.money}
          currentStock={item.stock}
        />
      </FormModal>

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={(next) => {
          if (!next && !deleting) {
            setConfirmingDelete(false);
            setDeleteError(null);
          }
        }}
        title={copy.deleteTitle}
        description={copy.deleteDescription(item.name)}
        confirmLabel={copy.deleteConfirmYes}
        confirming={deleting}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </>
  );
}
