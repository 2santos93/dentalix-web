'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Loader2, Plus, ScanBarcode } from 'lucide-react';
import { FieldError } from '@/components/errors/field-error';
import { InlineError } from '@/components/errors/inline-error';
import { fieldErrorId, fieldHintId } from '@/components/shared/form-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { listSellableProducts, type SellableProduct } from '@/lib/product-sales/product-sales-api';
import { scannedProduct } from '@/lib/product-sales/sale';

export const productPickerCopy = {
  label: 'Añadir producto',
  placeholder: 'Nombre o código',
  hint: 'Escribe el nombre o pasa el lector de códigos de barras.',
  results: 'Productos a la venta',
  add: 'Añadir',
  available: (n: number, unit: string) => (n > 0 ? `Quedan ${n} · ${unit}` : 'Sin existencias'),
  noMatch: 'Ningún producto a la venta coincide.',
  none: 'Esta sede no tiene productos a la venta. En Inventario, edita un artículo y activa «Se vende en el mostrador».',
  searchError: 'Productos no disponibles',
};
const copy = productPickerCopy;

const SEARCH_DEBOUNCE_MS = 250;

interface ProductPickerProps {
  id: string;
  token: string;
  /** Añade el producto; devuelve el motivo si no se puede. */
  onPick: (product: SellableProduct) => string | null;
  money: (amount: number, currency: string) => string;
  disabled?: boolean;
  /** Un error de la venta que se resuelve aquí (p. ej. no hay productos). */
  error?: string | null;
}

/**
 * Buscar y añadir productos (DX-579). Un lector de códigos de barras escribe
 * el código y pulsa Intro: el artículo con ese SKU se añade y el campo queda
 * vacío y con el foco, listo para el siguiente.
 */
export function ProductPicker({ id, token, onPick, money, disabled, error }: ProductPickerProps) {
  const [text, setText] = useState('');
  const query = useDebouncedValue(text.trim(), SEARCH_DEBOUNCE_MS);
  const [reloadKey, setReloadKey] = useState(0);
  const key = `${query}|${reloadKey}`;
  const [result, setResult] = useState<{ key: string; query: string; products: SellableProduct[] | null } | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listSellableProducts(token, query).then(
      (products) => {
        if (!cancelled) setResult({ key, query, products });
      },
      () => {
        if (!cancelled) setResult({ key, query, products: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, query, key]);

  const searching = result?.key !== key || scanning;
  const products = result?.products ?? [];

  function pick(product: SellableProduct) {
    const problem = onPick(product);
    setPickError(problem);
    if (problem === null) setText('');
  }

  // Intro nunca envía la venta: elige lo escrito. El lector es más rápido que
  // la espera de la búsqueda, así que se pregunta por el código exacto ya.
  async function handleEnter(code: string) {
    if (!code.trim() || scanning) return;
    setScanning(true);
    try {
      const product = scannedProduct(code, await listSellableProducts(token, code.trim()));
      if (product) pick(product);
    } catch {
      setResult({ key, query, products: null });
    } finally {
      setScanning(false);
    }
  }

  const shownError = pickError ?? error ?? null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{copy.label}</Label>
      <div className="relative">
        <ScanBarcode
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <Input
          id={id}
          type="search"
          autoComplete="off"
          placeholder={copy.placeholder}
          value={text}
          maxLength={100}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            setPickError(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            void handleEnter(e.currentTarget.value);
          }}
          aria-invalid={shownError ? true : undefined}
          aria-describedby={shownError ? fieldErrorId(id) : fieldHintId(id)}
          className="pl-9 max-sm:h-11"
        />
        {searching ? (
          <Loader2 aria-hidden className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted" />
        ) : null}
      </div>
      {shownError ? (
        <InlineError id={fieldErrorId(id)} className="text-xs">
          {shownError}
        </InlineError>
      ) : (
        <p id={fieldHintId(id)} className="t-caption text-muted">
          {copy.hint}
        </p>
      )}
      {result && result.products === null ? (
        <FieldError label={copy.searchError} onRetry={() => setReloadKey((k) => k + 1)} className="h-10 max-sm:h-11" />
      ) : products.length > 0 ? (
        <ul
          aria-label={copy.results}
          className="max-h-52 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border"
        >
          {products.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => pick(product)}
                className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-text disabled:opacity-60"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">
                    <span className="sr-only">{copy.add} </span>
                    {product.name}
                  </span>
                  <span className="t-caption block truncate text-muted">
                    {product.sku ? `${product.sku} · ` : ''}
                    {copy.available(product.available, product.unit)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 tabular-nums text-ink">
                  {money(product.salePrice, product.salePriceCurrency)}
                  <Plus aria-hidden className="size-4 text-primary-text" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : result && !searching ? (
        <p role="status" className="text-sm text-muted">
          {result.query ? copy.noMatch : copy.none}
        </p>
      ) : null}
    </div>
  );
}
