import axe from 'axe-core';
import { render, screen, waitFor, within } from '@testing-library/react';
import { SterilizationView } from './sterilization-view';
import { exportLoads, listLoads, listSterilizers } from '@/lib/sterilization/sterilization-api';
import { saveBlob } from '@/lib/files/save-blob';
import { setActiveLocationId } from '@/lib/locations/location-store';
import { clearSessionStore } from '@/lib/session/session-store';
import { tokenFor } from '@/lib/test/prescriptions';
import { setupUser } from '@/lib/test/user';
import { loadPage, makeLoad, makeSterilizer } from '@/lib/test/sterilization';

jest.mock('../../lib/locations/locations-api', () => {
  const { utcSede } = jest.requireActual('../../lib/test/sede-clock');
  return {
    listLocations: jest
      .fn()
      .mockResolvedValue([
        utcSede({ id: 'loc1', name: 'Sede Centro' }),
        utcSede({ id: 'loc2', name: 'Sede Altamira' }),
      ]),
  };
});
jest.mock('../../lib/sterilization/sterilization-api', () => ({
  ...jest.requireActual('../../lib/sterilization/sterilization-api'),
  listLoads: jest.fn(),
  listSterilizers: jest.fn(),
  exportLoads: jest.fn(),
}));
jest.mock('../../lib/files/save-blob', () => ({ saveBlob: jest.fn() }));

const mockedList = jest.mocked(listLoads);
const ASSISTANT = tokenFor('ASSISTANT', 'u-assistant');
const ADMIN = tokenFor('ADMIN', 'u-admin');
const TABLE = 'Libro de esterilización de la sede, lo más reciente primero';

describe('Inventario › Esterilización (DX-192)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearSessionStore();
    setActiveLocationId('loc1');
    jest.mocked(listSterilizers).mockResolvedValue([makeSterilizer()]);
  });

  it('el libro de la sede activa: los últimos 30 días, la carga con su etiqueta y su estado', async () => {
    mockedList.mockResolvedValue(
      loadPage([makeLoad(), makeLoad({ id: 'l124', code: 'S1-A1-124', loadNumber: 124, status: 'RELEASED' })]),
    );
    render(<SterilizationView token={ASSISTANT} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Esterilización' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: TABLE });
    const call = mockedList.mock.calls[0][1]!;
    expect(call).toMatchObject({ locationId: 'loc1', sterilizerId: null, status: null, page: 1, pageSize: 25 });
    expect(call.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(call.to!) - Date.parse(call.from!)).toBe(29 * 24 * 3600 * 1000);
    const [, quarantine, released] = within(table).getAllByRole('row');
    expect(quarantine).toHaveTextContent('S1-A1-125');
    expect(quarantine).toHaveTextContent('En cuarentena');
    expect(released).toHaveTextContent('Liberada');
    expect(screen.getByText('2 cargas')).toBeInTheDocument();
    // Solo ADMIN gestiona autoclaves y frecuencia.
    expect(screen.queryByRole('link', { name: 'Autoclaves y frecuencia' })).not.toBeInTheDocument();
  });

  it('filtros: autoclave y estado van a la API', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(loadPage([makeLoad()]));
    render(<SterilizationView token={ADMIN} />);
    await screen.findByRole('table', { name: TABLE });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Autoclave' })).toBeEnabled());
    await user.selectOptions(screen.getByRole('combobox', { name: 'Autoclave' }), 'st1');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), 'RELEASED');
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith(
        ADMIN,
        expect.objectContaining({ sterilizerId: 'st1', status: 'RELEASED' }),
      ),
    );
    expect(screen.getByRole('link', { name: 'Autoclaves y frecuencia' })).toHaveAttribute(
      'href',
      '/settings/esterilizacion',
    );
  });

  it('vacío: «Aún no hay cargas registradas» y «Registrar la primera» abre «Nueva carga»', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(loadPage([]));
    render(<SterilizationView token={ASSISTANT} />);
    expect(await screen.findByText('Aún no hay cargas registradas')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar la primera' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Registrar la primera' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nueva carga' });
    expect(within(dialog).getByRole('combobox', { name: 'Autoclave' })).toHaveValue('st1');
    expect(within(dialog).getByText('Será la carga 126 (etiqueta S1-A1-126).')).toBeInTheDocument();
  });

  it('error de carga con «Reintentar» (escalón 1)', async () => {
    const user = setupUser();
    mockedList.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(loadPage([makeLoad()]));
    render(<SterilizationView token={ASSISTANT} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar el libro de esterilización.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('table', { name: TABLE })).toBeInTheDocument();
  });

  it('avisa cuando la sede pasa la frecuencia mínima del biológico', async () => {
    mockedList.mockResolvedValue(
      loadPage(
        [makeLoad()],
        [
          {
            locationId: 'loc1',
            locationName: 'Sede Centro',
            overdue: true,
            lastNegativeAt: null,
            daysWithoutNegative: 9,
            maxDays: 7,
          },
        ],
      ),
    );
    render(<SterilizationView token={ASSISTANT} />);
    await screen.findByRole('table', { name: TABLE });
    expect(screen.getByText('Toca un indicador biológico')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Sede Centro: 9 días sin un indicador biológico negativo (la clínica pide uno cada 7 días como mínimo).',
      ),
    ).toBeInTheDocument();
  });

  it('exporta el período en CSV y en PDF con el nombre que da la API', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(loadPage([makeLoad()]));
    const blob = new Blob(['x']);
    jest.mocked(exportLoads).mockResolvedValue({ blob, fileName: 'libro-esterilizacion-2026-11-15-2026-12-14.pdf' });
    render(<SterilizationView token={ASSISTANT} />);
    await screen.findByRole('table', { name: TABLE });
    await user.click(screen.getByRole('button', { name: 'Exportar PDF' }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'libro-esterilizacion-2026-11-15-2026-12-14.pdf'));
    const [, format, filters] = jest.mocked(exportLoads).mock.calls[0];
    expect(format).toBe('pdf');
    expect(filters).toMatchObject({ locationId: 'loc1', sterilizerId: null });
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() => expect(jest.mocked(exportLoads).mock.calls[1][1]).toBe('csv'));
  });

  it('axe estructural sin fallos graves en el libro', async () => {
    mockedList.mockResolvedValue(loadPage([makeLoad()]));
    const { container } = render(<SterilizationView token={ADMIN} />);
    await screen.findByRole('table', { name: TABLE });
    const results = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(
      results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([]);
  });
});
