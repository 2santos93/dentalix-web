import { render, screen, waitFor, within } from '@testing-library/react';
import { useAuthStore } from '@/lib/auth/auth-store';
import { tokenFor } from '@/lib/test/prescriptions';
import { PerioTab } from './perio-tab';
import { getPerioExam, listPerioExams } from '@/lib/perio/perio-api';
import { ApiError } from '@/lib/api/client';
import { setupUser } from '@/lib/test/user';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { regionalFormat } from '@/lib/format/regional-format';

// DX-573: el bloque «Diagnóstico» tiene su propia prueba.
jest.mock('./perio-diagnosis-section', () => ({ PerioDiagnosisSection: () => <p>Bloque de diagnóstico</p> }));

jest.mock('../../lib/perio/perio-api', () => ({
  ...jest.requireActual('../../lib/perio/perio-api'),
  listPerioExams: jest.fn(),
  getPerioExam: jest.fn(),
  getPerioSettings: jest.fn(() => Promise.resolve({ pdAlertMm: 4, pdSevereMm: 6 })),
}));

// DX-354b: la sede de la suite es de-DE, y los días de los exámenes salen con su formato («04.10.2026»).
const DE = regionalFormat({ locale: 'de-DE', hourCycle: 'h23' });
// DX-403: el editor lee los ausentes del odontograma; aquí, ninguno.
jest.mock('../../lib/perio/absent-teeth', () => ({
  ...jest.requireActual('../../lib/perio/absent-teeth'),
  loadAbsentTeeth: jest.fn(() => Promise.resolve(new Set())),
}));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;

const mockedList = listPerioExams as jest.MockedFunction<typeof listPerioExams>;
const mockedGet = getPerioExam as jest.MockedFunction<typeof getPerioExam>;

function summary(id: string, examDate: string, status: 'DRAFT' | 'FINAL', bop: number) {
  return {
    id,
    tenantId: 't1',
    patientId: 'p1',
    providerId: 'u1',
    providerName: 'Dra. Laura Gómez',
    examDate,
    notes: null,
    status,
    finalizedAt: status === 'FINAL' ? '2026-10-01T15:00:00.000Z' : null,
    createdAt: '2026-10-01T15:00:00.000Z',
    updatedAt: '2026-10-01T15:00:00.000Z',
    indices: {
      sitesExamined: 120,
      bopPercent: bop,
      plaquePercent: 12.5,
      sites4mmOrMore: 18,
      sites6mmOrMore: 4,
      sitesAlertOrMore: 18,
      sitesSevereOrMore: 4,
    },
  };
}

