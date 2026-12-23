import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecallFunnelView } from './recall-funnel-view';
import { downloadRecallFunnelCsv, getRecallFunnel } from '@/lib/recall/recall-funnel-api';
import { listRecallTypes } from '@/lib/recall/recall-api';
import { ApiError } from '@/lib/api/client';
import { saveCsv } from '@/lib/files/save-csv';
import { listLocations } from '@/lib/locations/locations-api';
import { listStaff } from '@/lib/appointments/staff-api';
import { clinicLocation } from '@/lib/test/locations';
import { recallFunnelFixture as report, recallFunnelMetrics as metrics } from '@/lib/test/recall-funnel';
import { regionalFormat } from '@/lib/format/regional-format';
import { useSedeFormat } from '@/lib/locations/use-sede-format';

let search = new URLSearchParams('tab=recall');
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/reportes',
  useSearchParams: () => search,
}));
jest.mock('../../lib/recall/recall-funnel-api', () => ({
  ...jest.requireActual('../../lib/recall/recall-funnel-api'),
  getRecallFunnel: jest.fn(),
  downloadRecallFunnelCsv: jest.fn(),
}));
jest.mock('../../lib/recall/recall-api', () => ({
  ...jest.requireActual('../../lib/recall/recall-api'),
  listRecallTypes: jest.fn(),
}));
jest.mock('../../lib/files/save-csv', () => ({ saveCsv: jest.fn() }));
jest.mock('../errors/notify', () => ({ notifyError: jest.fn() }));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/appointments/staff-api', () => ({ listStaff: jest.fn() }));
jest.mock('../../lib/locations/use-sede-time-zone', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-time-zone'),
  useSedeTimeZone: jest.fn(() => ({ status: 'ready', timeZone: 'America/Caracas' })),
  sedeToday: () => '2026-11-11',
}));
jest.mock('../../lib/locations/use-sede-format', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-format'),
  useSedeFormat: jest.fn(),
}));

const mockedGet = jest.mocked(getRecallFunnel);
const mockedCsv = jest.mocked(downloadRecallFunnelCsv);
const text = async (id: string) => ((await screen.findByTestId(id)).textContent ?? '').replace(/\s/g, ' ');

