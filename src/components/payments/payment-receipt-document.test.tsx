import { render, screen } from '@testing-library/react';
import { PaymentReceiptDocument } from './payment-receipt-document';
import { paymentReceiptFixture } from '@/lib/test/payment-receipt';
import type { PaymentReceipt } from '@/lib/payments/payment-receipts-api';
import { setClinicCurrencyTexts } from '@/lib/format/clinic-currency-texts';

function text(node: HTMLElement): string {
  return (node.textContent ?? '').replace(/\s/g, ' ');
}

it('lleva el número, la clínica y la sede, el paciente enmascarado, el abono, el saldo y quién cobró', () => {
  render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} />);

  expect(screen.getByRole('heading', { level: 1, name: /recibo de caja/i })).toBeInTheDocument();
  const doc = screen.getByTestId('receipt-document');
  expect(doc).toHaveTextContent('N.º NOR-000123');
  expect(doc).toHaveTextContent('Clínica Sonrisas');
  expect(doc).toHaveTextContent('Sede Norte · Av. Libertador 100');
  expect(doc).toHaveTextContent('Carolina Duque');
  expect(doc).toHaveTextContent('ID local ******5678');
  expect(text(doc)).toContain('150.000,00 USD');
  expect(doc).toHaveTextContent('Efectivo');
  expect(doc).toHaveTextContent('17/10/2026');
  expect(doc).toHaveTextContent('Opción A: implante');
  expect(text(doc)).toContain('450.000,00 USD');
  expect(doc).toHaveTextContent('Rita Recepción');
  expect(doc).toHaveTextContent('Este documento no es factura');
  expect(screen.queryByText(/anulado/i)).not.toBeInTheDocument();
});

// La línea fiscal dice «Id. fiscal», sin la sigla de ningún país (DX-323).
it('sin razón social o identificación fiscal avisa «Datos fiscales pendientes» y el recibo sale igual', () => {
  render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} />);
  expect(screen.getByText('Datos fiscales pendientes')).toBeInTheDocument();
});

it('con datos fiscales muestra razón social, identificación fiscal y dirección de la clínica', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          fiscalDataPending: false,
          clinic: {
            name: 'Clínica Sonrisas',
            legalName: 'Sonrisas C.A.',
            taxId: 'J-12345678-9',
            address: 'Av. Urdaneta 72, Caracas',
          },
        },
      }}
    />,
  );
  const doc = screen.getByTestId('receipt-document');
  expect(doc).toHaveTextContent('Sonrisas C.A.');
  expect(doc).toHaveTextContent('Id. fiscal J-12345678-9');
  expect(doc).toHaveTextContent('Av. Urdaneta 72, Caracas');
  expect(screen.queryByText('Datos fiscales pendientes')).not.toBeInTheDocument();
});

it('DX-019: el identificador sale con el nombre que le dio la clínica, congelado en la foto', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          fiscalDataPending: false,
          clinic: { name: 'Clínica Sonrisas', legalName: 'Sonrisas S.A.', taxId: 'J-1', taxIdLabel: 'ID fiscal', address: null },
        },
      }}
    />,
  );
  expect(screen.getByTestId('receipt-document')).toHaveTextContent('Sonrisas S.A. · ID fiscal J-1');
  expect(screen.getByTestId('receipt-document')).not.toHaveTextContent('Id. fiscal');
});

it('un abono anulado conserva su número y sale marcado ANULADO con motivo y fecha', () => {
  render(
    <PaymentReceiptDocument
      receipt={paymentReceiptFixture({
        voided: true,
        voidedAt: '2026-10-18T15:30:00.000Z',
        voidReason: 'Cobro duplicado',
      })}
    />,
  );
  const stamp = screen.getByTestId('receipt-voided');
  expect(stamp).toHaveTextContent('ANULADO');
  expect(stamp).toHaveTextContent('Cobro duplicado');
  expect(stamp).toHaveTextContent('18/10/2026');
  expect(screen.getByTestId('receipt-document')).toHaveTextContent('N.º NOR-000123');
});

