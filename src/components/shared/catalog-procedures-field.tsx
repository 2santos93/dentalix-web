'use client';
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { listCatalogItems, type DentalCatalogItem } from '@/lib/odontogram/catalog-api';
import { FieldError } from '@/components/errors/field-error';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

export const catalogProceduresCopy = {
  search: 'Buscar procedimiento',
  searchPlaceholder: 'Nombre o código',
  selected: (n: number) => (n === 0 ? 'Ninguno elegido' : n === 1 ? '1 elegido' : `${n} elegidos`),
  noMatches: 'Ningún procedimiento coincide con la búsqueda.',
  emptyCatalog: 'El catálogo no tiene procedimientos activos.',
  retired: 'Ya no está en el catálogo',
  loadError: 'No cargó el catálogo',
};
const copy = catalogProceduresCopy;

/** A partir de cuántos procedimientos sale el buscador. */
const SEARCH_FROM = 8;

/** Un procedimiento ya elegido, con su código y su nombre. */
export interface ChosenProcedure {
  catalogItemId: string;
  code: string;
  name: string;
}

interface ProcedureOption {
  id: string;
  code: string;
  name: string;
  /** Ya estaba elegido y salió del catálogo: la API lo deja conservar. */
  retired: boolean;
}

/** Primero los que ya estaban elegidos (se ve cuáles son en un catálogo largo) y después el resto. */
function procedureOptions(
  catalog: readonly DentalCatalogItem[],
  current: readonly ChosenProcedure[],
): ProcedureOption[] {
  const active = new Map(catalog.map((c) => [c.id, c]));
  const chosen = new Set(current.map((p) => p.catalogItemId));
  return [
    ...current.map((p) => ({ id: p.catalogItemId, code: p.code || (active.get(p.catalogItemId)?.code ?? ''), name: p.name, retired: !active.has(p.catalogItemId) })),
    ...catalog
      .filter((c) => !chosen.has(c.id))
      .map((c) => ({ id: c.id, code: c.code, name: c.labelEs, retired: false })),
  ];
}

function matches(option: ProcedureOption, query: string): boolean {
  const q = query.trim().toLocaleLowerCase('es');
  return q === '' || option.name.toLocaleLowerCase('es').includes(q) || option.code.toLocaleLowerCase('es').includes(q);
}

/**
 * Selector múltiple de procedimientos del catálogo de la clínica (los que
 * reinician un recall, DX-015-bis; los que espera un consentimiento,
 * DX-421-bis). Carga el catálogo completo de procedimientos activos
 * (`listCatalogItems`, como los selectores del plan); si falla, el campo se
 * sustituye por su error con reintento (escalón 2) y el resto del formulario
 * sigue funcionando.
 */
export function CatalogProceduresField({
  id,
  legend,
  hint,
  token,
  current,
  value,
  onChange,
}: {
  /** Prefijo de los ids del campo. */
  id: string;
  legend: string;
  hint: string;
  token: string;
  /** Los guardados hoy (con su código y nombre). */
  current: readonly ChosenProcedure[];
  value: readonly string[];
  /** Los elegidos y, para quien pinta algo más de cada uno, su nombre. */
  onChange: (ids: string[], names: Record<string, string>) => void;
}) {
  const [catalog, setCatalog] = useState<DentalCatalogItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    listCatalogItems(token, { kind: 'PROCEDURE', activeOnly: true })
      .then((items) => {
        if (cancelled) return;
        setCatalog(items);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  const options = useMemo(() => (catalog ? procedureOptions(catalog, current) : []), [catalog, current]);
  const visible = options.filter((o) => matches(o, query));
  const chosen = new Set(value);

  function toggle(id: string, checked: boolean) {
    const next = checked ? [...value, id] : value.filter((v) => v !== id);
    onChange(next, Object.fromEntries(options.filter((o) => next.includes(o.id)).map((o) => [o.id, o.name])));
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-hint`}>
      <legend className="mb-1.5 text-sm font-medium text-ink">{legend}</legend>
      <p id={`${id}-hint`} className="text-xs text-muted">
        {hint}
      </p>
      {failed ? (
        <FieldError
          label={copy.loadError}
          onRetry={() => {
            setFailed(false);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : catalog === null ? (
        <Skeleton className="h-40 w-full" />
      ) : options.length === 0 ? (
        <p className="text-sm text-muted">{copy.emptyCatalog}</p>
      ) : (
        <>
          {options.length > SEARCH_FROM ? (
            <Input
              type="search"
              aria-label={copy.search}
              placeholder={copy.searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          ) : null}
          <div className="max-h-60 overflow-y-auto rounded-lg border border-border px-3 py-1">
            {visible.length === 0 ? (
              <p className="py-2 text-sm text-muted">{copy.noMatches}</p>
            ) : (
              <ul className="flex flex-col">
                {visible.map((o) => (
                  <li key={o.id} className="py-1">
                    <Checkbox
                      label={o.name}
                      description={[o.code, o.retired ? copy.retired : ''].filter(Boolean).join(' · ')}
                      checked={chosen.has(o.id)}
                      onChange={(e) => toggle(o.id, e.target.checked)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="text-xs text-muted tabular-nums" aria-live="polite">
            {copy.selected(value.length)}
          </p>
        </>
      )}
    </fieldset>
  );
}
