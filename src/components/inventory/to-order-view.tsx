'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Printer } from 'lucide-react';
import { getToOrder, type ToOrderGroup, type ToOrderLine, type ToOrderResponse } from '@/lib/inventory/inventory-api';
import { inventoryErrorMessage } from '@/lib/inventory/inventory-rules';
import { useSedeStamp, type SedePainters } from '@/lib/locations/sede-stamp';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { PageHeader } from '@/components/shared/page-header';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { SectionHeader } from '@/components/ui/section-header';
import { buttonVariants } from '@/components/ui/button';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { InventoryScopeMarker } from './inventory-scope-marker';
import { useInventoryAbilities } from './inventory-hooks';

export const TO_ORDER_PRINT_HREF = '/print/inventory/por-pedir';

export const toOrderCopy = {
  title: 'Por pedir',
  description:
    'Insumos en su mínimo o por debajo, agrupados por proveedor habitual. La cantidad sugerida completa hasta el stock máximo o, si no hay máximo, hasta dos veces el mínimo.',
  back: 'Inventario',
  print: 'Imprimir',
  loadError: 'No pudimos cargar la lista de lo que hay que pedir.',
  emptyTitle: 'Nada por pedir',
  emptyDescription: 'Ningún insumo está en su mínimo o por debajo.',
  noSupplier: 'Sin proveedor habitual',
  noSupplierHint: 'Asígnales un proveedor en la edición del insumo.',
  count: (n: number) => (n === 1 ? '1 insumo' : `${n} insumos`),
  colItem: 'Insumo',
  colLocation: 'Sede',
  colStock: 'Stock / mínimo',
  colMax: 'Máximo',
  colSuggested: 'Pedir',
  colCost: 'Coste estimado',
  estimated: 'Estimado',
  noCost: 'Sin coste',
  groupLabel: (supplier: string) => `Por pedir a ${supplier}`,
};
const copy = toOrderCopy;

export function supplierTitle(group: ToOrderGroup): string {
  return group.supplierName ?? copy.noSupplier;
}

/** Las columnas de una línea; el coste, solo con `showCost` (ADMIN: los demás no lo reciben). */
export function toOrderColumns(
  stamp: Pick<SedePainters, 'money'>,
  options: { showCost: boolean; showLocation: boolean },
): DataListColumn<ToOrderLine>[] {
  return [
    {
      id: 'item',
      header: copy.colItem,
      mobile: 'primary',
      cell: (l) => (
        <span className="inline-flex flex-col">
          <span>{l.name}</span>
          {l.sku ? <span className="t-id text-xs text-muted">{l.sku}</span> : null}
        </span>
      ),
      mobileCell: (l) => l.name,
    },
    ...(options.showLocation
      ? [{ id: 'location', header: copy.colLocation, cell: (l: ToOrderLine) => l.locationName } satisfies DataListColumn<ToOrderLine>]
      : []),
    {
      id: 'stock',
      header: copy.colStock,
      numeric: true,
      cell: (l) => `${l.stock} / ${l.minStock}`,
      mobileCell: (l) => `${copy.colStock}: ${l.stock} / ${l.minStock}`,
    },
    {
      id: 'max',
      header: copy.colMax,
      numeric: true,
      cell: (l) => (l.maxStock === null ? '—' : String(l.maxStock)),
      mobileCell: () => null,
    },
    {
      id: 'suggested',
      header: copy.colSuggested,
      numeric: true,
      mobile: 'trailing',
      cell: (l) => (
        <span className="font-medium text-ink">
          {l.suggestedQuantity} {l.unit}
        </span>
      ),
    },
    ...(options.showCost
      ? [
          {
            id: 'cost',
            header: copy.colCost,
            numeric: true,
            cell: (l: ToOrderLine) =>
              l.estimatedCost === null || l.estimatedCost === undefined || !l.currency
                ? copy.noCost
                : stamp.money(l.estimatedCost, l.currency, l.locationId),
          } satisfies DataListColumn<ToOrderLine>,
        ]
      : []),
  ];
}

