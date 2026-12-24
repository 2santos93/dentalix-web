import { amountCents, centsToAmount } from '@/lib/money/round';
import { floorToDigits, type RoundingDigits } from '@/lib/money/line-rounding';
import { convertWithRate, type RateQuote } from '@/lib/payments/payment-rate';
import type { SellableProduct } from './product-sales-api';

/** Un producto en la venta: la cantidad es el texto del campo. */
export interface CartLine {
  product: SellableProduct;
  quantity: string;
}

export const SALE_MAX_QUANTITY = 9999;

/** La cantidad escrita, si es un entero de 1 a 9999. */
export function cartQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const quantity = Number(trimmed);
  return quantity >= 1 && quantity <= SALE_MAX_QUANTITY ? quantity : null;
}

/** El total, en céntimos enteros como la API; las cantidades no válidas no suman. */
export function cartTotal(lines: readonly CartLine[]): number {
  return centsToAmount(
    lines.reduce((sum, line) => sum + amountCents(line.product.salePrice) * (cartQuantity(line.quantity) ?? 0), 0),
  );
}

/**
 * Añadir un producto (elegido o leído con el lector): si ya está, una unidad
 * más. `null` si su precio va en otra moneda que los demás: una venta, una
 * moneda.
 */
export function addToCart(lines: readonly CartLine[], product: SellableProduct): CartLine[] | null {
  if (lines.some((line) => line.product.salePriceCurrency !== product.salePriceCurrency)) return null;
  if (lines.some((line) => line.product.id === product.id)) {
    return lines.map((line) =>
      line.product.id === product.id
        ? { product, quantity: String(Math.min((cartQuantity(line.quantity) ?? 0) + 1, SALE_MAX_QUANTITY)) }
        : line,
    );
  }
  return [...lines, { product, quantity: '1' }];
}

/**
 * Lo que un texto del buscador elige al pulsar Intro (lo que hace un lector de
 * códigos de barras): el artículo con ese código exacto o el único que casa.
 */
export function scannedProduct(text: string, found: readonly SellableProduct[]): SellableProduct | null {
  const code = text.trim().toLowerCase();
  if (!code) return null;
  const exact = found.filter((product) => product.sku?.trim().toLowerCase() === code);
  if (exact.length === 1) return exact[0];
  return exact.length === 0 && found.length === 1 ? found[0] : null;
}

/**
 * Cuánto cobrar en otra moneda para cubrir `rest` (en la de la venta): con la
 * tasa del día y los decimales de esa moneda, hacia arriba si no es exacto
 * (nunca se cobra de menos). `quote`: de la moneda de la venta a la del cobro.
 */
export function amountToCollect(rest: number, quote: RateQuote, digits: RoundingDigits): number {
  const exact = convertWithRate(rest, quote);
  const floor = floorToDigits(exact, digits);
  const unit = 10 ** -digits;
  return amountCents(floor) >= amountCents(exact) ? floor : centsToAmount(amountCents(floor) + amountCents(unit));
}
