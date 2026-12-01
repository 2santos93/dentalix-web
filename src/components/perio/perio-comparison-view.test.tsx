import { render, screen, within } from '@testing-library/react';
import { PerioComparisonView } from './perio-comparison-view';
import { comparePerioExams, type PerioComparison, type PerioExamSummary } from '@/lib/perio/perio-api';
import { ApiError } from '@/lib/api/client';
import { setupUser } from '@/lib/test/user';
import { regionalFormat } from '@/lib/format/regional-format';
import { testStamp } from '@/lib/test/stamp';
import { clinicLocation } from '@/lib/test/locations';

jest.mock('../../lib/perio/perio-api', () => ({
  ...jest.requireActual('../../lib/perio/perio-api'),
  comparePerioExams: jest.fn(),
}));
const mockedCompare = comparePerioExams as jest.MockedFunction<typeof comparePerioExams>;

const FMT = regionalFormat({ locale: 'es-VE', hourCycle: 'h12' });
const STAMP = testStamp([clinicLocation({ locale: 'es-VE', hourCycle: 'h12' })]);

const INDICES = {
  sitesExamined: 168,
  bopPercent: 0,
  plaquePercent: 0,
  sites4mmOrMore: 0,
  sites6mmOrMore: 0,
  sitesAlertOrMore: 0,
  sitesSevereOrMore: 0,
};

function summary(id: string, examDate: string, status: 'DRAFT' | 'FINAL' = 'FINAL'): PerioExamSummary {
  return {
    id,
    tenantId: 't1',
    patientId: 'p1',
    providerId: 'u1',
    providerName: 'Dra. Perio',
    examDate,
    notes: null,
    status,
    finalizedAt: status === 'FINAL' ? `${examDate}T15:00:00.000Z` : null,
    createdAt: `${examDate}T15:00:00.000Z`,
    updatedAt: `${examDate}T15:00:00.000Z`,
    indices: INDICES,
  };
}

// Histórico como lo da la API: más reciente primero.
const HISTORY = [
  summary('d', '2026-11-01', 'DRAFT'),
  summary('c', '2026-09-01'),
  summary('b', '2026-05-01'),
  summary('a', '2026-01-10'),
  summary('z', '2025-09-10'),
  summary('y', '2025-03-10'),
];

function value(probingMm: number, calMm: number, deltaProbingMm: number | null = null, deltaCalMm: number | null = null) {
  return { probingMm, calMm, bleeding: false, skipped: false, deltaProbingMm, deltaCalMm };
}

const COMPARISON: PerioComparison = {
  thresholds: { pdAlertMm: 4, pdSevereMm: 6 },
  worseningMm: 2,
  exams: [
    { id: 'b', examDate: '2026-05-01', providerId: 'u1', providerName: 'Dra. Perio', finalizedAt: '2026-05-01T15:00:00.000Z', indices: { ...INDICES, bopPercent: 32.5, sitesAlertOrMore: 14, sitesSevereOrMore: 3 } },
    { id: 'c', examDate: '2026-09-01', providerId: 'u1', providerName: 'Dra. Perio', finalizedAt: '2026-09-01T15:00:00.000Z', indices: { ...INDICES, bopPercent: 18, sitesAlertOrMore: 9, sitesSevereOrMore: 1 } },
  ],
  sites: [
    { toothFdi: 16, site: 'ML', values: [value(3, 3), value(6, 6, 3, 3)], deltaProbingMm: 3, deltaCalMm: 3, worsened: true, improved: false },
    { toothFdi: 26, site: 'B', values: [value(5, 6), value(3, 4, -2, -2)], deltaProbingMm: -2, deltaCalMm: -2, worsened: false, improved: true },
    { toothFdi: 11, site: 'B', values: [value(2, 2), value(3, 3, 1, 1)], deltaProbingMm: 1, deltaCalMm: 1, worsened: false, improved: false },
  ],
};

function renderView() {
  render(
    <PerioComparisonView
      token="tok"
      patientId="p1"
      exams={HISTORY}
      stamp={STAMP}
      sedeFormat={{ status: 'ready', fmt: FMT }}
      onBack={jest.fn()}
    />,
  );
}

