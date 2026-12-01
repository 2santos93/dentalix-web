import { render, screen, waitFor, within } from '@testing-library/react';
import { setupUser } from '@/lib/test/user';
import { tokenForRole } from '@/lib/test/data-consents';
import { STAMP_SEDES } from '@/lib/test/stamp';
import { setActiveLocationId } from '@/lib/locations/location-store';
import { listLocations } from '@/lib/locations/locations-api';
import { listExpiringLots } from '../../lib/inventory/inventory-api';
import { ExpiringLotsView, expiringDaysError } from './expiring-lots-view';

jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/inventory/inventory-api', () => ({
  ...jest.requireActual('../../lib/inventory/inventory-api'),
  listExpiringLots: jest.fn(),
}));
const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;
const mocked = listExpiringLots as jest.MockedFunction<typeof listExpiringLots>;
const SEDE = STAMP_SEDES.caracas.id;

const lot = (over: Partial<Parameters<typeof mocked.mockResolvedValue>[0]['items'][number]>) => ({
  lotId: 'l1', lotNumber: 'LD-2405', expiresOn: '2026-11-16', daysToExpiry: -15, expired: true, quantity: 12,
  itemId: 'i1', itemName: 'Lidocaína 2% con epinefrina', unit: 'cartucho', locationId: SEDE, locationName: 'Caracas',
  ...over,
});

beforeEach(() => {
  mockedLocations.mockReset().mockResolvedValue([STAMP_SEDES.caracas]);
  setActiveLocationId(SEDE);
  mocked.mockReset();
});

describe('«Caducan pronto» (DX-078)', () => {
  it('lista los caducados y los que caducan pronto, con su aviso, a 30 días por defecto', async () => {
    mocked.mockResolvedValue({
      days: 30,
      total: 2,
      items: [lot({}), lot({ lotId: 'l2', lotNumber: 'LD-2411', expiresOn: '2026-12-21', daysToExpiry: 20, expired: false, quantity: 22 })],
    });
    render(<ExpiringLotsView token={tokenForRole('RECEPTION')} />);
    const table = await screen.findByRole('table', { name: 'Lotes que caducan pronto' });
    const expired = within(table).getByRole('row', { name: /LD-2405/ });
    expect(expired).toHaveTextContent('Caducado');
    expect(expired).toHaveTextContent('Caducó hace 15 días');
    expect(within(table).getByRole('row', { name: /LD-2411/ })).toHaveTextContent('Caduca en 20 días');
    expect(screen.getByTestId('expiring-summary')).toHaveTextContent('1 caducado · 1 caduca en 30 días o menos');
    expect(mocked).toHaveBeenCalledWith(expect.any(String), 30);
  });

  it('el plazo es configurable y se valida como en la API', async () => {
    const user = setupUser();
    mocked.mockResolvedValue({ days: 30, total: 0, items: [] });
    render(<ExpiringLotsView token={tokenForRole('ADMIN')} />);
    expect(await screen.findByText('Ningún lote caducado ni que caduque en 30 días.')).toBeInTheDocument();
    const days = screen.getByLabelText('Días hacia adelante');
    await user.clear(days);
    await user.type(days, '400');
    expect(await screen.findByText('Los días no pueden pasar de 365.')).toBeInTheDocument();
    await user.clear(days);
    await user.type(days, '90');
    await waitFor(() => expect(mocked).toHaveBeenLastCalledWith(expect.any(String), 90));
  });

  it('expiringDaysError', () => {
    expect(expiringDaysError('0')).toBeNull();
    expect(expiringDaysError('365')).toBeNull();
    expect(expiringDaysError('366')).toBe('Los días no pueden pasar de 365.');
    expect(expiringDaysError('-1')).toBe('Los días deben ser 0 o más.');
    expect(expiringDaysError('2.5')).toBe('Los días deben ser un número entero.');
  });
});
