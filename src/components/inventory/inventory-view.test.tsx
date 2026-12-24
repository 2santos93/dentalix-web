import { act, render, screen, waitFor, within } from '@testing-library/react';
import { tokenForRole } from '@/lib/test/data-consents';
import userEvent from '@testing-library/user-event';
import { setupUser } from '@/lib/test/user';
import { setActiveLocationId } from '@/lib/locations/location-store';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { dateTimeIn, STAMP_SEDES } from '@/lib/test/stamp';
import { InventoryView } from './inventory-view';
import {
  listInventoryItems,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  recordInventoryMovementDetailed,
  listInventoryMovements,
  listInventoryLots,
  getStockValuation,
  type InventoryItem,
} from '@/lib/inventory/inventory-api';

jest.mock('../../lib/inventory/inventory-api', () => ({
  listInventoryItems: jest.fn(),
  createInventoryItem: jest.fn(),
  updateInventoryItem: jest.fn(),
  deleteInventoryItem: jest.fn(),
  recordInventoryMovementDetailed: jest.fn(),
  listSuppliers: jest.fn().mockResolvedValue([]),
  listInventoryLots: jest.fn().mockResolvedValue([]),
  getStockValuation: jest.fn().mockResolvedValue({ locations: [] }),
  listInventoryMovements: jest.fn(),
}));

jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
const ADMIN_TOKEN = tokenForRole('ADMIN');

const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;

const mockedList = listInventoryItems as jest.MockedFunction<typeof listInventoryItems>;
const mockedCreate = createInventoryItem as jest.MockedFunction<typeof createInventoryItem>;
const mockedUpdate = updateInventoryItem as jest.MockedFunction<typeof updateInventoryItem>;
const mockedDelete = deleteInventoryItem as jest.MockedFunction<typeof deleteInventoryItem>;
const mockedRecord = recordInventoryMovementDetailed as jest.MockedFunction<typeof recordInventoryMovementDetailed>;
const mockedListMovements = listInventoryMovements as jest.MockedFunction<typeof listInventoryMovements>;
const mockedLots = listInventoryLots as jest.MockedFunction<typeof listInventoryLots>;
const mockedValuation = getStockValuation as jest.MockedFunction<typeof getStockValuation>;

const guantes = {
  id: 'i1', name: 'Guantes de nitrilo', sku: 'GUA-N', unit: 'caja', minStock: 5,
  notes: null, createdById: null, createdAt: '2026-07-31T10:00:00.000Z',
  updatedAt: '2026-07-31T10:00:00.000Z', stock: 2, lowStock: true,
  locationId: 'sede-norte', supplierId: null, supplierName: null, maxStock: null, tracksLots: false, sellable: false, salePrice: null, salePriceCurrency: null,
};
const gasa = { ...guantes, id: 'i2', name: 'Gasa estéril', sku: null, unit: 'unidad', minStock: 10, stock: 40, lowStock: false };
const algodon = {
  id: 'i3', name: 'Algodón', sku: null, unit: 'unidad', minStock: 3,
  notes: null, createdById: null, createdAt: '2026-07-31T10:00:00.000Z',
  updatedAt: '2026-07-31T10:00:00.000Z',
  locationId: 'sede-norte', supplierId: null, supplierName: null, maxStock: null, tracksLots: false, sellable: false, salePrice: null, salePriceCurrency: null,
  // stock/lowStock intentionally absent: item with no movements yet.
};

// Wraps items in the paginated envelope the API now returns — same shape as
// `PatientsListResponse` (`listPatients`).
function page(items: InventoryItem[], overrides: Partial<{ total: number; page: number; pageSize: number }> = {}) {
  return { items, total: overrides.total ?? items.length, page: overrides.page ?? 1, pageSize: overrides.pageSize ?? 20 };
}