it('un abono anterior a la numeración muestra su referencia antigua y que es «sin serie»', () => {
  render(
    <PaymentReceiptDocument
      receipt={paymentReceiptFixture({
        reference: 'REC-3f1c2b9e',
        seriesPrefix: null,
        number: null,
        legacy: true,
      })}
    />,
  );
  const doc = screen.getByTestId('receipt-document');
  expect(doc).toHaveTextContent('N.º REC-3f1c2b9e');
  expect(doc).toHaveTextContent('Sin serie');
  expect(doc).toHaveTextContent('Abono registrado el');
  expect(doc).not.toHaveTextContent('Emitido');
});

it('sin documento ni saldo no inventa datos', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          patient: { ...receipt.snapshot.patient!, docNumberMasked: null },
          planBalance: null,
          cashier: null,
        },
      }}
    />,
  );
  const doc = screen.getByTestId('receipt-document');
  expect(doc).not.toHaveTextContent('ID local');
  expect(doc).toHaveTextContent('Saldo del plan tras este abono');
  expect(doc).toHaveTextContent('No disponible');
});

it('la tirilla de 80 mm marca su formato para la impresión', () => {
  render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} format="80mm" />);
  expect(screen.getByTestId('receipt-document')).toHaveAttribute('data-format', '80mm');
});

it('DX-262: el recibo de un abono al saldo migrado dice su concepto y su fecha de corte', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          plan: null,
          openingBalance: {
            id: 'ob-1',
            concept: 'Ortodoncia 2025',
            asOfDate: '2026-03-15',
          },
        },
      }}
    />,
  );
  expect(screen.getByTestId('receipt-document')).toHaveTextContent(
    'Saldo migrado · Ortodoncia 2025 · corte 15/03/2026',
  );
  // Revisión N1 / QA D2: sin plan, el saldo es lo que queda del migrado.
  expect(screen.getByText('Saldo pendiente tras este abono')).toBeInTheDocument();
  expect(screen.queryByText(/Saldo del plan/)).not.toBeInTheDocument();
});

it('prints the docTypeName of the DTO, or the generic name when it is missing', () => {
  const receipt = paymentReceiptFixture();
  const { rerender } = render(<PaymentReceiptDocument receipt={receipt} />);
  expect(screen.getByTestId('receipt-document')).toHaveTextContent('ID local ******5678');

  // API anterior en el hueco del despliegue: sin `docTypeName`, el genérico.
  const { docTypeName: _omit, ...withoutName } = receipt.snapshot.patient!;
  void _omit;
  rerender(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          patient: { ...withoutName, docType: 'TAX_ID' } as typeof receipt.snapshot.patient,
        },
      }}
    />,
  );
  const doc = screen.getByTestId('receipt-document');
  expect(doc).toHaveTextContent('Identificación fiscal ******5678');
  expect(doc).not.toHaveTextContent('TAX_ID');
});

