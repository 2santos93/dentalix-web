'use client';
import { useEffect, useState } from 'react';
import { listCatalogDirectory } from './catalog-api';

/**
 * La moneda del catálogo de la clínica (la de los precios, DX-502-ter):
 * `undefined` mientras carga o si no se pudo leer, `null` si la clínica no
 * tiene una.
 */
export function useCatalogCurrency(token: string, enabled: boolean): string | null | undefined {
  const [currency, setCurrency] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    listCatalogDirectory(token, { pageSize: 1 }).then(
      (page) => {
        if (!cancelled) setCurrency(page.catalogCurrency ?? null);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [token, enabled]);
  return currency;
}
