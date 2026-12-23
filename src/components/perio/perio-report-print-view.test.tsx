import { render, screen, within } from '@testing-library/react';
import { PerioReportPrintView } from './perio-report-print-view';
import { getPerioExam, listPerioExams, type PerioExamDetail } from '@/lib/perio/perio-api';
import { getPerioDiagnosis, type PerioDiagnosis } from '@/lib/perio/perio-diagnosis-api';
import { getPatient } from '@/lib/patients/patients-api';
import { fetchClinicName } from '@/lib/clinic-branding';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { ApiError } from '@/lib/api/client';

jest.mock('../../lib/perio/perio-api', () => ({
  ...jest.requireActual('../../lib/perio/perio-api'),
  getPerioExam: jest.fn(),
  listPerioExams: jest.fn(),
}));
jest.mock('../../lib/perio/perio-diagnosis-api', () => ({ getPerioDiagnosis: jest.fn() }));
jest.mock('../../lib/patients/patients-api', () => ({
  ...jest.requireActual('../../lib/patients/patients-api'),
  getPatient: jest.fn(),
}));
jest.mock('../../lib/clinic-branding', () => ({ fetchClinicName: jest.fn() }));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));

const mockedGet = getPerioExam as jest.MockedFunction<typeof getPerioExam>;
const mockedList = listPerioExams as jest.MockedFunction<typeof listPerioExams>;
const mockedDiagnosis = getPerioDiagnosis as jest.MockedFunction<typeof getPerioDiagnosis>;
const mockedPatient = getPatient as jest.MockedFunction<typeof getPatient>;
const mockedClinic = fetchClinicName as jest.MockedFunction<typeof fetchClinicName>;
const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;

const INDICES = {
  sitesExamined: 168,
  bopPercent: 12,
  plaquePercent: 20,
  sites4mmOrMore: 6,
  sites6mmOrMore: 1,
  sitesAlertOrMore: 6,
  sitesSevereOrMore: 1,
};

function site(toothFdi: number, probingMm: number, bleeding = false) {
  return {
    toothFdi,
    site: 'B' as const,
    probingMm,
    recessionMm: null,
    calMm: probingMm,
    furcation: null,
    bleeding,
    suppuration: false,
    plaque: false,
    calculus: false,
  };
}

function exam(id: string, examDate: string, overrides: Partial<PerioExamDetail> = {}): PerioExamDetail {
  return {
    id,
    tenantId: 't1',
    patientId: 'p1',
    providerId: 'u1',
    providerName: 'Dra. María Rondón',
    examDate,
    notes: 'nota clínica interna',
    status: 'FINAL',
    finalizedAt: `${examDate}T15:00:00.000Z`,
    createdAt: `${examDate}T15:00:00.000Z`,
    updatedAt: `${examDate}T15:00:00.000Z`,
    indices: INDICES,
    thresholds: { pdAlertMm: 4, pdSevereMm: 6 },
    sites: [],
    teeth: [],
    ...overrides,
  };
}

