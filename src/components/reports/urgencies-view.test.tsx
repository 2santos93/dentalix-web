import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UrgenciesView } from './urgencies-view';
import { getUrgencies } from '@/lib/reports/urgencies-api';
import { ApiError } from '@/lib/api/client';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { urgenciesFixture as report, urgencyFiguresFixture as figures } from '@/lib/test/urgencies';
import { regionalFormat } from '@/lib/format/regional-format';
import { useSedeFormat } from '@/lib/locations/use-sede-format';

let search = new URLSearchParams('tab=urgencias');
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/reportes',
  useSearchParams: () => search,
}));
jest.mock('../../lib/reports/urgencies-api', () => ({ getUrgencies: jest.fn() }));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/locations/use-sede-time-zone', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-time-zone'),
  useSedeTimeZone: jest.fn(() => ({ status: 'ready', timeZone: 'America/Caracas' })),
  sedeToday: () => '2026-11-11',
}));
jest.mock('../../lib/locations/use-sede-format', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-format'),
  useSedeFormat: jest.fn(),
}));

const mockedGet = jest.mocked(getUrgencies);
const text = async (id: string) => ((await screen.findByTestId(id)).textContent ?? '').replace(/\s/g, ' ');
const none = report().byLocation[1];

describe('UrgenciesView (DX-471-bis)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    search = new URLSearchParams('tab=urgencias');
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
    mockedGet.mockResolvedValue(report());
  });

  it('pide el mes en curso y pinta atendidas, plan y huecos', async () => {
    render(<UrgenciesView token="t" />);
    expect(await text('urgencies-attended')).toBe('Atendidas8');
    expect(mockedGet).toHaveBeenCalledWith('t', { from: '2026-11-01', to: '2026-11-30' });
    expect(await text('urgencies-without-appointment')).toMatch(/^Sin cita5/);
    expect(await text('urgencies-with-appointment')).toMatch(/^Con cita3/);
    expect(await text('urgencies-plan-rate')).toMatch(/50 ?%3 de 6 con los 30 días cumplidos$/);
    expect(await text('urgencies-plan-open')).toBe('Aún en plazo21 ya tiene plan');
    expect(await text('urgencies-slots-used')).toMatch(/^Usados6 · 60 ?%1 con una cita de otro tipo$/);
    expect(await text('urgencies-slots-released')).toMatch(/^Liberados3 · 30 ?%2 los ocupó otra cita$/);
    expect(await text('urgencies-slots-lost')).toMatch(/^Perdidos1 · 10 ?%/);
    expect(await text('urgencies-slots-pending')).toBe('4 huecos aún no han terminado y no cuentan.');
  });

  it('las señales, con su nombre, en el orden de la API y sobre las que tienen alguna', async () => {
    render(<UrgenciesView token="t" />);
    const chart = await screen.findByRole('figure', { name: 'Señales más frecuentes' });
    const bars = within(chart).getAllByTestId('ranked-bar').map((b) => (b.textContent ?? '').replace(/\s/g, ' '));
    expect(bars[0]).toMatch(/^Dolor: 4 · 80 ?%$/);
    expect(bars[1]).toMatch(/^Inflamación: 2 · 40 ?%$/);
    expect(chart).toHaveTextContent('Sobre 5 urgencias con señales anotadas');
  });

  it('sin plazos cumplidos, señales ni huecos terminados lo dice, sin 0 % inventados', async () => {
    mockedGet.mockResolvedValue(
      report({
        totals: {
          ...figures,
          withSignals: 0,
          plan: { closed: 0, presented: 0, rate: null, open: 8, openPresented: 0 },
          slots: { ...none.slots, pending: 1 },
        },
        signals: [],
      }),
    );
    render(<UrgenciesView token="t" />);
    expect(await text('urgencies-plan-rate')).toBe('Con plan presentado—Ninguna ha cumplido los 30 días');
    expect(screen.getByText(/Ninguna urgencia tiene señales anotadas/)).toBeInTheDocument();
    expect(screen.getByText('Ningún hueco reservado ha terminado en este período.')).toBeInTheDocument();
    expect(await text('urgencies-slots-pending')).toBe('1 hueco aún no ha terminado y no cuenta.');
  });

  it('tabla por sede; con una sola sede sobra', async () => {
    const { unmount } = render(<UrgenciesView token="t" />);
    const table = await screen.findByRole('table', { name: 'Urgencias por sede' });
    expect(within(table).getByText('Sede Centro')).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /Sede Este/ })).toHaveTextContent('—');
    unmount();
    mockedGet.mockResolvedValue(report({ byLocation: report().byLocation.slice(0, 1) }));
    render(<UrgenciesView token="t" />);
    await screen.findByTestId('urgencies-attended');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('los filtros van en la URL conservando la pestaña, también con el teclado', async () => {
    search = new URLSearchParams('tab=urgencias&mes=2026-10&sede=loc-2');
    render(<UrgenciesView token="t" />);
    await screen.findByTestId('urgencies-attended');
    expect(mockedGet).toHaveBeenCalledWith('t', { from: '2026-10-01', to: '2026-10-31', locationId: 'loc-2' });
    await screen.findByRole('option', { name: 'Sede Centro' });
    await userEvent.tab();
    expect(screen.getByLabelText('Mes')).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByLabelText('Sede')).toHaveFocus();
    await userEvent.selectOptions(screen.getByLabelText('Sede'), '');
    expect(replace).toHaveBeenLastCalledWith('/reportes?tab=urgencias&mes=2026-10', { scroll: false });
  });

  it('vacío, carga, sedes restringidas, error con reintento y 403', async () => {
    mockedGet.mockReturnValueOnce(new Promise(() => undefined));
    const loading = render(<UrgenciesView token="t" />);
    expect(screen.getByRole('status', { name: 'Cargando el informe de urgencias' })).toBeInTheDocument();
    loading.unmount();

    mockedGet.mockResolvedValueOnce(
      report({ restrictedToLocations: true, totals: none, signals: [], byLocation: [none] }),
    );
    const empty = render(<UrgenciesView token="t" />);
    expect(await screen.findByText('Sin urgencias ni huecos reservados en este mes')).toBeInTheDocument();
    expect(screen.getByTestId('urgencies-restricted')).toHaveTextContent('Solo incluye tus sedes.');
    empty.unmount();

    mockedGet.mockRejectedValueOnce(new Error('boom'));
    const failed = render(<UrgenciesView token="t" />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar el informe de urgencias.');
    await userEvent.click(within(alert).getByRole('button'));
    expect(await screen.findByTestId('urgencies-attended')).toBeInTheDocument();
    failed.unmount();

    mockedGet.mockRejectedValueOnce(new ApiError(403, 'Prohibido'));
    const denied = render(<UrgenciesView token="t" />);
    expect(await screen.findByText('Tu rol no tiene acceso al informe de urgencias.')).toBeInTheDocument();
    denied.unmount();

    // Con una sede en el filtro, el 403 es de la sede: la pestaña sigue en pie.
    search = new URLSearchParams('tab=urgencias&sede=ajena');
    mockedGet.mockRejectedValueOnce(new ApiError(403, 'No tienes acceso a esta sede.'));
    render(<UrgenciesView token="t" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes acceso a esta sede.');
    expect(screen.getByLabelText('Sede')).toBeInTheDocument();
  });
});