beforeEach(() => {
  mockedList.mockReset();
  mockedCreate.mockReset();
  mockedUpdate.mockReset();
  mockedDelete.mockReset();
  mockedRecord.mockReset();
  mockedListMovements.mockReset();
  mockedLots.mockReset().mockResolvedValue([]);
  mockedValuation.mockReset().mockResolvedValue({ locations: [] });
  mockedLocations
    .mockReset()
    .mockResolvedValue([clinicLocation({ id: 'sede-norte', name: 'Sede Norte' }), clinicLocation({ id: 'sede-sur', name: 'Sede Sur' })]);
  setActiveLocationId(null);
});

function mockPhone() {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

describe('alcance de sede', () => {
  it('en «Todas las sedes» dice que el stock es de cada sede, sin sumar', async () => {
    mockedList.mockResolvedValue(page([guantes]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    expect(
      await screen.findByText('Todas las sedes · cada insumo con el stock de su sede, sin sumar'),
    ).toBeInTheDocument();
  });

  it('con una sede activa la nombra', async () => {
    setActiveLocationId('sede-sur');
    mockedList.mockResolvedValue(page([guantes]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    expect(await screen.findByText('Sede Sur · stock de esta sede')).toBeInTheDocument();
  });
});

it('cada fila abre la ficha del insumo', async () => {
  mockedList.mockResolvedValue(page([guantes]));
  render(<InventoryView token={ADMIN_TOKEN} />);
  const table = await screen.findByRole('table', { name: /inventario/i });
  expect(within(table).getByRole('link', { name: 'Guantes de nitrilo' })).toHaveAttribute('href', '/inventory/i1');
});

it('en el teléfono cada insumo es una tarjeta compacta, sin filas «ACCIONES»', async () => {
  const restore = mockPhone();
  try {
    mockedList.mockResolvedValue(page([guantes, gasa]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    const list = await screen.findByRole('list', { name: /inventario/i });
    const card = within(list).getByRole('link', { name: /guantes de nitrilo/i });
    expect(card).toHaveAttribute('href', '/inventory/i1');
    expect(card).toHaveTextContent('2 / 5');
    expect(card).toHaveTextContent('GUA-N · caja');
    expect(card).toHaveTextContent('Bajo mínimo');
    expect(within(list).queryByText(/^acciones$/i)).not.toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Acciones de Guantes de nitrilo' })).toBeInTheDocument();
  } finally {
    restore();
  }
});

it('muestra los insumos con su stock y marca los que están bajo el mínimo', async () => {
  mockedList.mockResolvedValue(page([guantes, gasa]));
  render(<InventoryView token={ADMIN_TOKEN} />);

  const table = await screen.findByRole('table', { name: /inventario/i });
  const lowRow = within(table).getByRole('row', { name: /guantes de nitrilo/i });
  // Stock y mínimo juntos («2 / 5»), a la derecha y tabulares.
  const lowStock = within(lowRow).getByText('2 / 5');
  expect(lowStock).toHaveAccessibleName('Stock 2, mínimo 5');
  expect(lowStock.closest('td')).toHaveClass('text-right', 'tabular-nums');
  expect(within(lowRow).getByText(/bajo mínimo/i)).toBeInTheDocument();

  const okRow = within(table).getByRole('row', { name: /gasa estéril/i });
  expect(within(okRow).getByText('40 / 10')).toBeInTheDocument();
  expect(within(okRow).queryByText(/bajo mínimo/i)).not.toBeInTheDocument();
  // Solo lo anómalo lleva chip: nada de «OK» verde en cada fila sana.
  expect(within(okRow).queryByText(/^ok$/i)).not.toBeInTheDocument();
});

it('muestra un guion cuando stock/lowStock no vienen del API (sin ocultar que faltan)', async () => {
  mockedList.mockResolvedValue(page([algodon]));
  render(<InventoryView token={ADMIN_TOKEN} />);

  const table = await screen.findByRole('table', { name: /inventario/i });
  const row = within(table).getByRole('row', { name: /algodón/i });
  // «— / 3» para el stock que falta y el «—» neutro del estado.
  expect(within(row).getByText('— / 3')).toBeInTheDocument();
  expect(within(row).getByText('—')).toBeInTheDocument();
  expect(within(row).queryByText(/^ok$/i)).not.toBeInTheDocument();
  expect(within(row).queryByText(/bajo mínimo/i)).not.toBeInTheDocument();
});

it('crea un insumo con el payload correcto y refresca la lista', async () => {
  mockedList.mockResolvedValueOnce(page([]));
  mockedCreate.mockResolvedValue(guantes);
  mockedList.mockResolvedValueOnce(page([guantes]));

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByText(/todavía no hay insumos/i);

  await user.click(screen.getByRole('button', { name: /agregar insumo/i }));
  await user.type(screen.getByLabelText(/^nombre$/i), 'Guantes de nitrilo');
  await user.type(screen.getByLabelText(/^unidad$/i), 'caja');
  await user.type(screen.getByLabelText(/stock mínimo/i), '5');
  await user.click(screen.getByRole('button', { name: /^crear$/i }));

  await waitFor(() =>
    expect(mockedCreate).toHaveBeenCalledWith(ADMIN_TOKEN, {
      name: 'Guantes de nitrilo', unit: 'caja', minStock: 5, tracksLots: false,
    }),
  );
  await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Guantes de nitrilo')).toBeInTheDocument();
});

it('registra una salida y refresca el stock', async () => {
  mockedList.mockResolvedValueOnce(page([guantes]));
  mockedRecord.mockResolvedValue({
    id: 'm1', itemId: 'i1', type: 'OUT', quantity: 1, reason: 'Uso en consulta', lotId: null, lotNumber: null, lotExpiresOn: null,
    occurredAt: '2026-07-31T12:00:00.000Z', createdById: null, createdAt: '2026-07-31T12:00:00.000Z', movements: [],
  });
  mockedList.mockResolvedValueOnce(page([{ ...guantes, stock: 1 }]));

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByRole('table', { name: /inventario/i });

  await user.click(screen.getByRole('button', { name: /acciones de guantes/i }));
  await user.click(
    within(await screen.findByRole('menu')).getByRole('menuitem', {
      name: /registrar movimiento/i,
    }),
  );
  await user.selectOptions(screen.getByLabelText(/tipo/i), 'OUT');
  await user.type(screen.getByLabelText(/cantidad/i), '1');
  await user.type(screen.getByLabelText(/motivo/i), 'Uso en consulta');
  await user.click(screen.getByRole('button', { name: /^registrar$/i }));

  await waitFor(() =>
    expect(mockedRecord).toHaveBeenCalledWith(ADMIN_TOKEN, 'i1', {
      type: 'OUT', quantity: 1, reason: 'Uso en consulta',
    }),
  );
  await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
});

it('rechaza una entrada con cantidad 0 sin llamar al API', async () => {
  mockedList.mockResolvedValueOnce(page([guantes]));

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByRole('table', { name: /inventario/i });

  await user.click(screen.getByRole('button', { name: /acciones de guantes/i }));
  await user.click(
    within(await screen.findByRole('menu')).getByRole('menuitem', {
      name: /registrar movimiento/i,
    }),
  );
  await user.type(screen.getByLabelText(/cantidad/i), '0');
  await user.click(screen.getByRole('button', { name: /^registrar$/i }));

  expect(await screen.findByText(/la cantidad debe ser mayor que 0/i)).toBeInTheDocument();
  expect(mockedRecord).not.toHaveBeenCalled();
});

it('muestra el historial de movimientos de un insumo', async () => {
  mockedList.mockResolvedValue(page([guantes]));
  mockedListMovements.mockResolvedValue([
    { id: 'm1', itemId: 'i1', type: 'IN', quantity: 10, reason: 'Compra', lotId: null, lotNumber: null, lotExpiresOn: null,
      occurredAt: '2026-07-30T10:00:00.000Z', createdById: null, createdAt: '2026-07-30T10:00:00.000Z' },
    { id: 'm2', itemId: 'i1', type: 'OUT', quantity: 8, reason: null, lotId: null, lotNumber: null, lotExpiresOn: null,
      occurredAt: '2026-07-31T10:00:00.000Z', createdById: null, createdAt: '2026-07-31T10:00:00.000Z' },
  ]);

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByRole('table', { name: /inventario/i });

  await user.click(screen.getByRole('button', { name: /acciones de /i }));
    await user.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: /historial/i,
      }),
    );

  expect(await screen.findByText(/compra/i)).toBeInTheDocument();
  expect(screen.getByText('Entrada')).toBeInTheDocument();
  expect(screen.getByText('Salida')).toBeInTheDocument();
});

it('editar abre el modal prellenado y hace PATCH', async () => {
  mockedList.mockResolvedValueOnce(page([guantes]));
  mockedUpdate.mockResolvedValue({ ...guantes, minStock: 8 });
  mockedList.mockResolvedValueOnce(page([{ ...guantes, minStock: 8 }]));

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByRole('table', { name: /inventario/i });

  await user.click(screen.getByRole('button', { name: /acciones de /i }));
    await user.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: /editar/i,
      }),
    );
  const min = screen.getByLabelText(/stock mínimo/i);
  expect(min).toHaveValue(5);
  await user.clear(min);
  await user.type(min, '8');
  await user.click(screen.getByRole('button', { name: /^guardar$/i }));

  await waitFor(() =>
    expect(mockedUpdate).toHaveBeenCalledWith(ADMIN_TOKEN, 'i1', expect.objectContaining({ minStock: 8 })),
  );
  await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
});

it('editar limpia sku y notas enviando null explícito', async () => {
  const conNotas = { ...guantes, notes: 'Guardar en frío' };
  mockedList.mockResolvedValueOnce(page([conNotas]));
  mockedUpdate.mockResolvedValue({ ...conNotas, sku: null, notes: null });
  mockedList.mockResolvedValueOnce(page([{ ...conNotas, sku: null, notes: null }]));

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByRole('table', { name: /inventario/i });

  await user.click(screen.getByRole('button', { name: /acciones de /i }));
    await user.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: /editar/i,
      }),
    );
  await user.clear(screen.getByLabelText(/^sku$/i));
  await user.clear(screen.getByLabelText(/^notas$/i));
  await user.click(screen.getByRole('button', { name: /^guardar$/i }));

  await waitFor(() =>
    expect(mockedUpdate).toHaveBeenCalledWith(
      ADMIN_TOKEN,
      'i1',
      expect.objectContaining({ sku: null, notes: null }),
    ),
  );
});