describe('PerioReportPrintView (DX-066)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedLocations.mockResolvedValue([clinicLocation({ locale: 'es-VE', hourCycle: 'h12' })]);
    mockedPatient.mockResolvedValue({ firstName: 'Ana', lastName: 'Pérez' } as never);
    mockedClinic.mockResolvedValue('Clínica Dental Caracas');
    mockedDiagnosis.mockResolvedValue({ current: null } as PerioDiagnosis);
  });

  it('semáforo por sextante y comparación con el FINAL anterior, sin notas clínicas', async () => {
    const now = exam('e2', '2026-09-01', {
      sites: [site(16, 7), site(11, 2), site(26, 4), site(46, 3), site(31, 2), site(36, 3)],
      indices: { ...INDICES, bopPercent: 12, sitesAlertOrMore: 2, sitesSevereOrMore: 1 },
    });
    const before = exam('e1', '2026-03-01', {
      sites: [site(16, 5), site(11, 2), site(26, 6), site(46, 3), site(31, 2), site(36, 3)],
      indices: { ...INDICES, bopPercent: 30, sitesAlertOrMore: 2, sitesSevereOrMore: 1 },
    });
    mockedList.mockResolvedValue([
      { ...exam('d', '2026-10-01'), status: 'DRAFT' },
      now,
      { ...exam('x', '2026-05-01'), status: 'DRAFT' },
      before,
    ]);
    mockedGet.mockImplementation((_t, _p, id) => Promise.resolve(id === 'e2' ? now : before));
    render(<PerioReportPrintView token="tok" patientId="p1" examId="e2" />);

    expect(await screen.findByRole('heading', { name: 'Informe de tus encías' })).toBeInTheDocument();
    expect(screen.getByText('Clínica Dental Caracas')).toBeInTheDocument();
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument();
    expect(mockedGet).toHaveBeenCalledWith('tok', 'p1', 'e1');
    expect(screen.queryByText('nota clínica interna')).not.toBeInTheDocument();

    const upper = screen.getByRole('list', { name: 'Dientes de arriba' });
    expect(within(upper).getByRole('listitem', { name: /Arriba, lado derecho: Necesita tratamiento\. Peor que antes/ })).toHaveAttribute('data-status', 'treat');
    expect(within(upper).getByRole('listitem', { name: /Arriba, lado izquierdo: Vigilar\. Mejor que antes/ })).toBeInTheDocument();
    expect(within(upper).getByRole('listitem', { name: /Arriba, dientes de delante: Bien\. Igual que antes/ })).toBeInTheDocument();
    expect(screen.getByText(/Hay zonas con bolsas profundas/)).toBeInTheDocument();
    const bleeding = screen.getByRole('row', { name: /Encía que sangra/ });
    expect(within(bleeding).getByText('Mejor que antes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir' })).toBeEnabled();
  });

  it('primer examen: sin comparación y lo dice', async () => {
    const only = exam('e1', '2026-03-01', { sites: [site(11, 2)] });
    mockedList.mockResolvedValue([only]);
    mockedGet.mockResolvedValue(only);
    render(<PerioReportPrintView token="tok" patientId="p1" examId="e1" />);
    expect(await screen.findByText(/Es tu primer examen/)).toBeInTheDocument();
    expect(mockedGet).toHaveBeenCalledTimes(1);
  });

  it('DX-573: cuenta el diagnóstico confirmado en lenguaje llano; sin confirmar no dice nada', async () => {
    const only = exam('e1', '2026-03-01', { sites: [site(11, 2)] });
    mockedList.mockResolvedValue([only]);
    mockedGet.mockResolvedValue(only);
    const { unmount } = render(<PerioReportPrintView token="tok" patientId="p1" examId="e1" />);
    await screen.findByText(/Es tu primer examen/);
    expect(screen.queryByRole('heading', { name: 'Tu diagnóstico' })).not.toBeInTheDocument();
    unmount();
    mockedDiagnosis.mockResolvedValue({
      current: { condition: 'PERIODONTITIS', stage: 'II', extent: 'LOCALIZED', grade: 'B' },
    } as PerioDiagnosis);
    render(<PerioReportPrintView token="tok" patientId="p1" examId="e1" />);
    expect(await screen.findByRole('heading', { name: 'Tu diagnóstico' })).toBeInTheDocument();
    expect(screen.getByText(/y es moderada\. Avanza a un ritmo moderado\./)).toBeInTheDocument();
    // El examen de hoy está bien, pero no se le dice que está sano.
    expect(screen.queryByText(/Tus encías están sanas/)).not.toBeInTheDocument();
    expect(screen.getByText(/En este examen no hay bolsas/)).toBeInTheDocument();
    expect(screen.getByText('(Periodontitis estadio II, localizada, grado B)')).toBeInTheDocument();
  });

  it('un borrador no se imprime', async () => {
    const draft = exam('e1', '2026-03-01', { status: 'DRAFT', finalizedAt: null });
    mockedList.mockResolvedValue([draft]);
    mockedGet.mockResolvedValue(draft);
    render(<PerioReportPrintView token="tok" patientId="p1" examId="e1" />);
    expect(await screen.findByText('El informe se imprime cuando el examen está finalizado.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir' })).toBeDisabled();
  });

  it('404: aviso sin Reintentar; 500: error con Reintentar', async () => {
    mockedGet.mockRejectedValue(new ApiError(404, 'Examen periodontal no encontrado'));
    mockedList.mockResolvedValue([]);
    const { unmount } = render(<PerioReportPrintView token="tok" patientId="p1" examId="nope" />);
    expect(await screen.findByText('No encontramos ese examen periodontal.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reintentar/i })).not.toBeInTheDocument();
    unmount();
    mockedGet.mockRejectedValue(new ApiError(500, 'boom'));
    render(<PerioReportPrintView token="tok" patientId="p1" examId="e1" />);
    expect(await screen.findByRole('button', { name: /reintentar/i })).toBeInTheDocument();
  });
});
