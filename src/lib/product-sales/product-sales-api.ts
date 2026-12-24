import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

export type SellableProduct = components['schemas']['SellableProductDto'];
export type RecordProductSaleInput = components['schemas']['RecordProductSaleDto'];
export type ProductSale = components['schemas']['ProductSaleDto'];

/** Códigos de los 409 que la pantalla resuelve junto a su campo. */
export const SALE_STOCK_INSUFFICIENT = 'PRODUCT_SALE_STOCK_INSUFFICIENT';
export const SALE_PRODUCT_CHANGED = 'PRODUCT_SALE_PRODUCT_CHANGED';

/**
 * `GET /product-sales/products` — lo que se vende en la sede activa, por
 * nombre o código; el artículo con ese código exacto sale el primero (DX-579).
 */
export function listSellableProducts(token: string, query: string): Promise<SellableProduct[]> {
  const qs = query ? `?${new URLSearchParams({ query })}` : '';
  return apiFetch<SellableProduct[]>(`/product-sales/products${qs}`, { token });
}

/**
 * `POST /product-sales` — cobra y saca las existencias en un solo paso. La
 * misma `idempotencyKey` con la misma venta devuelve la original.
 */
export function recordProductSale(
  token: string,
  input: RecordProductSaleInput,
  idempotencyKey: string,
): Promise<ProductSale> {
  return apiFetch<ProductSale>('/product-sales', {
    method: 'POST',
    body: input,
    token,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}