describe('PerioTab', () => {
  beforeEach(() => {
    mockedList.mockReset();
    mockedGet.mockReset();
    mockedLocations.mockReset().mockResolvedValue([clinicLocation({ locale: 'de-DE', hourCycle: 'h23' })]);
  });

  it('carga con esqueleto', () => {
    mockedList.mockReturnValue(new Promise(() => {}));
    render(<PerioTab token="tok" patientId="p1" />);
    expect(
      screen.getByRole('status', { name: /cargando exámenes periodontales/i }),
    ).toBeInTheDocument();
  });

  it('estado vacío que enseña qué hacer', async () => {
    mockedList.mockResolvedValue([]);
    render(<PerioTab token="tok" patientId="p1" />);
    expect(
      await screen.findByText('Este paciente no tiene exámenes periodontales.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /nuevo examen/i })).toBeInTheDocument();
  });

  it('error con reintento', async () => {
    const user = setupUser();
    mockedList.mockRejectedValueOnce(new ApiError(500, 'Se cayó'));
    mockedList.mockResolvedValueOnce([]);
    render(<PerioTab token="tok" patientId="p1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar los exámenes periodontales.');
    expect(screen.queryByText(/Se cayó/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reintentar/i }));
    expect(
      await screen.findByText('Este paciente no tiene exámenes periodontales.'),
    ).toBeInTheDocument();
  });

  it('lista el histórico con fecha, profesional, estado, BOP%, placa% y ≥4/≥6', async () => {
    mockedList.mockResolvedValue([
      summary('e2', '2026-10-04', 'DRAFT', 10),
      summary('e1', '2026-04-15', 'FINAL', 62.5),
    ]);
    render(<PerioTab token="tok" patientId="p1" />);
    const table = await screen.findByRole('table', { name: /histórico/i });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    await waitFor(() => expect(rows[1]).toHaveTextContent(DE.civilDate('2026-10-04')));
    expect(rows[1]).toHaveTextContent('Borrador');
    expect(rows[2]).toHaveTextContent(DE.civilDate('2026-04-15'));
    expect(rows[2]).toHaveTextContent('Dra. Laura Gómez');
    expect(rows[2]).toHaveTextContent('Finalizado');
    expect(await within(rows[2]).findByText('62,5 %')).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('12,5 %');
    expect(rows[2]).toHaveTextContent('18 / 4');
  });

  it('DX-354b (M1): sin formato de la sede el nombre accesible de «Abrir» no lleva «—»', async () => {
    mockedLocations.mockResolvedValue([clinicLocation({ locale: null, hourCycle: null })]);
    mockedList.mockResolvedValue([summary('e1', '2026-04-15', 'FINAL', 62.5)]);
    render(<PerioTab token="tok" patientId="p1" />);
    const table = await screen.findByRole('table', { name: /histórico/i });
    expect(await within(table).findByRole('button', { name: 'Abrir examen' })).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: /—/ })).not.toBeInTheDocument();
  });

  it('perio percent en-US 12.5% and de-DE 12,5 %: con una sede en-US, «12.5%»', async () => {
    mockedLocations.mockResolvedValue([clinicLocation({ locale: 'en-US', hourCycle: 'h12' })]);
    mockedList.mockResolvedValue([summary('e1', '2026-04-15', 'FINAL', 62.5)]);
    render(<PerioTab token="tok" patientId="p1" />);
    const table = await screen.findByRole('table', { name: /histórico/i });
    const row = within(table).getAllByRole('row')[1];
    expect(await within(row).findByText('62.5%')).toBeInTheDocument();
    expect(row).toHaveTextContent('12.5%');
    // DX-354b: el día del examen con el formato de la sede (en-US: mes primero).
    expect(row).toHaveTextContent(regionalFormat({ locale: 'en-US', hourCycle: 'h12' }).civilDate('2026-04-15'));
  });

  it('«Configurar sede» abre la sede sin formato o sin reloj, no la lista', async () => {
    useAuthStore.setState({ accessToken: tokenFor('ADMIN') });
    try {
      mockedLocations.mockResolvedValue([clinicLocation({ id: 'sede-sin-reloj', locale: 'en-US', hourCycle: null })]);
      mockedList.mockResolvedValue([summary('e1', '2026-04-15', 'FINAL', 62.5)]);
      render(<PerioTab token="tok" patientId="p1" />);
      expect(await screen.findByRole('link', { name: 'Configurar sede' })).toHaveAttribute(
        'href',
        '/settings/sedes?sede=sede-sin-reloj',
      );
    } finally {
      useAuthStore.setState({ accessToken: null });
    }
  });

  it('sin formato de la sede: porcentajes «—» y el aviso', async () => {
    mockedLocations.mockResolvedValue([clinicLocation({ locale: null, hourCycle: null })]);
    mockedList.mockResolvedValue([summary('e1', '2026-04-15', 'FINAL', 62.5)]);
    render(<PerioTab token="tok" patientId="p1" />);
    expect(
      await screen.findByText(/No se pudo saber el formato regional o el reloj de la sede/),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: /histórico/i });
    const row = within(table).getAllByRole('row')[1];
    expect(row).not.toHaveTextContent('%');
    expect(row).toHaveTextContent('—');
  });

  it('compara con el FINAL anterior, saltando borradores intermedios', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([
      summary('e3', '2026-10-10', 'DRAFT', 10),
      summary('e2', '2026-09-01', 'DRAFT', 20),
      summary('e1', '2026-04-15', 'FINAL', 62.5),
    ]);
    mockedGet.mockImplementation((_t, _p, id) =>
      Promise.resolve({ ...summary(id, '2026-10-10', 'DRAFT', 10), sites: [], teeth: [], thresholds: { pdAlertMm: 4, pdSevereMm: 6 } }),
    );
    render(<PerioTab token="tok" patientId="p1" />);
    const table = await screen.findByRole('table', { name: /histórico/i });
    await user.click(await within(table).findByRole('button', { name: `Abrir examen del ${DE.civilDate('2026-10-10')}` }));
    expect(
      await screen.findByRole('checkbox', {
        name: `Comparar con el examen anterior (${DE.civilDate('2026-04-15')})`,
      }),
    ).toBeInTheDocument();
  });

  it('«Abrir» muestra el editor del examen', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([summary('e1', '2026-04-15', 'FINAL', 62.5)]);
    mockedGet.mockReturnValue(new Promise(() => {}));
    render(<PerioTab token="tok" patientId="p1" />);
    const table = await screen.findByRole('table', { name: /histórico/i });
    await user.click(
      await within(table).findByRole('button', {
        name: `Abrir examen del ${DE.civilDate('2026-04-15')}`,
      }),
    );
    expect(mockedGet).toHaveBeenCalledWith('tok', 'p1', 'e1');
    expect(screen.getByRole('button', { name: /volver al histórico/i })).toBeInTheDocument();
  });

  it('DX-066: los umbrales de la clínica en la cabecera; «Cambiar umbrales» solo para ADMIN', async () => {
    mockedList.mockResolvedValue([summary('e1', '2026-04-15', 'FINAL', 62.5)]);
    const { unmount } = render(<PerioTab token={tokenFor('ADMIN')} patientId="p1" />);
    expect(await screen.findByText('Umbrales de la clínica: alerta ≥ 4 mm · severo ≥ 6 mm.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cambiar umbrales' })).toHaveAttribute('href', '/settings/periodontograma');
    expect(screen.getByRole('columnheader', { name: 'Sitios ≥4 / ≥6 mm' })).toBeInTheDocument();
    unmount();
    render(<PerioTab token={tokenFor('DENTIST')} patientId="p1" />);
    expect(await screen.findByText(/Umbrales de la clínica/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cambiar umbrales' })).not.toBeInTheDocument();
  });

  it('DX-066: «Comparar exámenes» pide al menos dos FINAL', async () => {
    mockedList.mockResolvedValue([
      summary('e2', '2026-10-01', 'DRAFT', 10),
      summary('e1', '2026-04-15', 'FINAL', 62.5),
    ]);
    render(<PerioTab token="tok" patientId="p1" />);
    expect(await screen.findByRole('button', { name: /Comparar exámenes/ })).toBeDisabled();
    expect(screen.getByText('Para comparar hacen falta al menos dos exámenes finalizados.')).toBeInTheDocument();
  });
});
