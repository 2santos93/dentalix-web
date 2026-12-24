import { render, screen, waitFor, within } from '@testing-library/react';
import { tokenForRole } from '@/lib/test/data-consents';
import { clearSessionStore } from '@/lib/session/session-store';
import userEvent from '@testing-library/user-event';
import { InventoryItem } from './inventory-item-detail';
import { ApiError } from '@/lib/api/api-error';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { dateIn, STAMP_SEDES } from '@/lib/test/stamp';
// Relative path: SWC no reescribe el alias '@/' dentro de jest.mock, así que el
// mock debe resolver al mismo módulo absoluto que importa el componente.
import {
  getInventoryItem,
  recordInventoryMovementDetailed,
  updateInventoryItem,
  deleteInventoryItem,
  type InventoryItem as ItemDetail,
} from '../../lib/inventory/inventory-api';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
const ADMIN_TOKEN = tokenForRole('ADMIN');

const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;
jest.mock('../../lib/inventory/inventory-api', () => ({
  getInventoryItem: jest.fn(),
  recordInventoryMovementDetailed: jest.fn(),
  listSuppliers: jest.fn().mockResolvedValue([]),
  listInventoryLots: jest.fn().mockResolvedValue([]),
  getStockValuation: jest.fn().mockResolvedValue({ locations: [] }),
  updateInventoryItem: jest.fn(),
  deleteInventoryItem: jest.fn(),
}));

const mockedGetItem = getInventoryItem as jest.MockedFunction<typeof getInventoryItem>;
const mockedRecord = recordInventoryMovementDetailed as jest.MockedFunction<typeof recordInventoryMovementDetailed>;
const mockedUpdate = updateInventoryItem as jest.MockedFunction<typeof updateInventoryItem>;
const mockedDelete = deleteInventoryItem as jest.MockedFunction<typeof deleteInventoryItem>;

function detail(overrides: Partial<ItemDetail> = {}): ItemDetail {
  return {
    id: 'item1',
    name: 'Jeringas',
    sku: 'JER-01',
    unit: 'unidad',
    minStock: 10,
    notes: null,
    createdById: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    stock: 7,
    lowStock: true,
    locationId: 'loc-caracas',
    supplierId: null,
    supplierName: null,
    maxStock: null,
    tracksLots: false,
    sellable: false,
    salePrice: null,
    salePriceCurrency: null,
    movements: [
      { id: 'm1', itemId: 'item1', type: 'IN', quantity: 5, reason: 'Compra', lotId: null, lotNumber: null, lotExpiresOn: null, occurredAt: '2026-07-02T10:00:00.000Z', createdById: null, createdAt: '2026-07-02T10:00:00.000Z' },
      { id: 'm2', itemId: 'item1', type: 'OUT', quantity: 3, reason: null, lotId: null, lotNumber: null, lotExpiresOn: null, occurredAt: '2026-07-03T10:00:00.000Z', createdById: null, createdAt: '2026-07-03T10:00:00.000Z' },
      { id: 'm3', itemId: 'item1', type: 'ADJUSTMENT', quantity: -2, reason: 'Merma', lotId: null, lotNumber: null, lotExpiresOn: null, occurredAt: '2026-07-04T10:00:00.000Z', createdById: null, createdAt: '2026-07-04T10:00:00.000Z' },
    ],
    ...overrides,
  };
}

