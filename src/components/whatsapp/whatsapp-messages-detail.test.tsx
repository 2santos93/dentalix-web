import { render, screen } from '@testing-library/react';
import { WhatsappMessagesDetail } from './whatsapp-messages-detail';
import { getWhatsappMessages, type WhatsappMessagePage } from '@/lib/whatsapp/whatsapp-api';
import { ApiError } from '@/lib/api/client';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/whatsapp/whatsapp-api', () => ({
  ...jest.requireActual('../../lib/whatsapp/whatsapp-api'),
  getWhatsappMessages: jest.fn(),
}));
jest.mock('../../lib/locations/sede-stamp', () => ({
  useSedeStamp: () => ({
    ready: true,
    notice: null,
    clock: null,
    fmt: null,
    fmtOf: () => null,
    date: (iso: string | null) => (iso ? iso.slice(0, 10) : '—'),
    time: () => '—',
    dateTime: (iso: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—'),
    civilDate: (d: string | null) => d ?? '—',
    money: () => '—',
    maybe: {
      date: () => null,
      time: () => null,
      dateTime: (iso: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : null),
      civilDate: () => null,
    },
  }),
}));

const mocked = getWhatsappMessages as jest.MockedFunction<typeof getWhatsappMessages>;

const page = (over: Partial<WhatsappMessagePage> = {}): WhatsappMessagePage => ({
  locationId: 'loc-1',
  locationName: 'Sede Altamira',
  month: '2026-12',
  page: 1,
  pageSize: 20,
  total: 2,
  items: [
    {
      id: 'm1',
      createdAt: '2026-12-02T14:00:00.000Z',
      appointmentId: 'a1',
      appointmentStart: '2026-12-04T14:00:00.000Z',
      patientName: 'Ana Pérez',
      leadHours: 48,
      recipientMasked: '+58******4567',
      recipientKind: 'PATIENT',
      status: 'DELIVERED',
      reason: null,
      sentAt: '2026-12-02T14:00:01.000Z',
      deliveredAt: '2026-12-02T14:00:05.000Z',
      readAt: null,
      failedAt: null,
    },
    {
      id: 'm2',
      createdAt: '2026-12-02T15:00:00.000Z',
      appointmentId: 'a2',
      appointmentStart: '2026-12-04T15:00:00.000Z',
      patientName: 'Luis Rojas',
      leadHours: 48,
      recipientMasked: '***',
      recipientKind: 'RESPONSIBLE',
      status: 'CANCELLED',
      reason: 'No se envió: el responsable que recibe los avisos del paciente no tiene un móvil válido.',
      sentAt: null,
      deliveredAt: null,
      readAt: null,
      failedAt: null,
    },
  ],
  ...over,
});

describe('WhatsappMessagesDetail (DX-126-bis)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lista cada mensaje con su estado y su motivo en español', async () => {
    mocked.mockResolvedValue(page());
    render(<WhatsappMessagesDetail token="t" locationId="loc-1" locationName="Sede Altamira" />);
    expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
    expect(screen.getByText('Entregado')).toBeInTheDocument();
    expect(screen.getByText('No enviado')).toBeInTheDocument();
    expect(screen.getByText(/responsable que recibe los avisos/)).toBeInTheDocument();
    expect(screen.getByText('*** · al responsable')).toBeInTheDocument();
    expect(mocked).toHaveBeenCalledWith('t', 'loc-1', 1);
  });

  it('vacío: «Aún no hay mensajes este mes en esta sede»', async () => {
    mocked.mockResolvedValue(page({ total: 0, items: [] }));
    render(<WhatsappMessagesDetail token="t" locationId="loc-1" locationName="Sede Altamira" />);
    expect(await screen.findByText('Aún no hay mensajes este mes en esta sede')).toBeInTheDocument();
  });

  it('error: escalón de sección con «Reintentar» que vuelve a cargar', async () => {
    mocked.mockRejectedValueOnce(new ApiError(500, 'x')).mockResolvedValue(page());
    const user = setupUser();
    render(<WhatsappMessagesDetail token="t" locationId="loc-1" locationName="Sede Altamira" />);
    expect(await screen.findByText('No pudimos cargar los mensajes de esta sede.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  });

  it('paginado: «Siguientes» pide la página 2', async () => {
    mocked.mockResolvedValue(page({ total: 45 }));
    const user = setupUser();
    render(<WhatsappMessagesDetail token="t" locationId="loc-1" locationName="Sede Altamira" />);
    expect(await screen.findByText('Página 1 de 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguientes' }));
    expect(mocked).toHaveBeenLastCalledWith('t', 'loc-1', 2);
    expect(await screen.findByText('Página 2 de 3')).toBeInTheDocument();
  });
});
