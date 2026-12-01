import { render, screen, waitFor } from '@testing-library/react';
import { listExpiringLots } from '../../lib/inventory/inventory-api';
import { ExpiringLotsNotice } from './expiring-lots-notice';

jest.mock('../../lib/inventory/inventory-api', () => ({
  ...jest.requireActual('../../lib/inventory/inventory-api'),
  listExpiringLots: jest.fn(),
}));
const mocked = listExpiringLots as jest.MockedFunction<typeof listExpiringLots>;

const lot = (expired: boolean, i: number) => ({
  lotId: `l${i}`, lotNumber: `LD-${i}`, expiresOn: '2026-12-21', daysToExpiry: expired ? -15 : 20, expired,
  quantity: 5, itemId: 'i1', itemName: 'Lidocaína 2%', unit: 'cartucho', locationId: 's1', locationName: 'Sede principal',
});

describe('Aviso de Inicio «N lotes caducan en 30 días» (DX-078)', () => {
  it('cuenta también los caducados y los separa', async () => {
    mocked.mockResolvedValue({ days: 30, total: 3, items: [lot(true, 1), lot(false, 2), lot(false, 3)] });
    render(<ExpiringLotsNotice token="t" scopeKey="all" />);
    expect(await screen.findByRole('heading', { name: '3 lotes caducan en 30 días' })).toBeInTheDocument();
    expect(screen.getByText(/1 ya caducado y 2 por caducar/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver lotes' })).toHaveAttribute('href', '/inventory/caducan-pronto');
    expect(mocked).toHaveBeenCalledWith('t', 30);
  });

  it('sin lotes que avisar no pinta nada', async () => {
    mocked.mockResolvedValue({ days: 30, total: 0, items: [] });
    const { container } = render(<ExpiringLotsNotice token="t" scopeKey="all" />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(mocked).toHaveBeenCalled();
  });

  it('si falla, su error con Reintentar', async () => {
    mocked.mockRejectedValue(new Error('x'));
    render(<ExpiringLotsNotice token="t" scopeKey="all" />);
    expect(await screen.findByText('No se pudieron contar los lotes que caducan.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument();
  });
});