describe('InventoryItem', () => {
  beforeEach(() => {
    push.mockClear();
    mockedGetItem.mockReset();
    mockedRecord.mockReset();
    mockedLocations.mockReset().mockResolvedValue([STAMP_SEDES.caracas]);
  });

  it('loads the item and renders its ledger with signed quantities', async () => {
    mockedGetItem.mockResolvedValue(detail());
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);

    expect(await screen.findByText('Jeringas')).toBeInTheDocument();
    // Stock actual + badge de stock bajo.
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText(/bajo mínimo/i)).toBeInTheDocument();
    // Ledger: IN suma (+), OUT resta (-), ADJUSTMENT tal cual (conserva su signo).
    expect(screen.getByText('+5')).toBeInTheDocument();
    expect(screen.getByText('-3')).toBeInTheDocument();
    expect(screen.getByText('-2')).toBeInTheDocument();
  });

  it('records a valid movement and refreshes', async () => {
    mockedGetItem.mockResolvedValue(detail());
    mockedRecord.mockResolvedValue({
      id: 'm3', itemId: 'item1', type: 'IN', quantity: 5, reason: null, lotId: null, lotNumber: null, lotExpiresOn: null,
      occurredAt: '2026-07-04T10:00:00.000Z', createdById: null, createdAt: '2026-07-04T10:00:00.000Z', movements: [],
    });
    const user = userEvent.setup();
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    await screen.findByText('Jeringas');

    const form = screen.getByRole('form', { name: /registrar movimiento/i });
    await user.type(within(form).getByLabelText(/cantidad/i), '5');
    await user.click(within(form).getByRole('button', { name: /^registrar$/i }));

    await waitFor(() =>
      expect(mockedRecord).toHaveBeenCalledWith(
        ADMIN_TOKEN,
        'item1',
        expect.objectContaining({ type: 'IN', quantity: 5 }),
      ),
    );
    // Refresco: getInventoryItem se llama de nuevo (inicial + refresh).
    await waitFor(() => expect(mockedGetItem).toHaveBeenCalledTimes(2));
  });

  it('blocks an invalid quantity (IN with 0) with an inline error and does not call recordInventoryMovementDetailed', async () => {
    mockedGetItem.mockResolvedValue(detail());
    const user = userEvent.setup();
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    await screen.findByText('Jeringas');

    const form = screen.getByRole('form', { name: /registrar movimiento/i });
    await user.type(within(form).getByLabelText(/cantidad/i), '0');
    await user.click(within(form).getByRole('button', { name: /^registrar$/i }));

    expect(await within(form).findByRole('alert')).toBeInTheDocument();
    expect(mockedRecord).not.toHaveBeenCalled();
  });

  it('a load error can be retried, and clears once the item loads', async () => {
    mockedGetItem.mockRejectedValueOnce(new Error('Fallo el servidor.'));
    mockedGetItem.mockResolvedValueOnce(detail());

    const user = userEvent.setup();
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reintentar/i }));

    // The load error must clear and the item's own content take its place —
    // not both, and not neither (the "loads but stays invisible" bug this
    // project already hit once).
    expect(await screen.findByText('Jeringas')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows an empty-ledger message when there are no movements', async () => {
    mockedGetItem.mockResolvedValue(detail({ movements: [] }));
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    await screen.findByText('Jeringas');

    expect(screen.getByText(/sin movimientos aún/i)).toBeInTheDocument();
  });

  it('the header names the item, links back and lists the data as a description list', async () => {
    mockedGetItem.mockResolvedValue(detail({ notes: 'Caja grande' }));
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Jeringas' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /inventario/i })).toHaveAttribute('href', '/inventory');
    expect(screen.getByText('Stock mínimo').tagName).toBe('DT');
    expect(screen.getByText('Caja grande')).toBeInTheDocument();
  });

  it('edits in a modal and PATCHes', async () => {
    mockedGetItem.mockResolvedValue(detail());
    mockedUpdate.mockResolvedValue(detail({ name: 'Jeringas 5 ml' }));
    const user = userEvent.setup();
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    await screen.findByRole('heading', { level: 1, name: 'Jeringas' });

    await user.click(screen.getByRole('button', { name: /editar/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar insumo' });
    const name = within(dialog).getByLabelText('Nombre');
    await user.clear(name);
    await user.type(name, 'Jeringas 5 ml');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(ADMIN_TOKEN, 'item1', expect.objectContaining({ name: 'Jeringas 5 ml' })),
    );
  });

  it('deletes only after confirming, then goes back to the list', async () => {
    mockedGetItem.mockResolvedValue(detail());
    mockedDelete.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    await screen.findByRole('heading', { level: 1, name: 'Jeringas' });

    await user.click(screen.getByRole('button', { name: /eliminar/i }));
    expect(mockedDelete).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Eliminar insumo' });
    await user.click(within(dialog).getByRole('button', { name: 'Sí, eliminar' }));
    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(ADMIN_TOKEN, 'item1'));
    expect(push).toHaveBeenCalledWith('/inventory');
  });

  describe('fechas del libro de movimientos con el formato de la sede (DX-354b)', () => {
    // 02:30Z: el día anterior en Caracas, el mismo día en Berlín.
    const at = '2026-07-04T02:30:00.000Z';
    const withDate = () => detail({ movements: [{ ...detail().movements![0], occurredAt: at }] });

    it('Caracas y Berlín pintan la misma entrada con su día', async () => {
      mockedGetItem.mockResolvedValue(withDate());
      const { unmount } = render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
      await screen.findByText('Jeringas');
      expect(await screen.findByText(dateIn('caracas', at))).toBeInTheDocument();
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente
      mockedLocations.mockResolvedValue([STAMP_SEDES.berlin]);
      render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
      await screen.findByText('Jeringas');
      expect(await screen.findByText(dateIn('berlin', at))).toBeInTheDocument();
      expect(dateIn('berlin', at)).not.toBe(dateIn('caracas', at));
    });

    it('sin formato de la sede: «—» (con texto para el lector) y un solo aviso; cargando, sin aviso', async () => {
      mockedGetItem.mockResolvedValue(withDate());
      mockedLocations.mockResolvedValue([clinicLocation({ locale: null, hourCycle: null })]);
      const { unmount } = render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
      await screen.findByText('Jeringas');
      expect(await screen.findAllByText(/No se pudo saber el formato regional o el reloj de la sede/)).toHaveLength(1);
      expect(screen.getByText('Sin dato')).toBeInTheDocument();
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente
      mockedLocations.mockReturnValue(new Promise(() => undefined));
      render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
      await screen.findByText('Jeringas');
      expect(screen.queryByText(/No se pudo saber el formato regional/)).not.toBeInTheDocument();
    });
  });
});