it('eliminar pide confirmación y luego llama al API', async () => {
  mockedList.mockResolvedValueOnce(page([guantes]));
  mockedDelete.mockResolvedValue(undefined);
  mockedList.mockResolvedValueOnce(page([]));

  const user = setupUser();
  render(<InventoryView token={ADMIN_TOKEN} />);
  await screen.findByRole('table', { name: /inventario/i });

  await user.click(screen.getByRole('button', { name: /acciones de /i }));
    await user.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: /eliminar/i,
      }),
    );
  await user.click(screen.getByRole('button', { name: /sí, eliminar/i }));

  await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(ADMIN_TOKEN, 'i1'));
  await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/todavía no hay insumos/i)).toBeInTheDocument();
});

describe('buscador, filtro de bajo mínimo y paginación', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('escribir en el buscador dispara una sola petición tras el retardo, con query y page 1', async () => {
    mockedList.mockResolvedValueOnce(page([guantes, gasa]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });

    jest.useFakeTimers({ advanceTimers: true });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    mockedList.mockClear();
    mockedList.mockResolvedValueOnce(page([guantes]));

    const search = screen.getByLabelText(/buscar insumos/i);
    await user.type(search, 'guantes');

    // Still within the debounce window — typing itself must not hit the API.
    expect(mockedList).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() =>
      expect(mockedList).toHaveBeenCalledWith(ADMIN_TOKEN, expect.objectContaining({ query: 'guantes', page: 1 })),
    );
    expect(mockedList).toHaveBeenCalledTimes(1);
  });

  it('marcar "Solo bajo mínimo" pide lowStockOnly y vuelve a la página 1', async () => {
    mockedList.mockResolvedValueOnce(page([guantes, gasa], { total: 25 }));
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });

    // Move off page 1 first, so toggling the filter has to reset it.
    mockedList.mockResolvedValueOnce(page([guantes], { total: 25, page: 2 }));
    await userEvent.click(screen.getByRole('button', { name: /siguiente/i }));
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(ADMIN_TOKEN, expect.objectContaining({ page: 2 })));

    mockedList.mockClear();
    mockedList.mockResolvedValueOnce(page([guantes], { total: 1 }));
    await userEvent.click(screen.getByLabelText(/solo bajo mínimo/i));

    await waitFor(() =>
      expect(mockedList).toHaveBeenCalledWith(ADMIN_TOKEN, expect.objectContaining({ lowStockOnly: true, page: 1 })),
    );
  });

  it('pulsar "Siguiente" pide la página 2', async () => {
    mockedList.mockResolvedValueOnce(page([guantes, gasa], { total: 40 }));
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });

    mockedList.mockClear();
    mockedList.mockResolvedValueOnce(page([guantes], { total: 40, page: 2 }));
    await userEvent.click(screen.getByRole('button', { name: /siguiente/i }));

    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(ADMIN_TOKEN, expect.objectContaining({ page: 2 })));
  });

  it('con filtros y cero resultados muestra "ningún insumo coincide", distinto del inventario vacío', async () => {
    mockedList.mockResolvedValueOnce(page([guantes]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });

    mockedList.mockResolvedValueOnce(page([], { total: 0 }));
    await userEvent.click(screen.getByLabelText(/solo bajo mínimo/i));

    expect(await screen.findByText(/ningún insumo coincide/i)).toBeInTheDocument();
    expect(screen.queryByText(/todavía no hay insumos/i)).not.toBeInTheDocument();
  });
});