describe('DX-376: abono en otra moneda', () => {
  const inVes = (exchangeRate: PaymentReceipt['exchangeRate']) => {
    const receipt = paymentReceiptFixture({ exchangeRate });
    return {
      ...receipt,
      snapshot: {
        ...receipt.snapshot,
        payment: { ...receipt.snapshot.payment, amount: 1825, currency: 'VES' },
        planBalance: { currency: 'USD', billable: 1000, paid: 50, balance: 950 },
      },
    };
  };
  const FROZEN: PaymentReceipt['exchangeRate'] = {
    status: 'FROZEN',
    rate: {
      currency: 'USD',
      fromPerBase: 36.5,
      toPerBase: 1,
      source: 'MANUAL',
      date: '2026-10-17',
    },
    rateUsed: null,
    equivalentAmount: 50,
  };

  it('imprime el importe cobrado, el equivalente en la moneda del plan y «Tasa aplicada: Z (fuente, fecha)»', () => {
    render(<PaymentReceiptDocument receipt={inVes(FROZEN)} />);
    const doc = text(screen.getByTestId('receipt-document'));
    expect(doc).toContain('1825,00 VES');
    expect(doc).toContain('Equivalente en USD');
    expect(doc).toContain('50,00 USD');
    expect(doc).toContain('Tasa aplicada: 1 USD = 36,50 VES (manual, 17/10/2026)');
  });

  it('la tasa sale de la congelada del abono: con otra tasa congelada imprime otra (reimprimir no la recalcula)', () => {
    const other: PaymentReceipt['exchangeRate'] = {
      status: 'FROZEN',
      rate: {
        currency: 'USD',
        fromPerBase: 40,
        toPerBase: 1,
        source: 'AUTOMATIC',
        date: '2026-10-17',
      },
      rateUsed: null,
      equivalentAmount: 45.63,
    };
    render(<PaymentReceiptDocument receipt={inVes(other)} />);
    const doc = text(screen.getByTestId('receipt-document'));
    expect(doc).toContain('Tasa aplicada: 1 USD = 40,00 VES (automática, 17/10/2026)');
    expect(doc).toContain('45,63 USD');
  });

  // DX-384: la clínica no registró la tasa del día del abono y se usó la última, de un día anterior.
  it('si la tasa es de un día anterior al del abono dice «tasa del …» en el formato de la sede', () => {
    const earlier: PaymentReceipt['exchangeRate'] = {
      ...FROZEN!,
      rate: { ...FROZEN!.rate!, date: '2026-10-16' },
    };
    render(<PaymentReceiptDocument receipt={inVes(earlier)} />);
    const doc = text(screen.getByTestId('receipt-document'));
    expect(doc).toContain('Tasa aplicada: 1 USD = 36,50 VES (manual, tasa del 16/10/2026)');
    expect(doc).toContain('Fecha del abono17/10/2026');
  });

  it('un abono «sin tasa» lo dice en lugar de la tasa y el equivalente', () => {
    render(
      <PaymentReceiptDocument receipt={inVes({ status: 'MISSING', rate: null, rateUsed: null, equivalentAmount: null })} />,
    );
    const doc = text(screen.getByTestId('receipt-document'));
    expect(doc).toContain('Tasa aplicada: sin tasa de cambio de su día');
    expect(doc).not.toContain('Equivalente en');
  });

  it('en la moneda del plan no imprime tasa ni equivalente', () => {
    render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} />);
    expect(screen.queryByText(/tasa aplicada/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/equivalente en/i)).not.toBeInTheDocument();
  });

  // DX-586: qué tasa y cuándo (los recibos congelados antes siguen con «Tasa aplicada»).
  it('con la tasa usada: «Tasa usada: … (BCV, fecha valor …)»', () => {
    const bcv: PaymentReceipt['exchangeRate'] = {
      ...FROZEN!,
      rate: { ...FROZEN!.rate!, fromPerBase: 918.7662, source: 'BCV', ref: 'BCV:2026-10-16', valueDate: '2026-10-16' },
      rateUsed: {
        rate: 918.7662,
        unit: 'USD',
        currency: 'VES',
        source: 'BCV',
        valueDate: '2026-10-16',
        quotedAt: '2026-10-17T14:15:00.000Z',
        ref: 'BCV:2026-10-16',
      },
    };
    render(<PaymentReceiptDocument receipt={inVes(bcv)} />);
    const doc = text(screen.getByTestId('receipt-rate'));
    expect(doc).toBe('Tasa de cambioTasa usada: 1 USD = 918,77 VES (BCV, fecha valor 16/10/2026)');
  });

  it('con la tasa usada manual: la fuente y la hora de la cotización en la zona de la sede', () => {
    const manual: PaymentReceipt['exchangeRate'] = {
      ...FROZEN!,
      rateUsed: {
        rate: 36.5,
        unit: 'USD',
        currency: 'VES',
        source: 'MANUAL',
        valueDate: null,
        quotedAt: '2026-10-17T18:35:00.000Z',
        ref: 'MANUAL:r-1',
      },
    };
    render(<PaymentReceiptDocument receipt={inVes(manual)} />);
    const doc = text(screen.getByTestId('receipt-rate'));
    expect(doc).toMatch(/^Tasa de cambioTasa usada: 1 USD = 36,50 VES \(manual, 17\/10\/2026.*\)$/);
    expect(doc).not.toContain('Tasa aplicada');
  });

  it('ningún texto nombra un país ni un banco central', () => {
    render(<PaymentReceiptDocument receipt={inVes(FROZEN)} />);
    expect(text(screen.getByTestId('receipt-document'))).not.toMatch(/venezuela|bcv|banco central/i);
  });
});