describe('InventoryItem — DX-078 (lotes, coste y roles)', () => {
  const mockedLots = jest.requireMock('../../lib/inventory/inventory-api').listInventoryLots as jest.Mock;
  const lots = [
    { id: 'l1', itemId: 'item1', lotNumber: 'LD-2405', expiresOn: '2020-11-16', unitCost: 0.8, quantity: 12, createdAt: '2026-01-01T00:00:00.000Z' },
    { id: 'l2', itemId: 'item1', lotNumber: 'LD-2502', expiresOn: '2099-08-01', unitCost: 0.85, quantity: 40, createdAt: '2026-01-01T00:00:00.000Z' },
  ];
  const withLots = (over: Partial<ItemDetail> = {}) =>
    detail({
      name: 'Lidocaína 2%',
      unit: 'cartucho',
      tracksLots: true,
      locationId: STAMP_SEDES.caracas.id,
      stock: 52,
      minStock: 20,
      stockStatus: 'OK',
      unitCost: 0.85,
      supplierId: 's1',
      supplierName: 'Insumos Odontológicos del Caribe',
      maxStock: 150,
      ...over,
    });

  beforeEach(() => {
    mockedGetItem.mockReset();
    mockedLots.mockReset().mockResolvedValue(lots);
    mockedLocations.mockReset().mockResolvedValue([STAMP_SEDES.caracas]);
  });

  it('la pestaña «Lotes» lista los lotes con su caducidad, el caducado marcado y la nota de FEFO', async () => {
    mockedGetItem.mockResolvedValue(withLots());
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    expect(await screen.findByRole('tab', { name: 'Lotes' })).toHaveAttribute('aria-selected', 'true');
    const table = await screen.findByRole('table', { name: 'Lotes' });
    expect(within(table).getByRole('row', { name: /LD-2405/ })).toHaveTextContent('Caducado');
    expect(within(table).getByRole('row', { name: /LD-2502/ })).toHaveTextContent('Vigente');
    expect(screen.getByText(/un lote caducado no se descuenta solo/i)).toBeInTheDocument();
    expect(screen.getByText('Insumos Odontológicos del Caribe')).toBeInTheDocument();
  });

  it('el ADMIN ve el coste de referencia y el de cada lote', async () => {
    mockedGetItem.mockResolvedValue(withLots());
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    await screen.findByRole('table', { name: 'Lotes' });
    expect(screen.getByText('Coste de referencia')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Coste unitario' })).toBeInTheDocument();
  });

  it('la asistente no ve costes (la API ni los manda) pero registra movimientos', async () => {
    const noCost = withLots();
    delete noCost.unitCost;
    mockedGetItem.mockResolvedValue(noCost);
    mockedLots.mockResolvedValue(
      lots.map((l) => {
        const lot: Partial<(typeof lots)[number]> = { ...l };
        delete lot.unitCost;
        return lot;
      }),
    );
    render(<InventoryItem token={tokenForRole('ASSISTANT')} id="item1" />);
    await screen.findByRole('table', { name: 'Lotes' });
    expect(screen.queryByText('Coste de referencia')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Coste unitario' })).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Registrar movimiento' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/coste unitario/i)).not.toBeInTheDocument();
  });

  it('recepción ve la ficha en solo lectura: sin formulario, sin editar ni eliminar', async () => {
    mockedGetItem.mockResolvedValue(withLots());
    render(<InventoryItem token={tokenForRole('RECEPTION')} id="item1" />);
    expect(await screen.findByText(/solo lectura/i)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Registrar movimiento' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /eliminar/i })).not.toBeInTheDocument();
  });

  it('el 409 de lote sin stock sale en español, junto al formulario', async () => {
    mockedGetItem.mockResolvedValue(withLots());
    const msg = 'El lote LD-2405 solo tiene 12 unidad: la salida lo dejaría en negativo.';
    mockedRecord.mockRejectedValue(
      new ApiError(409, msg, { code: 'INVENTORY_LOT_INSUFFICIENT', messages: [msg] }),
    );
    const user = userEvent.setup();
    render(<InventoryItem token={ADMIN_TOKEN} id="item1" />);
    const form = await screen.findByRole('form', { name: 'Registrar movimiento' });
    await user.selectOptions(within(form).getByLabelText(/tipo/i), 'OUT');
    const lot = within(form).getByLabelText(/^lote$/i);
    await waitFor(() => expect(lot).toBeEnabled());
    await user.selectOptions(lot, 'l1');
    await user.type(within(form).getByLabelText(/cantidad/i), '20');
    await user.click(within(form).getByRole('button', { name: 'Registrar' }));
    expect(await within(form).findByText(msg)).toBeInTheDocument();
    expect(mockedRecord).toHaveBeenCalledWith(ADMIN_TOKEN, 'item1', { type: 'OUT', quantity: 20, lotId: 'l1' });
  });
});