describe('contrato de vista de listado', () => {
  it('la accion primaria vive en la barra de filtros, no colgada del titulo', async () => {
    mockedList.mockResolvedValueOnce(page([guantes]));
    render(<InventoryView token={ADMIN_TOKEN} />);

    // El h1 lo pinta la vista, no `page.tsx`, porque el estado que abre el
    // formulario es de la vista; la cabecera, en cambio, es solo identidad.
    const heading = await screen.findByRole('heading', {
      name: 'Inventario',
      level: 1,
    });
    const header = heading.closest('div')?.parentElement as HTMLElement;
    expect(
      within(header).queryByRole('button', { name: /agregar insumo/i }),
    ).not.toBeInTheDocument();

    // El boton esta en la misma barra que el buscador, que es con lo que se usa.
    const toolbar = screen.getByRole('searchbox').closest('div')?.parentElement
      ?.parentElement as HTMLElement;
    expect(
      within(toolbar).getByRole('button', { name: /agregar insumo/i }),
    ).toBeInTheDocument();
  });

  it('dice cuantos insumos hay, y concuerda el singular', async () => {
    mockedList.mockResolvedValueOnce(page([guantes], { total: 1 }));
    render(<InventoryView token={ADMIN_TOKEN} />);

    expect(await screen.findByText('1 insumo')).toBeInTheDocument();
  });
});

