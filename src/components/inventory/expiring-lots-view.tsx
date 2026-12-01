'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  EXPIRING_DEFAULT_DAYS,
  EXPIRING_MAX_DAYS,
  listExpiringLots,
  type ExpiringLotsResponse,
  type ExpiringLot,
} from '@/lib/inventory/inventory-api';
import { expiryWhen, inventoryErrorMessage } from '@/lib/inventory/inventory-rules';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { PageHeader } from '@/components/shared/page-header';
import { FormField } from '@/components/shared/form-field';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { InventoryScopeMarker } from './inventory-scope-marker';

export const expiringCopy = {
  title: 'Caducan pronto',
  description:
    'Lotes con existencias ya caducados o que caducan dentro del plazo, por la fecha de su sede. Los caducados no se descuentan solos: retíralos con una salida que elija el lote.',
  back: 'Inventario',
  daysLabel: 'Días hacia adelante',
  daysHint: `De 0 a ${EXPIRING_MAX_DAYS}. Siempre incluye los ya caducados.`,
  daysInteger: 'Los días deben ser un número entero.',
  daysMin: 'Los días deben ser 0 o más.',
  daysMax: `Los días no pueden pasar de ${EXPIRING_MAX_DAYS}.`,
  tableLabel: 'Lotes que caducan pronto',
  loadError: 'No pudimos cargar los lotes que caducan.',
  emptyTitle: (days: number) =>
    days === 0 ? 'Ningún lote caducado ni que caduque hoy.' : `Ningún lote caducado ni que caduque en ${days} días.`,
  emptyDescription: 'Solo aparecen los insumos que controlan lotes y tienen existencias.',
  summary: (expired: number, soon: number, days: number) =>
    `${expired === 1 ? '1 caducado' : `${expired} caducados`} · ${soon === 1 ? '1 caduca' : `${soon} caducan`} en ${days === 1 ? '1 día' : `${days} días`} o menos`,
  colItem: 'Insumo',
  colLot: 'Lote',
  colExpiry: 'Caducidad',
  colQuantity: 'Existencias',
  colLocation: 'Sede',
  lot: (n: string) => `Lote ${n}`,
};
const copy = expiringCopy;

/** Valida los días como la API: entero de 0 a 365 (`null` = válido). */
export function expiringDaysError(text: string): string | null {
  if (!/^\d+$/.test(text.trim())) return text.trim().startsWith('-') ? copy.daysMin : copy.daysInteger;
  const days = Number(text);
  if (days > EXPIRING_MAX_DAYS) return copy.daysMax;
  return null;
}

/**
 * «Caducan pronto» (DX-078): `GET /inventory/expiring?days=N` de la sede activa
 * (o de las permitidas en «Todas las sedes»). N configurable, 30 por defecto;
 * los caducados salen siempre, primero, con su aviso.
 */
export function ExpiringLotsView({ token }: { token: string }) {
  const [daysText, setDaysText] = useState(String(EXPIRING_DEFAULT_DAYS));
  const debouncedDays = useDebouncedValue(daysText, 400);
  const daysError = expiringDaysError(daysText);
  const debouncedError = expiringDaysError(debouncedDays);
  const days = debouncedError ? null : Number(debouncedDays);

  const [data, setData] = useState<ExpiringLotsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const locations = useLocationsState(token);
  const activeLocationId = locations.status === 'ready' ? locations.activeLocationId : null;
  const showLocation = activeLocationId === null && locations.status === 'ready' && locations.locations.length > 1;
  const stamp = useSedeStamp(
    token,
    (data?.items ?? []).map((l) => l.locationId),
  );

  // Se pide con las sedes ya leídas: así la sede activa no cambia a mitad y no hay dos lecturas.
  const scopeReady = locations.status !== 'loading';
  useEffect(() => {
    if (days === null || !scopeReady) return;
    const requested = days;
    let cancelled = false;
    async function run() {
      setLoading(true);
      try {
        const res = await listExpiringLots(token, requested);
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
  }, [token, days, scopeReady, activeLocationId, reloadKey]);

  const items = data?.items ?? [];
  const expired = items.filter((l) => l.expired).length;

  const columns: DataListColumn<ExpiringLot>[] = [
    { id: 'item', header: copy.colItem, mobile: 'primary', cell: (l) => l.itemName },
    {
      id: 'lot',
      header: copy.colLot,
      cell: (l) => <span className="t-id">{l.lotNumber}</span>,
      mobileCell: (l) => copy.lot(l.lotNumber),
    },
    {
      id: 'expiry',
      header: copy.colExpiry,
      cell: (l) => (
        <span className="inline-flex flex-col items-start gap-1">
          <span className="inline-flex flex-wrap items-center gap-2">
            <time dateTime={l.expiresOn} className="t-data">
              {stamp.civilDate(l.expiresOn, l.locationId)}
            </time>
            <StatusBadge kind="inventoryLotExpiry" status={l.expired ? 'EXPIRED' : 'SOON'} />
          </span>
          <span className="text-xs text-muted">{expiryWhen(l.daysToExpiry)}</span>
        </span>
      ),
      mobileCell: (l) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <StatusBadge kind="inventoryLotExpiry" status={l.expired ? 'EXPIRED' : 'SOON'} />
          <span>{expiryWhen(l.daysToExpiry)}</span>
        </span>
      ),
    },
    {
      id: 'quantity',
      header: copy.colQuantity,
      numeric: true,
      mobile: 'trailing',
      cell: (l) => `${l.quantity} ${l.unit}`,
    },
    ...(showLocation
      ? [{ id: 'location', header: copy.colLocation, cell: (l: ExpiringLot) => l.locationName } satisfies DataListColumn<ExpiringLot>]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        back={{ href: '/inventory', label: copy.back }}
        meta={<InventoryScopeMarker token={token} />}
      />
      <div className="flex flex-col gap-4">
        <FormField htmlFor="expiring-days" label={copy.daysLabel} hint={copy.daysHint} error={daysError} className="max-w-xs">
          <Input
            id="expiring-days"
            type="number"
            inputMode="numeric"
            min={0}
            max={EXPIRING_MAX_DAYS}
            step={1}
            value={daysText}
            aria-invalid={daysError ? true : undefined}
            onChange={(e) => setDaysText(e.target.value)}
          />
        </FormField>

        {data && !loading && !error && items.length > 0 ? (
          <p className="text-sm text-muted" data-testid="expiring-summary">
            {copy.summary(expired, items.length - expired, data.days)}
          </p>
        ) : null}

        <SedeStampNote stamp={stamp} />

        <AsyncSection
          loading={loading}
          error={error}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={items.length === 0}
          emptyTitle={copy.emptyTitle(data?.days ?? days ?? EXPIRING_DEFAULT_DAYS)}
          emptyDescription={copy.emptyDescription}
          emptyIcon={<CheckCircle2 aria-hidden />}
          skeleton={<TableSkeleton rows={4} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={items}
            columns={columns}
            getRowKey={(l) => l.lotId}
            getRowHref={(l) => `/inventory/${l.itemId}`}
            getRowLabel={(l) => `${l.itemName}, ${copy.lot(l.lotNumber)}`}
          />
        </AsyncSection>
      </div>
    </>
  );
}