it('DX-377: el recibo muestra el medio de pago de la clínica y la referencia', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          payment: {
            ...receipt.snapshot.payment,
            method: 'TRANSFER',
            paymentMethodName: 'Pago móvil',
            reference: '0412 555',
          },
        },
      }}
    />,
  );
  const doc = screen.getByTestId('receipt-document');
  expect(doc).toHaveTextContent('Pago móvil');
  expect(doc).toHaveTextContent('Referencia');
  expect(doc).toHaveTextContent('0412 555');
});

describe('DX-390: cobro dividido', () => {
  const line = (n: number, amount: number, currency: string, equivalentAmount: number | null) => ({
    paymentId: `pay-${n}`,
    line: n,
    amount,
    currency,
    method: (n === 1 ? 'CASH' : 'TRANSFER') as 'CASH' | 'TRANSFER',
    paymentMethodName: n === 1 ? 'Efectivo' : 'Pago móvil',
    reference: n === 1 ? null : 'PM-77',
    equivalentAmount,
    exchangeRate: null,
  });

  it('un solo recibo con cada forma de pago, su equivalente y el total en la moneda del plan', () => {
    render(
      <PaymentReceiptDocument
        receipt={paymentReceiptFixture({
          split: {
            lines: [line(1, 50, 'USD', 200000), line(2, 100000, 'VES', 100000)],
            total: { currency: 'VES', amount: 300000 },
          },
        })}
      />,
    );
    const doc = screen.getByTestId('receipt-document');
    expect(text(doc)).toContain('Total en VES');
    expect(text(doc)).toContain('300.000,00 VES');
    const lines = screen.getByTestId('receipt-split-lines');
    expect(lines.querySelectorAll('li')).toHaveLength(2);
    expect(text(lines)).toContain('Efectivo');
    expect(text(lines)).toContain('equivale a 200.000,00 VES');
    expect(text(lines)).toContain('Pago móvil · Referencia PM-77');
    // El «Valor» de un abono suelto no sale.
    expect(screen.queryByText('Valor')).not.toBeInTheDocument();
  });

  it('DX-586: la forma de pago en otra moneda dice con qué tasa se cobró', () => {
    const ves = {
      ...line(2, 100000, 'VES', 100000),
      exchangeRate: {
        status: 'FROZEN' as const,
        rate: null,
        rateUsed: {
          rate: 4000,
          unit: 'USD',
          currency: 'VES',
          source: 'BCV' as const,
          valueDate: '2026-10-16',
          quotedAt: '2026-10-17T14:15:00.000Z',
          ref: 'BCV:2026-10-16',
        },
        equivalentAmount: 100000,
      },
    };
    render(
      <PaymentReceiptDocument
        receipt={paymentReceiptFixture({
          split: {
            lines: [line(1, 50, 'USD', 200000), ves],
            total: { currency: 'USD', amount: 75 },
          },
        })}
      />,
    );
    const rates = screen.getAllByTestId('receipt-split-rate');
    expect(rates).toHaveLength(1);
    expect(text(rates[0])).toBe('Tasa usada: 1 USD = 4000,00 VES (BCV, fecha valor 16/10/2026)');
  });

  it('con una forma de pago sin tasa, lo dice y no inventa el total', () => {
    render(
      <PaymentReceiptDocument
        receipt={paymentReceiptFixture({
          split: {
            lines: [line(1, 50, 'USD', null), line(2, 100000, 'VES', 100000)],
            total: { currency: 'VES', amount: null },
          },
        })}
      />,
    );
    expect(screen.getByTestId('receipt-split-lines')).toHaveTextContent('sin tasa de su día');
    expect(screen.getByTestId('receipt-document')).toHaveTextContent(
      'Total pendiente de la tasa de cambio de alguna forma de pago.',
    );
  });
});

