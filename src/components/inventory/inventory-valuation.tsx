'use client';
import { useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getStockValuation, type StockValuation } from '@/lib/inventory/inventory-api';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { SectionError } from '@/components/errors/section-error';
import { Skeleton } from '@/components/ui/skeleton';

export const valuationCopy = {
  heading: 'Stock valorado',
  description: 'Existencias × coste, por sede. Solo lo ve la administración.',
  loading: 'Cargando la valoración del stock…',
  error: 'No pudimos calcular el valor del stock.',
  noCurrency: 'Sede sin moneda',
  uncosted: (n: number) =>
    n === 1 ? '1 línea con existencias no tiene coste y no suma.' : `${n} líneas con existencias no tienen coste y no suman.`,
  empty: 'Todavía no hay stock que valorar.',
};
const copy = valuationCopy;

/**
 * Valoración del stock por sede (DX-078, solo ADMIN: quien la monta ya lo
 * comprobó). Una tarjeta por sede con su total en la moneda de la sede; nunca
 * suma sedes de monedas distintas. Carga, error y vacío propios: si falla, el
 * resto del inventario sigue.
 */
export function StockValuationSummary({ token, scopeKey }: { token: string; scopeKey: string }) {
  const [data, setData] = useState<StockValuation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const stamp = useSedeStamp(
    token,
    (data?.locations ?? []).map((l) => l.locationId),
  );

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setData(null);
      setError(null);
      try {
        const res = await getStockValuation(token);
        if (cancelled) return;
        setData(res);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, copy.error));
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [token, scopeKey, reloadKey]);

  return (
    <section aria-labelledby="inventory-valuation-title" className="flex flex-col gap-2" data-testid="inventory-valuation">
      <div className="flex flex-col gap-0.5">
        <h2 id="inventory-valuation-title" className="t-label text-ink">
          {copy.heading}
        </h2>
        <p className="text-sm text-muted">{copy.description}</p>
      </div>
      {error ? (
        <SectionError description={error} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : !data ? (
        <Skeleton role="status" aria-label={copy.loading} className="h-16 w-full rounded-xl sm:w-72" />
      ) : data.locations.length === 0 ? (
        <p className="text-sm text-muted">{copy.empty}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.locations.map((l) => (
            <li key={l.locationId} className="flex flex-col gap-1 rounded-xl border border-border bg-surface px-4 py-3">
              <span className="text-sm text-muted">{l.locationName}</span>
              <span className="t-data text-lg font-semibold text-ink">
                {l.currency ? stamp.money(l.total, l.currency, l.locationId) : copy.noCurrency}
              </span>
              {l.uncostedLines > 0 ? <span className="text-xs text-muted">{copy.uncosted(l.uncostedLines)}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
