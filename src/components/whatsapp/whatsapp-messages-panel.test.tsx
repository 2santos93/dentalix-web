import { render, screen } from '@testing-library/react';
import { WhatsappMessagesPanel } from './whatsapp-messages-panel';
import { getWhatsappStats, type WhatsappLocationStats } from '@/lib/whatsapp/whatsapp-api';
import { ApiError } from '@/lib/api/client';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/whatsapp/whatsapp-api', () => ({
  ...jest.requireActual('../../lib/whatsapp/whatsapp-api'),
  getWhatsappStats: jest.fn(),
}));
jest.mock('../../lib/locations/use-sede-format', () => ({
  useSedeFormat: () => ({
    status: 'ready',
    fmt: jest.requireActual('../../lib/format/regional-format').regionalFormat({ locale: 'es-VE', hourCycle: 'h12' }),
  }),
}));

const mocked = getWhatsappStats as jest.MockedFunction<typeof getWhatsappStats>;

const row = (over: Partial<WhatsappLocationStats> = {}): WhatsappLocationStats => ({
  locationId: 'loc-1',
  locationName: 'Sede Altamira',
  month: '2026-12',
  sent: 0,
  delivered: 0,
  read: 0,
  failed: 0,
  capped: 0,
  skipped: 0,
  pending: 0,
  estimatedCostUsd: 0,
  costCurrency: 'USD',
  monthlyCap: null,
  capReached: false,
  ...over,
});

describe('WhatsappMessagesPanel (DX-126)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('estado vacío: «Aún no se han enviado recordatorios»', async () => {
    mocked.mockResolvedValue([row()]);
    render(<WhatsappMessagesPanel token="t" />);
    expect(await screen.findByText('Aún no se han enviado recordatorios')).toBeInTheDocument();
  });

  it('skeleton mientras carga (sin texto «Cargando»)', () => {
    mocked.mockReturnValue(new Promise(() => {}));
    render(<WhatsappMessagesPanel token="t" />);
    expect(screen.queryByText(/Cargando/)).not.toBeInTheDocument();
    expect(screen.queryByText('Aún no se han enviado recordatorios')).not.toBeInTheDocument();
  });

  it('error con reintento (escalón 1)', async () => {
    mocked.mockRejectedValueOnce(new ApiError(500, 'Error interno')).mockResolvedValueOnce([row()]);
    const user = setupUser();
    render(<WhatsappMessagesPanel token="t" />);
    const alert = await screen.findByRole('alert');
    expect(alert).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /intentar|reintentar/i }));
    expect(await screen.findByText('Aún no se han enviado recordatorios')).toBeInTheDocument();
  });

  it('DX-126-ter: los «No enviados» del mes son una cifra propia, con su explicación', async () => {
    mocked.mockResolvedValue([row({ sent: 4, delivered: 4, skipped: 3 })]);
    render(<WhatsappMessagesPanel token="t" />);
    expect(await screen.findByText('No enviados')).toBeInTheDocument();
    expect(screen.getByTestId('whatsapp-skipped')).toHaveTextContent('3');
    expect(screen.getByText(/Sin consentimiento, sin móvil válido/)).toBeInTheDocument();
  });

  it('DX-126-ter: un mes solo con «No enviados» no es el estado vacío', async () => {
    mocked.mockResolvedValue([row({ skipped: 2 })]);
    render(<WhatsappMessagesPanel token="t" />);
    expect(await screen.findByTestId('whatsapp-skipped')).toHaveTextContent('2');
    expect(screen.queryByText('Aún no se han enviado recordatorios')).not.toBeInTheDocument();
  });

  it('DX-126-ter: sin «No enviados», la cifra es 0 y sin explicación', async () => {
    mocked.mockResolvedValue([row({ sent: 1 })]);
    render(<WhatsappMessagesPanel token="t" />);
    expect(await screen.findByTestId('whatsapp-skipped')).toHaveTextContent('0');
    expect(screen.queryByText(/Sin consentimiento, sin móvil válido/)).not.toBeInTheDocument();
  });

  it('enseña enviados, entregados, fallidos, coste y el aviso del tope', async () => {
    mocked.mockResolvedValue([
      row({
        sent: 12,
        delivered: 10,
        read: 7,
        failed: 2,
        capped: 3,
        estimatedCostUsd: 0.12,
        monthlyCap: 12,
        capReached: true,
      }),
    ]);
    render(<WhatsappMessagesPanel token="t" />);
    expect(await screen.findByText('Sede Altamira · diciembre de 2026')).toBeInTheDocument();
    expect(screen.getByText('Sede Altamira llegó a su tope mensual')).toBeInTheDocument();
    expect(screen.getByText(/3 no se enviaron/)).toBeInTheDocument();
    expect(screen.getByText('12 de 12')).toBeInTheDocument();
    expect(screen.getByText(/USD/)).toBeInTheDocument();
  });
});