// DX-340: el recibo pinta el abono y el saldo con los decimales de la moneda:
// JPY sin decimales, EUR con céntimos (los mismos totales que el plan y el
// estado de cuenta: suma de líneas).
it.each([
  { currency: 'JPY', amount: 5000, billable: 18912, balance: 13912, shown: [/5\.?000 JPY/, /13\.912 JPY/], cents: false },
  { currency: 'EUR', amount: 50.5, billable: 189.12, balance: 138.62, shown: [/50,50/, /138,62/], cents: true },
])('$currency: abono y saldo con los decimales de su moneda', ({ currency, amount, billable, balance, shown, cents }) => {
  const base = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...base,
        snapshot: {
          ...base.snapshot,
          payment: { ...base.snapshot.payment, amount, currency },
          planBalance: { currency, billable, paid: amount, balance },
        },
      }}
    />,
  );
  const doc = text(screen.getByTestId('receipt-document'));
  for (const figure of shown) expect(doc).toMatch(figure);
  expect(/\d,\d\d\b/.test(doc)).toBe(cents);
});

describe('DX-516: ajustes por medio de pago', () => {
  const tax = {
    type: 'TAX' as const,
    label: 'Impuesto 3 %',
    calculation: 'PERCENT' as const,
    percent: 3,
    fixedAmount: null,
    base: 150000,
    amount: 4500,
    currency: 'USD',
  };
  const discount = {
    type: 'DISCOUNT' as const,
    label: 'Descuento efectivo',
    calculation: 'FIXED' as const,
    percent: null,
    fixedAmount: 1000,
    base: 150000,
    amount: 1000,
    currency: 'USD',
  };

  it('sin ajustes no pinta la sección (el recibo de siempre)', () => {
    render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} />);
    expect(screen.queryByTestId('receipt-adjustments')).not.toBeInTheDocument();
    expect(screen.queryByText('Total cobrado')).not.toBeInTheDocument();
  });

  it.each(['a4', '80mm'] as const)('%s: cada ajuste con su tipo, base e importe, y el total cobrado', (format) => {
    const base = paymentReceiptFixture();
    render(
      <PaymentReceiptDocument
        format={format}
        receipt={{
          ...base,
          snapshot: {
            ...base.snapshot,
            payment: { ...base.snapshot.payment, amount: 150000, currency: 'USD', adjustments: [tax, discount] },
          },
        }}
      />,
    );
    const block = screen.getByTestId('receipt-adjustments');
    expect(text(block)).toContain('Impuesto 3 % · Impuesto · 3 % de 150.000,00 USD');
    expect(text(block)).toContain('+4500,00 USD');
    expect(text(block)).toContain('Descuento efectivo · Descuento · Importe fijo');
    expect(text(block)).toContain('−1000,00 USD');
    expect(text(block)).toContain('Total cobrado153.500,00 USD');
  });

  it('cobro dividido: cada forma de pago lleva los ajustes de su medio', () => {
    render(
      <PaymentReceiptDocument
        receipt={paymentReceiptFixture({
          split: {
            lines: [
              {
                paymentId: 'pay-1',
                line: 1,
                amount: 150000,
                currency: 'USD',
                method: 'CASH',
                paymentMethodName: 'Efectivo',
                reference: null,
                equivalentAmount: 150000,
                exchangeRate: null,
                adjustments: [tax],
              },
              {
                paymentId: 'pay-2',
                line: 2,
                amount: 50000,
                currency: 'USD',
                method: 'CARD',
                paymentMethodName: 'Tarjeta',
                reference: null,
                equivalentAmount: 50000,
                exchangeRate: null,
              },
            ],
            total: { currency: 'USD', amount: 200000 },
          },
        })}
      />,
    );
    const lines = screen.getByTestId('receipt-split-lines');
    expect(text(lines)).toContain('Impuesto 3 %');
    expect(text(lines)).toContain('154.500,00 USD');
    expect(screen.getAllByText('Total cobrado')).toHaveLength(1);
  });

  it('los importes del ajuste usan el texto de moneda congelado en la foto (DX-517)', () => {
    const base = paymentReceiptFixture();
    render(
      <PaymentReceiptDocument
        receipt={{
          ...base,
          snapshot: {
            ...base.snapshot,
            currencyTexts: { USD: 'Dól.' },
            payment: { ...base.snapshot.payment, amount: 150000, currency: 'USD', adjustments: [tax] },
          },
        }}
      />,
    );
    const block = text(screen.getByTestId('receipt-adjustments'));
    expect(block).toContain('+4500,00 Dól.');
    expect(block).toContain('154.500,00 Dól.');
    expect(block).not.toContain('USD');
  });
});