describe('PerioComparisonView (DX-066)', () => {
  beforeEach(() => mockedCompare.mockReset());

  it('por defecto compara los dos FINAL más recientes; el borrador no se ofrece', async () => {
    mockedCompare.mockResolvedValue(COMPARISON);
    renderView();
    const picker = screen.getByRole('group', { name: /Exámenes a comparar/ });
    expect(within(picker).getAllByRole('checkbox')).toHaveLength(5);
    expect(mockedCompare).toHaveBeenCalledWith('tok', 'p1', ['b', 'c']);
    expect(await screen.findByText(/1 sitio empeora y 1 mejora 2 mm o más/)).toBeInTheDocument();
  });

  it('Δ por sitio con los empeoramientos ≥ 2 mm resaltados (también con texto)', async () => {
    mockedCompare.mockResolvedValue(COMPARISON);
    renderView();
    const table = await screen.findByRole('table', { name: 'Sondaje y NIC por sitio' });
    const worse = within(table).getByRole('row', { name: /16 MP/ });
    expect(worse).toHaveAttribute('data-worsened', 'true');
    expect(worse).toHaveClass('bg-danger-subtle');
    expect(worse).toHaveTextContent('+3');
    expect(within(worse).getByText('Empeora')).toBeInTheDocument();
    const better = within(table).getByRole('row', { name: /26 B/ });
    expect(better).toHaveAttribute('data-improved', 'true');
    expect(better).toHaveTextContent('−2');
    const same = within(table).getByRole('row', { name: /11 B/ });
    expect(same).not.toHaveAttribute('data-worsened');
    expect(same).not.toHaveAttribute('data-improved');
  });

  it('filtro «Empeoran» deja solo esos sitios', async () => {
    const user = setupUser();
    mockedCompare.mockResolvedValue(COMPARISON);
    renderView();
    await screen.findByRole('table', { name: 'Sondaje y NIC por sitio' });
    await user.click(screen.getByRole('radio', { name: /Empeoran \(1\)/ }));
    const table = screen.getByRole('table', { name: 'Sondaje y NIC por sitio' });
    expect(within(table).getAllByRole('row')).toHaveLength(3); // 2 de cabecera + 1
  });

  it('evolución: gráfico de BOP% y sitios ≥ alerta / ≥ severo, con su tabla', async () => {
    mockedCompare.mockResolvedValue(COMPARISON);
    renderView();
    expect(await screen.findByRole('group', { name: 'Sangrado al sondaje (%)' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Sitios con bolsa' })).toBeInTheDocument();
    const indices = screen.getByRole('table', { name: 'Índices de cada examen' });
    expect(within(indices).getByRole('row', { name: /Sitios ≥ 4 mm \(alerta\)/ })).toHaveTextContent('149');
    expect(within(indices).getByRole('row', { name: /Sitios ≥ 6 mm \(severo\)/ })).toHaveTextContent('31');
  });

  it('hasta 4: con cuatro marcados el quinto queda deshabilitado; con uno, no se pide nada', async () => {
    const user = setupUser();
    mockedCompare.mockResolvedValue(COMPARISON);
    renderView();
    await user.click(screen.getAllByRole('checkbox', { checked: false })[0]);
    await user.click(screen.getAllByRole('checkbox', { checked: false })[0]);
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(4);
    expect(screen.getAllByRole('checkbox', { checked: false })[0]).toBeDisabled();
    expect(screen.getByText('Como mucho 4: quita uno para elegir otro.')).toBeInTheDocument();
    expect(mockedCompare).toHaveBeenLastCalledWith('tok', 'p1', expect.arrayContaining(['a', 'b', 'c', 'z']));

    for (const box of screen.getAllByRole('checkbox', { checked: true }).slice(0, 3)) await user.click(box);
    expect(screen.getByText('Elige al menos dos exámenes finalizados.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Sondaje y NIC por sitio' })).not.toBeInTheDocument();
  });

  it('error de la API en español con Reintentar', async () => {
    const user = setupUser();
    mockedCompare.mockRejectedValueOnce(
      new ApiError(400, 'Solo se comparan exámenes finalizados: finaliza el borrador o quítalo de la comparación'),
    );
    mockedCompare.mockResolvedValueOnce(COMPARISON);
    renderView();
    expect(await screen.findByText(/Solo se comparan exámenes finalizados/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reintentar/i }));
    expect(await screen.findByRole('table', { name: 'Sondaje y NIC por sitio' })).toBeInTheDocument();
  });
});