describe('historial de movimientos con el formato de la sede (DX-354b)', () => {
  // 02:30Z: el día anterior a las 10:30 p. m. en Caracas; en Berlín, 04:30 del mismo día.
  const at = '2026-07-31T02:30:00.000Z';
  async function openHistory() {
    mockedList.mockResolvedValue(page([guantes]));
    mockedListMovements.mockResolvedValue([
      { id: 'm1', itemId: 'i1', type: 'IN', quantity: 10, reason: 'Compra', lotId: null, lotNumber: null, lotExpiresOn: null, occurredAt: at, createdById: null, createdAt: at },
    ]);
    const user = setupUser();
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });
    await user.click(screen.getByRole('button', { name: /acciones de /i }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /historial/i }));
    return screen.findByRole('dialog');
  }

  it('Caracas (12 h): fecha y hora con su reloj', async () => {
    mockedLocations.mockResolvedValue([STAMP_SEDES.caracas]);
    const dialog = await openHistory();
    expect(await within(dialog).findAllByText(dateTimeIn('caracas', at))).not.toHaveLength(0);
  });

  it('Berlín (24 h): la misma entrada sale distinta', async () => {
    mockedLocations.mockResolvedValue([STAMP_SEDES.berlin]);
    const dialog = await openHistory();
    expect(await within(dialog).findAllByText(dateTimeIn('berlin', at))).not.toHaveLength(0);
    expect(dateTimeIn('berlin', at)).not.toBe(dateTimeIn('caracas', at));
  });

  it('sin formato de la sede: «—», un solo aviso dentro del modal, y la celda móvil se omite', async () => {
    mockedLocations.mockResolvedValue([clinicLocation({ locale: null, hourCycle: null })]);
    const dialog = await openHistory();
    expect(await within(dialog).findAllByText(/No se pudo saber el formato regional o el reloj de la sede/)).toHaveLength(1);
    expect(within(dialog).getAllByText('Sin dato').length).toBeGreaterThan(0);
    expect(dialog).not.toHaveTextContent('2026');
  });
});

