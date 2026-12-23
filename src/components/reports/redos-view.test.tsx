import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/client';
import { saveCsv } from '@/lib/files/save-csv';
import { regionalFormat } from '@/lib/format/regional-format';
import { useSedeFormat } from '@/lib/locations/use-sede-format';
import { downloadRedosCsv, getRedos, type RedosReport } from '@/lib/reports/redos-api';
import { RedosView } from './redos-view';

jest.mock('../../lib/reports/redos-api', () => ({ getRedos: jest.fn(), downloadRedosCsv: jest.fn() }));
jest.mock('../../lib/files/save-csv', () => ({ saveCsv: jest.fn() }));
jest.mock('../../lib/locations/use-sede-time-zone', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-time-zone'),
  useSedeTimeZone: jest.fn(() => ({ status: 'ready', timeZone: 'America/Caracas' })),
  sedeToday: () => '2026-10-24',
}));
jest.mock('../../lib/locations/use-sede-format', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-format'),
  useSedeFormat: jest.fn(),
}));
const mockedGet = jest.mocked(getRedos);
const mockedCsv = jest.mocked(downloadRedosCsv);
const fmt = regionalFormat({ locale: 'es-VE', hourCycle: 'h12' });

const figures = { done: 8, redone: 1, ratePercent: 12.5, waived: [{ currency: 'USD', amount: 100 }] };
const report: RedosReport = {
  from: '2026-10-01',
  to: '2026-10-24',
  filters: { locationId: null, locationName: null, professionalId: null, professionalName: null },
  options: {
    locations: [
      { id: 'l1', name: 'Sede principal', isActive: true },
      { id: 'l2', name: 'Sede Norte', isActive: false },
    ],
    professionals: [{ userId: 'u1', fullName: 'Dra. Uno' }],
  },
  byProfessional: [
    { professionalId: 'u1', professionalName: 'Dra. Uno', ...figures },
    { professionalId: null, professionalName: null, done: 2, redone: 0, ratePercent: 0, waived: [] },
  ],
  byProcedure: [{ catalogItemId: 'c1', code: 'RES-1', label: 'Resina', ...figures }],
  total: { ...figures, done: 10, ratePercent: 10 },
};

describe('RedosView (DX-217)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGet.mockReset().mockResolvedValue(report);
    mockedCsv.mockReset().mockResolvedValue('csv');
    jest.mocked(useSedeFormat).mockReturnValue({ status: 'ready', fmt });
  });

  it('por profesional original y por tratamiento: tasa y valor no cobrado; «Sin atribuir» y el total', async () => {
    render(<RedosView token="tok" />);
    const professionals = await screen.findByRole('table', { name: 'Por profesional' });
    const row = within(professionals).getByRole('row', { name: /Dra\. Uno/ });
    expect(row).toHaveTextContent(fmt.percent(12.5, 1));
    expect(row).toHaveTextContent('USD');
    expect(within(professionals).getByRole('row', { name: /Sin atribuir/ })).toHaveTextContent('—');
    const procedures = screen.getByRole('table', { name: 'Por tratamiento' });
    expect(within(procedures).getByRole('row', { name: /Resina RES-1/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Totales del período')).toHaveTextContent(fmt.percent(10, 1));
    expect(mockedGet).toHaveBeenCalledWith('tok', { from: '2026-10-01', to: '2026-10-24' });
  });

  it('filtra por sede y profesional, y el CSV lleva los mismos filtros', async () => {
    const user = userEvent.setup();
    render(<RedosView token="tok" />);
    await screen.findByRole('table', { name: 'Por profesional' });
    expect(screen.getByRole('option', { name: 'Sede Norte (desactivada)' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Sede'), 'l2');
    await user.selectOptions(screen.getByLabelText('Profesional del original'), 'u1');
    const filters = { from: '2026-10-01', to: '2026-10-24', locationId: 'l2', professionalId: 'u1' };
    await waitFor(() => expect(mockedGet).toHaveBeenLastCalledWith('tok', filters));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() =>
      expect(saveCsv).toHaveBeenCalledWith('csv', 'retratamientos-2026-10-01-2026-10-24.csv', { bom: true }),
    );
    expect(mockedCsv).toHaveBeenCalledWith('tok', filters);
  });

  it('sin nada rehecho muestra el vacío', async () => {
    mockedGet.mockResolvedValue({ ...report, total: { ...report.total, redone: 0 } });
    render(<RedosView token="tok" />);
    expect(await screen.findByText('Sin retratamientos en el periodo')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('un fallo se puede reintentar', async () => {
    mockedGet.mockRejectedValueOnce(new ApiError(500, 'x'));
    render(<RedosView token="tok" />);
    await userEvent.click(await screen.findByRole('button', { name: /reintentar/i }));
    expect(await screen.findByRole('table', { name: 'Por tratamiento' })).toBeInTheDocument();
  });

  it('un 403 dice quién lo ve', async () => {
    mockedGet.mockRejectedValue(new ApiError(403, 'x'));
    render(<RedosView token="tok" />);
    expect(await screen.findByText('Tu rol no tiene acceso a los retratamientos.')).toBeInTheDocument();
  });
});
