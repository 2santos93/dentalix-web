'use client';
import Link from 'next/link';
import { ChevronLeft, Printer } from 'lucide-react';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { usePrintDocumentTitle } from '@/lib/print/use-print-document-title';
import { SectionError } from '@/components/errors/section-error';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { EmptyState } from '@/components/shared/empty-state';
import { Button, buttonVariants } from '@/components/ui/button';
import { useInventoryAbilities } from './inventory-hooks';
import { groupTotalText, supplierTitle, toOrderCopy, useToOrder } from './to-order-view';

export const toOrderPrintCopy = {
  toolbar: 'Acciones de la lista',
  print: 'Imprimir',
  back: 'Volver a «Por pedir»',
  loading: 'Preparando la lista…',
  documentTitle: 'Por pedir',
  heading: 'Lista de pedido',
  allLocations: 'Todas las sedes',
  date: (day: string) => `Fecha: ${day}`,
  rule: 'Cantidad sugerida: hasta el stock máximo o, sin máximo, hasta dos veces el mínimo.',
  colItem: 'Insumo',
  colSku: 'SKU',
  colLocation: 'Sede',
  colStock: 'Stock',
  colMin: 'Mín.',
  colMax: 'Máx.',
  colSuggested: 'Pedir',
  colCost: 'Coste est.',
  colReceived: 'Recibido',
};
const copy = toOrderPrintCopy;

/**
 * «Por pedir» en papel (DX-078, A4): sin el shell de la app, una tabla por
 * proveedor con la cantidad sugerida y una columna «Recibido» para marcar a
 * mano al llegar el pedido. El coste estimado, solo si quien imprime es ADMIN.
 */
export function ToOrderPrintView({ token }: { token: string }) {
  const { data, error, loading, reload, multiLocation } = useToOrder(token);
  const abilities = useInventoryAbilities(token);
  const groups = data?.groups ?? [];
  const stamp = useSedeStamp(
    token,
    groups.flatMap((g) => g.items.map((i) => i.locationId)),
  );
  const zone = useSedeTimeZone(token);
  const locations = useLocationsState(token);
  const active =
    locations.status === 'ready' && locations.activeLocationId
      ? (locations.locations.find((l) => l.id === locations.activeLocationId)?.name ?? null)
      : null;
  const today = zone.status === 'ready' ? sedeToday(zone.timeZone) : null;
  usePrintDocumentTitle(copy.documentTitle, today ? `${copy.documentTitle} · ${today}` : null);

  const ready = data !== null && stamp.ready;

  return (
    <div className="to-order-print-page flex min-h-full flex-1 flex-col bg-surface-sunken print:min-h-0 print:bg-white">
      <div
        role="toolbar"
        aria-label={copy.toolbar}
        className="sticky top-0 z-10 flex flex-col gap-2 border-b border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between print:hidden"
      >
        <Link href="/inventory/por-pedir" className={buttonVariants({ variant: 'ghost', className: 'justify-start' })}>
          <ChevronLeft aria-hidden />
          {copy.back}
        </Link>
        <Button type="button" onClick={() => window.print()} disabled={!ready || groups.length === 0}>
          <Printer aria-hidden />
          {copy.print}
        </Button>
      </div>

      <main className="flex-1 px-0 py-0 sm:px-4 sm:py-8 print:p-0">
        {error ? (
          <div className="mx-auto max-w-xl px-4 py-8">
            <SectionError description={error} onRetry={reload} />
          </div>
        ) : loading || !data ? (
          <p role="status" className="px-4 py-8 text-center text-sm text-muted">
            {copy.loading}
          </p>
        ) : groups.length === 0 ? (
          <div className="mx-auto max-w-xl px-4 py-8">
            <EmptyState role="status" title={toOrderCopy.emptyTitle} description={toOrderCopy.emptyDescription} />
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[190mm] flex-col gap-3 print:max-w-none">
            <SedeStampNote stamp={stamp} className="mx-4 sm:mx-0" />
            <article className="to-order-print-root flex flex-col gap-6 border-y border-border bg-surface px-4 py-6 text-ink sm:rounded-lg sm:border sm:px-8 print:border-0 print:p-0">
              <header className="flex flex-col gap-1">
                <h1 className="text-xl font-semibold">{copy.heading}</h1>
                <p className="text-sm text-muted">
                  {active ?? copy.allLocations}
                  {today ? ` · ${copy.date(stamp.civilDate(today))}` : ''}
                </p>
                <p className="text-xs text-muted">{copy.rule}</p>
              </header>
              {groups.map((group) => {
                const total = abilities.canSeeCost ? groupTotalText(group, stamp) : null;
                return (
                  <section key={group.supplierId ?? 'none'} className="to-order-print-group flex flex-col gap-2">
                    <div className="flex flex-col">
                      <h2 className="text-base font-semibold">{supplierTitle(group)}</h2>
                      {group.supplierContact ? <p className="text-sm text-muted">{group.supplierContact}</p> : null}
                    </div>
                    <div className="overflow-x-auto print:overflow-visible">
                      <table className="w-full table-fixed border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-border text-left text-xs text-muted">
                            <th scope="col" className="py-1.5 pr-2 font-medium">{copy.colItem}</th>
                            <th scope="col" className="w-[15%] py-1.5 pr-2 font-medium">{copy.colSku}</th>
                            {multiLocation ? <th scope="col" className="w-[14%] py-1.5 pr-2 font-medium">{copy.colLocation}</th> : null}
                            <th scope="col" className="w-[8%] py-1.5 pr-2 text-right font-medium">{copy.colStock}</th>
                            <th scope="col" className="w-[8%] py-1.5 pr-2 text-right font-medium">{copy.colMin}</th>
                            <th scope="col" className="w-[8%] py-1.5 pr-2 text-right font-medium">{copy.colMax}</th>
                            <th scope="col" className="w-[14%] py-1.5 pr-2 text-right font-medium">{copy.colSuggested}</th>
                            {abilities.canSeeCost ? (
                              <th scope="col" className="w-[13%] py-1.5 pr-2 text-right font-medium">{copy.colCost}</th>
                            ) : null}
                            <th scope="col" className="w-[10%] py-1.5 text-center font-medium">{copy.colReceived}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((l) => (
                            <tr key={l.itemId} className="border-b border-border-subtle align-top">
                              <td className="py-1.5 pr-2">{l.name}</td>
                              <td className="t-id py-1.5 pr-2 text-muted">{l.sku ?? ''}</td>
                              {multiLocation ? <td className="py-1.5 pr-2">{l.locationName}</td> : null}
                              <td className="py-1.5 pr-2 text-right tabular-nums">{l.stock}</td>
                              <td className="py-1.5 pr-2 text-right tabular-nums">{l.minStock}</td>
                              <td className="py-1.5 pr-2 text-right tabular-nums">{l.maxStock ?? '—'}</td>
                              <td className="py-1.5 pr-2 text-right font-semibold tabular-nums">
                                {l.suggestedQuantity} {l.unit}
                              </td>
                              {abilities.canSeeCost ? (
                                <td className="py-1.5 pr-2 text-right tabular-nums">
                                  {l.estimatedCost === null || l.estimatedCost === undefined || !l.currency
                                    ? toOrderCopy.noCost
                                    : stamp.money(l.estimatedCost, l.currency, l.locationId)}
                                </td>
                              ) : null}
                              <td className="py-1.5 text-center" aria-hidden>
                                ☐
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {total ? <p className="text-right text-sm font-medium">{total}</p> : null}
                  </section>
                );
              })}
            </article>
          </div>
        )}
      </main>
    </div>
  );
}