describe('DX-078: semáforo, caducidad y roles', () => {
  const lidocaina = {
    ...guantes,
    id: 'i9',
    name: 'Lidocaína 2% con epinefrina',
    unit: 'cartucho',
    minStock: 20,
    stock: 74,
    lowStock: false,
    stockStatus: 'OK' as const,
    tracksLots: true,
    nextExpiry: { lotId: 'l1', lotNumber: 'LD-2405', expiresOn: '2020-01-15', quantity: 12 },
  };
  const sinStock = { ...gasa, id: 'i10', name: 'Eyectores de saliva', stock: 0, lowStock: true, stockStatus: 'OUT' as const };

  it('pinta el semáforo (sin stock / bajo mínimo / suficiente) y la columna «Caduca» con el caducado', async () => {
    mockedList.mockResolvedValue(page([lidocaina, guantes, sinStock]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /inventario/i });
    expect(within(table).getByRole('columnheader', { name: 'Caduca' })).toBeInTheDocument();
    const lido = within(table).getByRole('row', { name: /lidocaína/i });
    expect(lido).toHaveTextContent('Suficiente');
    expect(lido).toHaveTextContent('Lote LD-2405');
    expect(await within(lido).findByText('Caducado')).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /guantes/i })).toHaveTextContent('Bajo mínimo');
    expect(within(table).getByRole('row', { name: /eyectores/i })).toHaveTextContent('Sin stock');
  });

  it('el ADMIN ve la valoración del stock y las vistas del inventario', async () => {
    mockedList.mockResolvedValue(page([guantes]));
    mockedValuation.mockResolvedValue({
      locations: [
        { locationId: 'sede-norte', locationName: 'Sede Norte', currency: 'USD', total: 412.35, lotLines: 4, itemLines: 5, uncostedLines: 1 },
      ],
    });
    render(<InventoryView token={ADMIN_TOKEN} />);
    const valuation = await screen.findByTestId('inventory-valuation');
    expect(within(valuation).getByRole('heading', { name: 'Stock valorado' })).toBeInTheDocument();
    expect(await within(valuation).findByText('Sede Norte')).toBeInTheDocument();
    expect(valuation).toHaveTextContent('1 línea con existencias no tiene coste y no suma.');
    const nav = screen.getByRole('navigation', { name: 'Vistas del inventario' });
    expect(within(nav).getByRole('link', { name: /caducan pronto/i })).toHaveAttribute('href', '/inventory/caducan-pronto');
    expect(within(nav).getByRole('link', { name: /por pedir/i })).toHaveAttribute('href', '/inventory/por-pedir');
    expect(within(nav).getByRole('link', { name: /proveedores/i })).toHaveAttribute('href', '/inventory/proveedores');
  });

  it('la asistente registra movimientos pero no ve la valoración ni el coste', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(page([guantes]));
    render(<InventoryView token={tokenForRole('ASSISTANT')} />);
    await screen.findByRole('table', { name: /inventario/i });
    expect(screen.queryByTestId('inventory-valuation')).not.toBeInTheDocument();
    expect(mockedValuation).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /agregar insumo/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /agregar insumo/i }));
    expect(screen.queryByLabelText(/coste de referencia/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/proveedor habitual/i)).toBeInTheDocument();
  });

  it('recepción lee el inventario sin botones de ajuste ni coste', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(page([guantes]));
    render(<InventoryView token={tokenForRole('RECEPTION')} />);
    await screen.findByRole('table', { name: /inventario/i });
    expect(screen.getByText(/solo lectura/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /agregar insumo/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('inventory-valuation')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /acciones de guantes/i }));
    const menu = within(await screen.findByRole('menu'));
    expect(menu.getByRole('menuitem', { name: /ver historial/i })).toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /registrar movimiento/i })).not.toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /editar/i })).not.toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /eliminar/i })).not.toBeInTheDocument();
  });

  it('una entrada de un insumo con lotes sin lote ni caducidad no llega a la API', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(page([lidocaina]));
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });
    await user.click(screen.getByRole('button', { name: /acciones de lidocaína/i }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /registrar movimiento/i }));
    await user.type(screen.getByLabelText(/cantidad/i), '10');
    await user.click(screen.getByRole('button', { name: /^registrar$/i }));
    expect(
      await screen.findByText(
        'Este insumo controla lotes: indica el número de lote y la fecha de caducidad de la entrada.',
      ),
    ).toBeInTheDocument();
    expect(mockedRecord).not.toHaveBeenCalled();
  });

  it('una salida FEFO dice de qué lotes se descontó', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(page([lidocaina]));
    mockedLots.mockResolvedValue([
      { id: 'l2', itemId: 'i9', lotNumber: 'LD-2411', expiresOn: '2026-12-21', quantity: 7, createdAt: '2026-10-01T00:00:00.000Z' },
      { id: 'l3', itemId: 'i9', lotNumber: 'LD-2502', expiresOn: '2027-08-01', quantity: 55, createdAt: '2026-10-01T00:00:00.000Z' },
    ]);
    const mov = (id: string, lotNumber: string, quantity: number) => ({
      id, itemId: 'i9', type: 'OUT' as const, quantity, reason: null, lotId: id, lotNumber, lotExpiresOn: '2026-12-21',
      occurredAt: '2026-12-01T12:00:00.000Z', createdById: null, createdAt: '2026-12-01T12:00:00.000Z',
    });
    mockedRecord.mockResolvedValue({ ...mov('m1', 'LD-2411', 7), movements: [mov('m1', 'LD-2411', 7), mov('m2', 'LD-2502', 2)] });
    render(<InventoryView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /inventario/i });
    await user.click(screen.getByRole('button', { name: /acciones de lidocaína/i }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /registrar movimiento/i }));
    await user.selectOptions(screen.getByLabelText(/tipo/i), 'OUT');
    const lot = await screen.findByLabelText(/^lote$/i);
    await waitFor(() => expect(lot).toBeEnabled());
    expect(within(lot).getByRole('option', { name: 'Automático: primero el que caduca antes' })).toBeInTheDocument();
    expect(screen.getByText(/los lotes caducados nunca se descuentan solos/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/cantidad/i), '9');
    await user.click(screen.getByRole('button', { name: /^registrar$/i }));
    await waitFor(() => expect(mockedRecord).toHaveBeenCalledWith(ADMIN_TOKEN, 'i9', { type: 'OUT', quantity: 9 }));
    expect(await screen.findByText('Lote LD-2411: 7 cartucho')).toBeInTheDocument();
    expect(screen.getByText('Lote LD-2502: 2 cartucho')).toBeInTheDocument();
  });
});
