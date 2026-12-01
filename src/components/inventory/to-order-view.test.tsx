import { render, screen, within } from '@testing-library/react';
import { tokenForRole } from '@/lib/test/data-consents';
import { STAMP_SEDES } from '@/lib/test/stamp';
import { setActiveLocationId } from '@/lib/locations/location-store';
import { listLocations } from '@/lib/locations/locations-api';
import { getToOrder, type ToOrderResponse } from '../../lib/inventory/inventory-api';
import { ToOrderView, TO_ORDER_PRINT_HREF } from './to-order-view';

jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/inventory/inventory-api', () => ({ getToOrder: jest.fn() }));
const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;
const mockedToOrder = getToOrder as jest.MockedFunction<typeof getToOrder>;

const SEDE = STAMP_SEDES.caracas.id;

const line = (over: Partial<ToOrderResponse['groups'][number]['items'][number]>) => ({
  itemId: 'i1',
  name: 'Guantes de nitrilo talla M',
  sku: 'GUA-NTR-M',
  unit: 'caja x100',
  locationId: SEDE,
  locationName: 'Caracas',
  stock: 9,
  minStock: 10,
  maxStock: 40,
  suggestedQuantity: 31,
  currency: 'USD',
  ...over,
});

// Lo que devuelve la API al ADMIN (con coste); a los demás roles, sin las claves.
const adminResponse: ToOrderResponse = {
  totalItems: 3,
  groups: [
    {
      supplierId: 's1',
      supplierName: 'Distribuidora Dental Andina',
      supplierContact: 'Carla Méndez · ventas@dental-andina.example',
      estimatedTotals: [{ currency: 'USD', amount: 306.9 }],
      items: [line({ unitCost: 9.9, estimatedCost: 306.9 })],
    },
    {
      supplierId: null,
      supplierName: null,
      supplierContact: null,
      estimatedTotals: [],
      items: [
        line({ itemId: 'i2', name: 'Algodón en rollo', sku: null, unit: 'paquete', stock: 1, minStock: 4, maxStock: null, suggestedQuantity: 7, unitCost: null, estimatedCost: null }),
        line({ itemId: 'i3', name: 'Eyectores de saliva', sku: null, unit: 'bolsa', stock: 0, minStock: 2, maxStock: null, suggestedQuantity: 4, unitCost: null, estimatedCost: null }),
      ],
    },
  ],
};

function withoutCost(res: ToOrderResponse): ToOrderResponse {
  return {
    ...res,
    groups: res.groups.map((g) => {
      const group = { ...g, items: g.items.map((l) => ({ ...l })) };
      delete group.estimatedTotals;
      for (const l of group.items) {
        delete l.unitCost;
        delete l.estimatedCost;
      }
      return group;
    }),
  };
}

beforeEach(() => {
  mockedLocations.mockReset().mockResolvedValue([STAMP_SEDES.caracas]);
  setActiveLocationId(SEDE);
});

describe('«Por pedir» (DX-078)', () => {
  it('agrupa por proveedor, con el contacto y la cantidad sugerida; los sin proveedor al final', async () => {
    mockedToOrder.mockResolvedValue(withoutCost(adminResponse));
    render(<ToOrderView token={tokenForRole('ASSISTANT')} />);

    const groups = await screen.findAllByTestId('to-order-group');
    expect(groups).toHaveLength(2);
    expect(within(groups[0]).getByRole('heading', { name: 'Distribuidora Dental Andina' })).toBeInTheDocument();
    expect(groups[0]).toHaveTextContent('Carla Méndez · ventas@dental-andina.example');
    expect(within(groups[0]).getByRole('row', { name: /guantes de nitrilo/i })).toHaveTextContent('31 caja x100');
    expect(within(groups[1]).getByRole('heading', { name: 'Sin proveedor habitual' })).toBeInTheDocument();
    expect(within(groups[1]).getAllByRole('row')).toHaveLength(3); // cabecera + 2
    expect(screen.getByRole('link', { name: /imprimir/i })).toHaveAttribute('href', TO_ORDER_PRINT_HREF);
  });

  it('la asistente no ve coste estimado ni totales', async () => {
    mockedToOrder.mockResolvedValue(withoutCost(adminResponse));
    render(<ToOrderView token={tokenForRole('ASSISTANT')} />);
    await screen.findAllByTestId('to-order-group');
    expect(screen.queryByRole('columnheader', { name: 'Coste estimado' })).not.toBeInTheDocument();
    expect(screen.queryByText(/estimado:/i)).not.toBeInTheDocument();
  });

  it('el ADMIN ve el coste estimado por línea y el total del proveedor', async () => {
    mockedToOrder.mockResolvedValue(adminResponse);
    render(<ToOrderView token={tokenForRole('ADMIN')} />);
    const groups = await screen.findAllByTestId('to-order-group');
    expect(within(groups[0]).getByRole('columnheader', { name: 'Coste estimado' })).toBeInTheDocument();
    expect(groups[0]).toHaveTextContent(/Estimado: .*306,90/);
    expect(within(groups[1]).getAllByText('Sin coste')).toHaveLength(2);
  });

  it('sin nada bajo mínimo, el estado vacío y sin botón de imprimir', async () => {
    mockedToOrder.mockResolvedValue({ totalItems: 0, groups: [] });
    render(<ToOrderView token={tokenForRole('ADMIN')} />);
    expect(await screen.findByText('Nada por pedir')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /imprimir/i })).not.toBeInTheDocument();
  });

  it('si falla, el error en español con Reintentar', async () => {
    mockedToOrder.mockRejectedValue(new Error('boom'));
    render(<ToOrderView token={tokenForRole('ADMIN')} />);
    expect(await screen.findByText('No pudimos cargar la lista de lo que hay que pedir.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument();
  });
});