/** «Estimado: 306,90 US$ · …» de un grupo (una vista multisede puede tener varias monedas). */
export function groupTotalText(group: ToOrderGroup, stamp: Pick<SedePainters, 'money'>): string | null {
  const totals = group.estimatedTotals ?? [];
  if (totals.length === 0) return null;
  return `${copy.estimated}: ${totals.map((t) => stamp.money(t.amount, t.currency)).join(' · ')}`;
}

/** La lectura de «Por pedir» con su ciclo (lista e impresión). */
export function useToOrder(token: string) {
  const [data, setData] = useState<ToOrderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const locations = useLocationsState(token);
  const activeLocationId = locations.status === 'ready' ? locations.activeLocationId : null;
  const multiLocation = locations.status === 'ready' && activeLocationId === null && locations.locations.length > 1;

  // Se pide con las sedes ya leídas: así la sede activa no cambia a mitad y no hay dos lecturas.
  const scopeReady = locations.status !== 'loading';
  useEffect(() => {
    if (!scopeReady) return;
    let cancelled = false;
    async function run() {
      setLoading(true);
      try {
        const res = await getToOrder(token);
        if (cancelled) return;
        setData(res);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(inventoryErrorMessage(err, copy.loadError));
      }
      finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [token, scopeReady, activeLocationId, reloadKey]);

  return { data, error, loading, reload: () => setReloadKey((k) => k + 1), multiLocation };
}

/**
 * «Por pedir» (DX-078): `GET /inventory/to-order` de la sede activa, un bloque
 * por proveedor (los sin proveedor al final) con la cantidad sugerida. El coste
 * estimado solo para ADMIN. «Imprimir» abre la versión en A4.
 */
export function ToOrderView({ token }: { token: string }) {
  const { data, error, loading, reload, multiLocation } = useToOrder(token);
  const abilities = useInventoryAbilities(token);
  const groups = data?.groups ?? [];
  const stamp = useSedeStamp(
    token,
    groups.flatMap((g) => g.items.map((i) => i.locationId)),
  );
  const columns = toOrderColumns(stamp, { showCost: abilities.canSeeCost, showLocation: multiLocation });

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        back={{ href: '/inventory', label: copy.back }}
        meta={<InventoryScopeMarker token={token} />}
        actions={
          groups.length > 0 ? (
            <Link href={TO_ORDER_PRINT_HREF} className={buttonVariants({ variant: 'secondary' })}>
              <Printer aria-hidden /> {copy.print}
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-8">
        {abilities.canSeeCost ? <SedeStampNote stamp={stamp} /> : null}
        <AsyncSection
          loading={loading}
          error={error}
          onRetry={reload}
          isEmpty={groups.length === 0}
          emptyTitle={copy.emptyTitle}
          emptyDescription={copy.emptyDescription}
          emptyIcon={<CheckCircle2 aria-hidden />}
          skeleton={<TableSkeleton rows={4} />}
        >
          <div className="flex flex-col gap-8">
            {groups.map((group, index) => {
              const titleId = `to-order-group-${index}`;
              const total = abilities.canSeeCost ? groupTotalText(group, stamp) : null;
              return (
                <section key={group.supplierId ?? 'none'} aria-labelledby={titleId} className="flex flex-col gap-3" data-testid="to-order-group">
                  <SectionHeader
                    titleId={titleId}
                    title={supplierTitle(group)}
                    description={[
                      copy.count(group.items.length),
                      group.supplierId ? group.supplierContact : copy.noSupplierHint,
                      total,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                  <DataList
                    label={copy.groupLabel(supplierTitle(group))}
                    rows={group.items}
                    columns={columns}
                    getRowKey={(l) => l.itemId}
                    getRowHref={(l) => `/inventory/${l.itemId}`}
                    getRowLabel={(l) => l.name}
                  />
                </section>
              );
            })}
          </div>
        </AsyncSection>
      </div>
    </>
  );
}