describe('RecallFunnelView (DX-391)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    search = new URLSearchParams('tab=recall');
    jest.mocked(useSedeFormat).mockReturnValue({
      status: 'ready',
      fmt: regionalFormat({ locale: 'es-VE', hourCycle: 'h12' }),
    } as ReturnType<typeof useSedeFormat>);
    jest
      .mocked(listLocations)
      .mockResolvedValue([
        clinicLocation({ id: 'loc-1', name: 'Sede Centro' }),
        clinicLocation({ id: 'loc-2', name: 'Sede Este' }),
      ]);
    jest.mocked(listRecallTypes).mockResolvedValue([
      { id: 't-1', name: 'Limpieza', active: true },
      { id: 't-2', name: 'Control', active: false },
    ] as Awaited<ReturnType<typeof listRecallTypes>>);
    jest
      .mocked(listStaff)
      .mockResolvedValue([{ userId: 'p-1', fullName: 'Lina Muela', role: 'DENTIST', locationIds: null }]);
    mockedGet.mockResolvedValue(report());
  });

  it('pide el mes en curso y pinta las cuatro etapas, la prerreserva y lo que falta para la meta', async () => {
    render(<RecallFunnelView token="t" />);
    expect(await text('recall-funnel-due')).toBe('Vencidos10');
    expect(mockedGet).toHaveBeenCalledWith('t', { from: '2026-11-01', to: '2026-11-30' });
    expect(await text('recall-funnel-contacted')).toMatch(/^Contactados880 ?%$/);
    expect(await text('recall-funnel-booked')).toMatch(/^Reservados660 ?%$/);
    expect(await text('recall-funnel-attended')).toMatch(/^Atendidos440 ?%$/);
    expect(await text('recall-funnel-goal')).toMatch(/^Meta de reservados: 70 ?%\. Falta 1 reserva\.$/);
    expect(screen.getByTestId('recall-funnel-goal-mark')).toHaveStyle({ left: '70%' });
    expect(await text('recall-funnel-prebooking')).toMatch(/20 ?%2 con la cita hecha antes de vencer/);
    expect(await text('recall-funnel-without-contact')).toContain('1');
  });

  it('meta cumplida; una tasa que se pinta como la meta sin llegar a ella no la cumple', async () => {
    mockedGet.mockResolvedValue(report({ bookingGoalPercent: 60 }));
    const { unmount } = render(<RecallFunnelView token="t" />);
    expect(await text('recall-funnel-goal')).toMatch(/60 ?%\. Cumplida\.$/);
    unmount();
    mockedGet.mockResolvedValue(report({ totals: { ...metrics, due: 5000, booked: 3498, bookingRate: 3498 / 5000 } }));
    render(<RecallFunnelView token="t" />);
    expect(await text('recall-funnel-goal')).toMatch(/70 ?%\. Faltan 2 reservas\.$/);
  });

  it('sin meta: lo dice según haya sede elegida y enlaza a Ajustes', async () => {
    mockedGet.mockResolvedValue(report({ bookingGoalPercent: null }));
    const { unmount } = render(<RecallFunnelView token="t" />);
    expect(await text('recall-funnel-goal')).toContain('No hay una meta de reservados común a todas las sedes.');
    expect(screen.queryByTestId('recall-funnel-goal-mark')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Configurar la meta' })).toHaveAttribute('href', '/settings/recall');
    unmount();
    search = new URLSearchParams('tab=recall&sede=loc-1');
    render(<RecallFunnelView token="t" />);
    expect(await text('recall-funnel-goal')).toContain('Esta sede no tiene meta de reservados.');
  });

  it('tablas por tipo y por profesional; sin visita anterior se dice', async () => {
    render(<RecallFunnelView token="t" />);
    const byType = await screen.findByRole('table', { name: 'Embudo por tipo de recall' });
    expect(within(byType).getByText('Limpieza')).toBeInTheDocument();
    const byProvider = screen.getByRole('table', { name: 'Embudo por profesional' });
    expect(within(byProvider).getByText('Lina Muela')).toBeInTheDocument();
    expect(within(byProvider).getByText('Sin visita anterior')).toBeInTheDocument();
  });

  it('los filtros van en la URL conservando la pestaña, y el CSV usa los mismos', async () => {
    mockedCsv.mockResolvedValue('a,b');
    search = new URLSearchParams('tab=recall&mes=2026-10&sede=loc-2&tipo=t-1&profesional=p-1');
    render(<RecallFunnelView token="t" />);
    await screen.findByTestId('recall-funnel-due');
    const filters = { from: '2026-10-01', to: '2026-10-31', locationId: 'loc-2', typeId: 't-1', providerId: 'p-1' };
    expect(mockedGet).toHaveBeenCalledWith('t', filters);
    await userEvent.click(screen.getByRole('button', { name: 'Descargar CSV' }));
    await waitFor(() => expect(mockedCsv).toHaveBeenCalledWith('t', filters));
    expect(saveCsv).toHaveBeenCalledWith('a,b', 'recall-2026-10-01-2026-10-31.csv', { bom: true });
    const type = screen.getByLabelText('Tipo de recall');
    expect(within(type).getByText('Control (desactivado)')).toBeInTheDocument();
    await userEvent.selectOptions(type, 't-2');
    expect(replace).toHaveBeenLastCalledWith('/reportes?tab=recall&mes=2026-10&sede=loc-2&tipo=t-2&profesional=p-1', {
      scroll: false,
    });
  });

  it('vacío, carga, sedes restringidas, error con reintento y 403', async () => {
    mockedGet.mockReturnValueOnce(new Promise(() => undefined));
    const loading = render(<RecallFunnelView token="t" />);
    expect(screen.getByRole('status', { name: 'Cargando el embudo de recall' })).toBeInTheDocument();
    loading.unmount();

    mockedGet.mockResolvedValueOnce(
      report({ restrictedToLocations: true, totals: { ...metrics, due: 0 }, byType: [], byProvider: [] }),
    );
    const empty = render(<RecallFunnelView token="t" />);
    expect(await screen.findByText('Ningún control venció en este mes')).toBeInTheDocument();
    expect(screen.getByTestId('recall-funnel-restricted')).toHaveTextContent('Solo incluye tus sedes.');
    empty.unmount();

    mockedGet.mockRejectedValueOnce(new Error('boom'));
    const failed = render(<RecallFunnelView token="t" />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar el embudo de recall.');
    await userEvent.click(within(alert).getByRole('button'));
    expect(await screen.findByTestId('recall-funnel-due')).toBeInTheDocument();
    failed.unmount();

    mockedGet.mockRejectedValueOnce(new ApiError(403, 'Prohibido'));
    render(<RecallFunnelView token="t" />);
    expect(await screen.findByText('Tu rol no tiene acceso al embudo de recall.')).toBeInTheDocument();
  });
});