describe('texto propio de cada moneda (DX-517)', () => {
  afterEach(() => setClinicCurrencyTexts({}));

  it('los importes usan el texto congelado en la foto del recibo', () => {
    const receipt = paymentReceiptFixture();
    render(
      <PaymentReceiptDocument
        receipt={{ ...receipt, snapshot: { ...receipt.snapshot, currencyTexts: { USD: 'Dól.' } } }}
      />,
    );
    const doc = screen.getByTestId('receipt-document');
    expect(text(doc)).toContain('150.000,00 Dól.');
    expect(text(doc)).toContain('450.000,00 Dól.');
    expect(text(doc)).not.toContain('USD');
  });

  it('un recibo emitido sin textos se reimprime igual aunque la clínica los configure después', () => {
    setClinicCurrencyTexts({ USD: 'Dól.' });
    render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} />);
    const doc = screen.getByTestId('receipt-document');
    expect(text(doc)).toContain('150.000,00 USD');
    expect(text(doc)).not.toContain('Dól.');
  });
});

// DX-570: cobro en efectivo con vuelto en otra moneda y por otro medio.
it('DX-570: muestra recibido, aplicado y vuelto con su medio, su referencia, su tasa y su fecha', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          payment: { ...receipt.snapshot.payment, amount: 45, currency: 'USD' },
          cashChange: {
            currency: 'USD',
            tendered: 50,
            applied: 45,
            collected: 45,
            remainderToCredit: 0,
            lines: [
              {
                line: 1,
                paymentMethodName: 'Pago móvil',
                method: 'TRANSFER',
                currency: 'VES',
                amount: 182.5,
                reference: '0412-5551234',
                equivalentAmount: 5,
                rate: { fromPerBase: 36.5, toPerBase: 1, source: 'MANUAL', date: '2026-10-17' },
              },
            ],
          },
        },
      }}
    />,
  );
  const block = text(screen.getByTestId('receipt-cash-change'));
  expect(block).toContain('Recibido');
  expect(block).toContain('50,00 USD');
  expect(block).toContain('Aplicado al plan');
  expect(block).toContain('45,00 USD');
  expect(block).toContain('Vuelto · Pago móvil');
  expect(block).toContain('0412-5551234');
  expect(block).toContain('−182,50 VES');
  expect(block).toMatch(/1 USD = 36,50 VES del 17\/10\/2026/);
  expect(block).toContain('equivale a 5,00 USD');
});

it('DX-570: sin vuelto, el recibo es el de antes', () => {
  render(<PaymentReceiptDocument receipt={paymentReceiptFixture()} />);
  expect(screen.queryByTestId('receipt-cash-change')).not.toBeInTheDocument();
});

it('DX-579: una venta de productos dice lo vendido en su moneda, sin plan ni saldo y sin paciente', () => {
  const receipt = paymentReceiptFixture();
  render(
    <PaymentReceiptDocument
      receipt={{
        ...receipt,
        snapshot: {
          ...receipt.snapshot,
          patient: null,
          plan: null,
          planBalance: null,
          productSale: {
            id: 's-1',
            currency: 'USD',
            lines: [
              { name: 'Cepillo', unit: 'unidad', quantity: 2, unitPrice: 3, amount: 6 },
              { name: 'Hilo dental', unit: 'unidad', quantity: 1, unitPrice: 2.5, amount: 2.5 },
            ],
          },
        },
      }}
    />,
  );
  const products = screen.getByTestId('receipt-products');
  expect(products).toHaveTextContent(/2 × Cepillo \(3,00\sUSD\)6,00\sUSD/);
  expect(products).toHaveTextContent(/1 × Hilo dental/);
  expect(screen.queryByText('Recibido de')).not.toBeInTheDocument();
  expect(screen.queryByText('Concepto')).not.toBeInTheDocument();
  expect(screen.queryByText(/Saldo/)).not.toBeInTheDocument();
});
