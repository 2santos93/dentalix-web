import type { SellableProduct } from './product-sales-api';
import { addToCart, amountToCollect, cartQuantity, cartTotal, scannedProduct } from './sale';

const product = (over: Partial<SellableProduct> = {}): SellableProduct => ({
  id: 'a',
  name: 'Cepillo',
  sku: '7590',
  unit: 'unidad',
  salePrice: 3,
  salePriceCurrency: 'USD',
  available: 10,
  tracksLots: false,
  ...over,
});

describe('venta de productos (DX-579)', () => {
  it('la cantidad es un entero de 1 a 9999', () => {
    expect(['1', ' 12 ', '9999'].map(cartQuantity)).toEqual([1, 12, 9999]);
    expect(['', '0', '1,5', '-1', '10000', 'x'].map(cartQuantity)).toEqual(Array(6).fill(null));
  });

  it('suma en céntimos: 3 × 0,10 y 1 × 0,20 son 0,50', () => {
    expect(
      cartTotal([
        { product: product({ salePrice: 0.1 }), quantity: '3' },
        { product: product({ id: 'b', salePrice: 0.2 }), quantity: '1' },
        { product: product({ id: 'c', salePrice: 99 }), quantity: '' },
      ]),
    ).toBe(0.5);
  });

  it('volver a leer un producto suma una unidad; otra moneda no entra', () => {
    const one = addToCart([], product())!;
    expect(addToCart(one, product())).toEqual([{ product: product(), quantity: '2' }]);
    expect(addToCart(one, product({ id: 'b' }))).toHaveLength(2);
    expect(addToCart(one, product({ id: 'b', salePriceCurrency: 'VES' }))).toBeNull();
  });

  it('Intro elige el código exacto, o el único que casa', () => {
    const exact = product();
    const longer = product({ id: 'b', sku: '75901' });
    expect(scannedProduct('7590', [longer, exact])).toBe(exact);
    expect(scannedProduct('cepi', [exact])).toBe(exact);
    expect(scannedProduct('cepi', [exact, longer])).toBeNull();
    expect(scannedProduct('  ', [exact])).toBeNull();
  });

  it('en otra moneda cobra lo justo, y hacia arriba si no tiene decimales', () => {
    const ves = { currency: 'VES', fromPerBase: 1, toPerBase: 36.5 };
    expect(amountToCollect(6, ves, 2)).toBe(219);
    const jpy = { currency: 'JPY', fromPerBase: 1, toPerBase: 150.3 };
    expect(amountToCollect(6, jpy, 0)).toBe(902);
    expect(amountToCollect(10, jpy, 0)).toBe(1503);
  });
});
