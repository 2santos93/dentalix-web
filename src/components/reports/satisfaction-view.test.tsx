import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { SatisfactionView } from './satisfaction-view';
import {
  downloadSatisfactionCsv,
  getSatisfactionReport,
  type SatisfactionReport,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { ApiError } from '@/lib/api/client';
import { saveCsv } from '@/lib/files/save-csv';
import { regionalFormat } from '@/lib/format/regional-format';
import { useSedeFormat } from '@/lib/locations/use-sede-format';

let search = new URLSearchParams('tab=satisfaccion');
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/reportes',
  useSearchParams: () => search,
}));
jest.mock('../../lib/satisfaction-surveys/satisfaction-surveys-api', () => ({
  ...jest.requireActual('../../lib/satisfaction-surveys/satisfaction-surveys-api'),
  getSatisfactionReport: jest.fn(),
  downloadSatisfactionCsv: jest.fn(),
}));
jest.mock('../../lib/files/save-csv', () => ({ saveCsv: jest.fn() }));
jest.mock('../errors/notify', () => ({ notifyError: jest.fn() }));
jest.mock('../../lib/locations/use-sede-time-zone', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-time-zone'),
  useSedeTimeZone: jest.fn(() => ({ status: 'ready', timeZone: 'America/Caracas' })),
  sedeToday: () => '2027-02-16',
}));
jest.mock('../../lib/locations/use-sede-format', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-format'),
  useSedeFormat: jest.fn(),
}));

const mockedGet = jest.mocked(getSatisfactionReport);
const mockedCsv = jest.mocked(downloadSatisfactionCsv);
const fmt = regionalFormat({ locale: 'es-VE', hourCycle: 'h12' });

async function violations(element: Element) {
  const results = await axe.run(element, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.html) }));
}

const figures = (sent: number, p: number, n: number, d: number) => {
  const answered = p + n + d;
  return {
    sent,
    answered,
    responseRate: sent ? Math.round((answered / sent) * 1000) / 10 : null,
    promoters: p,
    passives: n,
    detractors: d,
    nps: answered ? Math.round(((p - d) / answered) * 100) : null,
  };
};

/** Las 10 respuestas fijas del ticket: 5 promotores, 3 pasivos y 2 detractores → NPS 30. */
function report(overrides: Partial<SatisfactionReport> = {}): SatisfactionReport {
  return {
    period: { from: '2027-01-01', to: '2027-02-16' },
    filters: { locationId: null, providerId: null },
    restrictedToLocations: false,
    total: figures(12, 5, 3, 2),
    byMonth: [{ month: '2027-02', ...figures(12, 5, 3, 2) }],
    byLocation: [
      { locationId: 'l1', locationName: 'Sede Altamira', ...figures(8, 4, 2, 1) },
      { locationId: 'l2', locationName: 'Sede Chacao', ...figures(4, 1, 1, 1) },
    ],
    byProvider: [{ providerId: 'p1', providerName: 'Dra. Rivas', ...figures(12, 5, 3, 2) }],
    comments: [
      {
        respondedOn: '2027-02-15',
        score: 3,
        comment: 'Esperé mucho en recepción.',
        locationName: 'Sede Altamira',
        providerName: 'Dra. Rivas',
      },
    ],
    commentsTotal: 1,
    definitions: [
      { label: 'NPS', howItIsCalculated: 'Promotores menos detractores.' },
      { label: 'Tasa de respuesta', howItIsCalculated: 'Respondidas sobre enviadas.' },
    ],
    options: {
      locations: [
        { id: 'l1', name: 'Sede Altamira' },
        { id: 'l2', name: 'Sede Chacao' },
      ],
      providers: [{ id: 'p1', name: 'Dra. Rivas' }],
    },
    ...overrides,
  };
}

describe('SatisfactionView (DX-171)', () => {
  beforeEach(() => {
    search = new URLSearchParams('tab=satisfaccion');
    replace.mockReset();
    mockedGet.mockReset();
    mockedCsv.mockReset();
    jest.mocked(saveCsv).mockReset();
    jest.mocked(useSedeFormat).mockReturnValue({ status: 'ready', fmt } as ReturnType<typeof useSedeFormat>);
  });

  it('NPS +30 con 5 promotores, 3 pasivos y 2 detractores; por sede, profesional y comentarios sin nombre', async () => {
    mockedGet.mockResolvedValue(report());
    const { container } = render(<SatisfactionView token="t" />);
    expect(await screen.findByTestId('satisfaction-nps')).toHaveTextContent('+30');
    expect(screen.getByTestId('satisfaction-answered')).toHaveTextContent('10');
    expect(screen.getByRole('table', { name: 'Satisfacción por sede' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Satisfacción por profesional' })).toBeInTheDocument();
    const comments = screen.getByTestId('satisfaction-comments');
    expect(within(comments).getByText('Esperé mucho en recepción.')).toBeInTheDocument();
    expect(within(comments).getByLabelText('Nota 3 de 10')).toBeInTheDocument();
    expect(mockedGet).toHaveBeenCalledWith('t', { from: '2027-01-01', to: '2027-02-16' });
    expect(await violations(container)).toEqual([]);
  });

  it('la sede y el profesional van a la URL y a la consulta', async () => {
    mockedGet.mockResolvedValue(report());
    render(<SatisfactionView token="t" />);
    await screen.findByTestId('satisfaction-nps');
    await userEvent.selectOptions(screen.getByLabelText('Sede'), 'l2');
    expect(replace).toHaveBeenLastCalledWith('/reportes?tab=satisfaccion&sede=l2', { scroll: false });

    search = new URLSearchParams('tab=satisfaccion&sede=l2&profesional=p1');
    mockedGet.mockClear();
    render(<SatisfactionView token="t" />);
    await waitFor(() =>
      expect(mockedGet).toHaveBeenCalledWith('t', {
        from: '2027-01-01',
        to: '2027-02-16',
        locationId: 'l2',
        providerId: 'p1',
      }),
    );
  });

  it('CSV con los mismos filtros', async () => {
    mockedGet.mockResolvedValue(report());
    mockedCsv.mockResolvedValue('a;b');
    render(<SatisfactionView token="t" />);
    await screen.findByTestId('satisfaction-nps');
    await userEvent.click(screen.getByTestId('satisfaction-export'));
    await waitFor(() =>
      expect(saveCsv).toHaveBeenCalledWith('a;b', 'satisfaccion-2027-01-01-2027-02-16.csv', { bom: true }),
    );
  });

  it('sin respuestas: «Aún no hay respuestas»', async () => {
    mockedGet.mockResolvedValue(
      report({ total: figures(3, 0, 0, 0), byMonth: [], byLocation: [], byProvider: [], comments: [] }),
    );
    render(<SatisfactionView token="t" />);
    expect(await screen.findByText('Aún no hay respuestas')).toBeInTheDocument();
  });

  it('error: aviso con reintento; 403: aviso de solo administración', async () => {
    mockedGet.mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce(report());
    const { unmount } = render(<SatisfactionView token="t" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('satisfaction-nps')).toHaveTextContent('+30');
    unmount();

    mockedGet.mockRejectedValue(new ApiError(403, 'Tu rol no tiene acceso.'));
    render(<SatisfactionView token="t" />);
    expect(await screen.findByText('Solo administración ve la satisfacción de los pacientes.')).toBeInTheDocument();
  });
});
