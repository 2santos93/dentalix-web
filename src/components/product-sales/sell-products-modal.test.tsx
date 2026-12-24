import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/client';
import { listLocations } from '@/lib/locations/locations-api';
import {
  listSellableProducts,
  recordProductSale,
  type ProductSale,
  type SellableProduct,
} from '@/lib/product-sales/product-sales-api';
import { clinicLocation } from '@/lib/test/locations';
import { SellProductsModal } from './sell-products-modal';

// DX-579: «Vender producto»: productos con el lector, cobro calculado solo en
// cualquier moneda, vuelto sin saldo a favor y aviso de existencias.

jest.mock('../../lib/product-sales/product-sales-api', () => ({
  ...jest.requireActual('../../lib/product-sales/product-sales-api'),
  listSellableProducts: jest.fn(),
  recordProductSale: jest.fn(),
}));
jest.mock('../../lib/exchange/exchange-api', () => ({
  getExchangeRates: jest.fn().mockResolvedValue({
    base: 'USD',
    source: 'MANUAL',
    rates: { VES: 36.5 },
    rateDate: '2026-10-01',
  }),
}));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/reference/currencies-api', () => ({
  listCurrencies: jest.fn().mockResolvedValue([
    { code: 'USD', name: 'Dólar estadounidense', symbol: 'US$', roundingDigits: 2 },
    { code: 'VES', name: 'Bolívar', symbol: 'Bs.', roundingDigits: 2 },
  ]),
}));
jest.mock('../../lib/payments/payment-methods-api', () => ({
  ...jest.requireActual('../../lib/payments/payment-methods-api'),
  listPaymentMethods: jest.fn(),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const methodsApi = require('../../lib/payments/payment-methods-api') as { listPaymentMethods: jest.Mock };

const mockedList = jest.mocked(listSellableProducts);
const mockedSell = jest.mocked(recordProductSale);

const method = (id: string, name: string, kind: 'CASH' | 'DIGITAL') => ({
  id,
  name,
  kind,
  active: true,
  requiresReference: false,
  proofPolicy: 'NONE' as const,
  legacyMethod: kind === 'CASH' ? ('CASH' as const) : null,
  adjustments: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const brush: SellableProduct = {
  id: 'p-brush',
  name: 'Cepillo',
  sku: '7590001',
  unit: 'unidad',
  salePrice: 3,
  salePriceCurrency: 'USD',
  available: 10,
  tracksLots: false,
};
const floss: SellableProduct = { ...brush, id: 'p-floss', name: 'Hilo dental', sku: '7590002', salePrice: 2, available: 1 };
const sold = { id: 'pay-1', saleId: 's-1', receiptNumber: 'PRI-000001', currency: 'USD', payments: [] } as ProductSale;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(listLocations).mockResolvedValue([clinicLocation()]);
  mockedList.mockImplementation((_token, query) =>
    Promise.resolve([brush, floss].filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(query.toLowerCase()))),
  );
  mockedSell.mockResolvedValue(sold);
  methodsApi.listPaymentMethods.mockResolvedValue([
    method('pm-cash', 'Efectivo', 'CASH'),
    method('pm-mobile', 'Pago móvil', 'DIGITAL'),
  ]);
});

async function openSale(patient?: { id: string; fullName: string }) {
  const user = userEvent.setup();
  const onSold = jest.fn();
  render(<SellProductsModal open onOpenChange={jest.fn()} token="tok" patient={patient} onSold={onSold} />);
  const dialog = await screen.findByRole('dialog', { name: 'Vender producto' });
  const box = within(dialog);
  await box.findByRole('button', { name: /^Añadir Cepillo/ });
  return { user, box, onSold };
}
const submit = (user: ReturnType<typeof userEvent.setup>, box: ReturnType<typeof within>) =>
  user.click(box.getByRole('button', { name: 'Cobrar y vender' }));

it('dos lecturas del mismo código: 2 cepillos, 6 USD, sin paciente', async () => {
  const { user, box, onSold } = await openSale();
  const search = box.getByLabelText('Añadir producto');
  await user.type(search, '7590001{Enter}');
  await waitFor(() => expect(box.getByLabelText('Cantidad de Cepillo')).toHaveValue('1'));
  expect(search).toHaveValue('');
  await user.type(search, '7590001{Enter}');
  await waitFor(() => expect(box.getByLabelText('Cantidad de Cepillo')).toHaveValue('2'));
  expect(box.getByTestId('sale-total')).toHaveTextContent(/6,00/);
  // Leer un código nunca envía la venta.
  expect(mockedSell).not.toHaveBeenCalled();

  await user.selectOptions(box.getByLabelText('Medio de pago'), 'Efectivo');
  await submit(user, box);
  await waitFor(() => expect(onSold).toHaveBeenCalledWith('pay-1'));
  expect(mockedSell.mock.calls[0][1]).toEqual({
    lines: [{ itemId: 'p-brush', quantity: 2 }],
    payments: [{ amount: 6, currency: 'USD', paymentMethodId: 'pm-cash' }],
  });
});

it('en otra moneda calcula lo que hay que cobrar; con dos formas de pago, la primera cubre el resto', async () => {
  const { user, box } = await openSale({ id: 'pat-1', fullName: 'Ana Gómez' });
  expect(box.getByText(/Venta a Ana Gómez/)).toBeInTheDocument();
  await user.click(box.getByRole('button', { name: /^Añadir Cepillo/ }));
  await user.clear(box.getByLabelText('Cantidad de Cepillo'));
  await user.type(box.getByLabelText('Cantidad de Cepillo'), '2');
  await user.selectOptions(box.getByLabelText('Medio de pago'), 'Pago móvil');
  await user.selectOptions(box.getByLabelText('Moneda del cobro'), 'VES');
  await waitFor(() => expect(box.getByTestId('sale-collect')).toHaveTextContent(/219,00/));

  await user.click(box.getByRole('button', { name: 'Añadir otra forma de pago' }));
  const second = within(box.getByTestId('split-line-2'));
  await user.type(second.getByLabelText('Importe'), '4');
  await user.selectOptions(second.getByLabelText('Método'), 'Efectivo');
  await waitFor(() => expect(box.getByTestId('sale-collect')).toHaveTextContent(/73,00/));
  await submit(user, box);
  await waitFor(() => expect(mockedSell).toHaveBeenCalled());
  expect(mockedSell.mock.calls[0][1]).toEqual({
    patientId: 'pat-1',
    lines: [{ itemId: 'p-brush', quantity: 2 }],
    payments: [
      { amount: 73, currency: 'VES', paymentMethodId: 'pm-mobile' },
      { amount: 4, currency: 'USD', paymentMethodId: 'pm-cash' },
    ],
  });
});

it('si las otras formas de pago ya cubren la venta, lo dice y no cobra', async () => {
  const { user, box } = await openSale();
  await user.click(box.getByRole('button', { name: /^Añadir Cepillo/ }));
  await user.selectOptions(box.getByLabelText('Medio de pago'), 'Efectivo');
  await user.click(box.getByRole('button', { name: 'Añadir otra forma de pago' }));
  await user.type(within(box.getByTestId('split-line-2')).getByLabelText('Importe'), '3');
  await submit(user, box);
  expect(await box.findByText(/ya cubren la venta/)).toBeInTheDocument();
  expect(mockedSell).not.toHaveBeenCalled();
});

it('el vuelto tiene que ser completo: no ofrece dejarlo a favor', async () => {
  const { user, box } = await openSale();
  await user.click(box.getByRole('button', { name: /^Añadir Cepillo/ }));
  await user.selectOptions(box.getByLabelText('Medio de pago'), 'Efectivo');
  await user.type(box.getByLabelText('Recibido'), '10');
  const change = within(await box.findByRole('group', { name: 'Vuelto 1' }));
  await waitFor(() => expect(change.getByLabelText('Importe')).toHaveValue('7.00'));
  await user.clear(change.getByLabelText('Importe'));
  await user.type(change.getByLabelText('Importe'), '5');
  expect(box.queryByRole('checkbox', { name: /al abono/ })).not.toBeInTheDocument();
  await submit(user, box);
  expect(await box.findByText('Falta vuelto por devolver: completa el importe.')).toBeInTheDocument();
  expect(mockedSell).not.toHaveBeenCalled();
});

it('sin existencias: quien puede lo confirma, con la misma clave; quien no, ve cuántas quedan', async () => {
  const { user, box, onSold } = await openSale();
  await user.click(box.getByRole('button', { name: /^Añadir Hilo dental/ }));
  await user.clear(box.getByLabelText('Cantidad de Hilo dental'));
  await user.type(box.getByLabelText('Cantidad de Hilo dental'), '2');
  expect(box.getByText('Quedan 1')).toBeInTheDocument();
  await user.selectOptions(box.getByLabelText('Medio de pago'), 'Efectivo');
  const refusal = (canOverride: boolean) =>
    new ApiError(409, 'x', {
      messages: ['No hay existencias suficientes: de «Hilo dental» quedan 1.'],
      code: 'PRODUCT_SALE_STOCK_INSUFFICIENT',
      canOverride,
    });
  mockedSell.mockRejectedValueOnce(refusal(false));
  await submit(user, box);
  expect(await box.findByText(/de «Hilo dental» quedan 1/)).toBeInTheDocument();
  expect(box.queryByRole('checkbox')).not.toBeInTheDocument();

  mockedSell.mockRejectedValueOnce(refusal(true));
  await submit(user, box);
  const confirm = await box.findByRole('checkbox', { name: 'Vender aunque no queden existencias' });
  expect(confirm).toHaveFocus();
  await submit(user, box);
  expect(mockedSell).toHaveBeenCalledTimes(2);
  await user.click(confirm);
  await submit(user, box);
  await waitFor(() => expect(onSold).toHaveBeenCalled());
  expect(mockedSell.mock.calls[2][1]).toMatchObject({ confirmNegativeStock: true });
  expect(new Set(mockedSell.mock.calls.map((call) => call[2])).size).toBe(1);
});

it('sin productos no cobra, y una moneda distinta se vende aparte', async () => {
  mockedList.mockResolvedValue([brush, { ...floss, salePriceCurrency: 'VES' }]);
  const { user, box } = await openSale();
  await submit(user, box);
  expect(await box.findByText('Añade al menos un producto.')).toBeInTheDocument();
  await user.click(box.getByRole('button', { name: /^Añadir Cepillo/ }));
  await act(async () => undefined);
  await user.click(await box.findByRole('button', { name: /^Añadir Hilo dental/ }));
  expect(await box.findByText(/precio en otra moneda/)).toBeInTheDocument();
  expect(mockedSell).not.toHaveBeenCalled();
});
