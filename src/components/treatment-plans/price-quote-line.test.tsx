import { formatListPrice, sedeListPriceFormat } from '@/lib/treatment-plans/list-price';
import { FORMAT_ES } from '@/lib/test/document-regional';

const PRINTED_LIST_PRICE_FORMAT = sedeListPriceFormat(FORMAT_ES.fmt);
import { itemPriceOriginText, priceSourceText } from './price-quote-line';

/** Catálogo en la moneda del plan (USD). */
const usd = (v: number) => formatListPrice(v, 'USD', PRINTED_LIST_PRICE_FORMAT);

const quote = {
  source: 'AGREEMENT_PERCENT' as const,
  agreementName: 'Seguros Sol',
  basePrice: 50000,
  price: 40000,
};

// `Intl` separa con espacios duros; se normalizan para leer.
const flat = (s: string | null) => (s ?? '').replace(/\s/g, ' ');

describe('origen del precio (DX-105)', () => {
  it('convenio: etiqueta, convenio y precio de lista cuando difiere', () => {
    expect(flat(priceSourceText(quote, usd))).toMatch(/^Convenio · Seguros Sol · precio de lista .*50\.000/);
  });

  it('lista de precios de la sede', () => {
    expect(flat(priceSourceText({ ...quote, source: 'PRICE_LIST', agreementName: null }, usd))).toMatch(
      /^Lista de precios de la sede · precio de lista /,
    );
  });

  it('catálogo con el mismo precio no añade precio de lista', () => {
    expect(
      priceSourceText({ source: 'CATALOG', agreementName: null, basePrice: 50000, price: 50000 }, usd),
    ).toBe('Precio de catálogo');
  });

  it('el nombre del convenio solo sale en un origen de convenio', () => {
    expect(
      priceSourceText({ source: 'CATALOG', agreementName: 'X', basePrice: null, price: 10 }, usd),
    ).toBe('Precio de catálogo');
  });

  describe('ítem agregado', () => {
    const base = { priceSource: null, agreementName: null, basePrice: null, catalogPrice: null };
    it('convenio: «Convenio X · precio de lista …»', () => {
      expect(
        flat(
          itemPriceOriginText(
            { ...base, priceSource: 'AGREEMENT_PRICE_LIST', agreementName: 'Seguros Sol', basePrice: 50000, catalogPrice: 40000 },
            usd,
          ),
        ),
      ).toMatch(/^Convenio Seguros Sol · precio de lista .*50\.000/);
    });
    it('lista de la sede solo si el precio de lista difiere', () => {
      expect(
        itemPriceOriginText({ ...base, priceSource: 'PRICE_LIST', basePrice: 50000, catalogPrice: 50000 }, usd),
      ).toBeNull();
      expect(
        flat(itemPriceOriginText({ ...base, priceSource: 'PRICE_LIST', basePrice: 50000, catalogPrice: 45000 }, usd)),
      ).toMatch(/^Lista de precios de la sede · precio de lista /);
    });
    it('catálogo o ítem anterior: nada', () => {
      expect(itemPriceOriginText({ ...base, priceSource: 'CATALOG', basePrice: 5, catalogPrice: 5 }, usd)).toBeNull();
      expect(itemPriceOriginText(base, usd)).toBeNull();
    });
  });

  describe('DX-489: plan en EUR con catálogo en USD', () => {
    const cat = (v: number) => formatListPrice(v, 'USD', PRINTED_LIST_PRICE_FORMAT);
    it('el formulario pinta el precio de lista en USD, nunca en EUR', () => {
      const text = flat(priceSourceText(quote, cat));
      expect(text).toMatch(/precio de lista 50\.000,00 USD$/);
      expect(text).not.toContain('EUR');
    });
    it('el ítem agregado también', () => {
      const text = flat(
        itemPriceOriginText(
          { priceSource: 'AGREEMENT_PRICE_LIST', agreementName: 'Seguros Sol', basePrice: 50000, catalogPrice: 40 },
          cat,
        ),
      );
      expect(text).toBe('Convenio Seguros Sol · precio de lista 50.000,00 USD');
    });
  });

  describe('DX-502: moneda del catálogo desconocida', () => {
    const unknown = (v: number) => formatListPrice(v, null, PRINTED_LIST_PRICE_FORMAT);
    it('el formulario oculta la cifra y lo dice', () => {
      const text = flat(priceSourceText(quote, unknown));
      expect(text).toBe('Convenio · Seguros Sol · precio de lista oculto: moneda del catálogo desconocida');
      expect(text).not.toMatch(/50\.000/);
    });
    it('el ítem agregado también', () => {
      const text = flat(
        itemPriceOriginText(
          { priceSource: 'AGREEMENT_PRICE_LIST', agreementName: 'Seguros Sol', basePrice: 50000, catalogPrice: 40 },
          unknown,
        ),
      );
      expect(text).toBe('Convenio Seguros Sol · precio de lista oculto: moneda del catálogo desconocida');
    });
  });

  describe('DX-206: plan de la clínica', () => {
    it('el formulario nombra el plan y el precio de lista', () => {
      const text = flat(
        priceSourceText(
          { source: 'MEMBERSHIP_PERCENT', agreementName: null, membershipName: 'Sonrisa al día', basePrice: 100, price: 90 },
          usd,
        ),
      );
      expect(text).toMatch(/· Sonrisa al día · precio de lista 100,00 USD$/);
    });
    it.each([
      ['MEMBERSHIP_BENEFIT', 'Membresía Sonrisa al día · incluido · precio de lista 100,00 USD'],
      ['MEMBERSHIP_PERCENT', 'Membresía Sonrisa al día · precio de lista 100,00 USD'],
    ])('el ítem agregado con %s', (priceSource, expected) => {
      const text = itemPriceOriginText(
        { priceSource, agreementName: null, membershipName: 'Sonrisa al día', basePrice: 100, catalogPrice: 100 },
        usd,
      );
      expect(flat(text)).toBe(expected);
    });
  });
});
