import { render, screen, waitFor, within } from '@testing-library/react';
import { PerioDiagnosisSection } from './perio-diagnosis-section';
import {
  confirmPerioDiagnosis,
  getPerioDiagnosis,
  suggestPerioDiagnosis,
  type PerioDiagnosis,
  type PerioDiagnosisInputs,
  type PerioDiagnosisSuggestion,
  type PerioDiagnosisVersion,
} from '@/lib/perio/perio-diagnosis-api';
import suggestions from '@/lib/perio/__fixtures__/perio-diagnosis-suggestions.json';
import { ApiError } from '@/lib/api/client';
import { setupUser } from '@/lib/test/user';
import { testStamp } from '@/lib/test/stamp';
import { clinicLocation } from '@/lib/test/locations';

jest.mock('../../lib/perio/perio-diagnosis-api', () => ({
  ...jest.requireActual('../../lib/perio/perio-diagnosis-api'),
  getPerioDiagnosis: jest.fn(),
  suggestPerioDiagnosis: jest.fn(),
  confirmPerioDiagnosis: jest.fn(),
}));
const mockedGet = getPerioDiagnosis as jest.MockedFunction<typeof getPerioDiagnosis>;
const mockedSuggest = suggestPerioDiagnosis as jest.MockedFunction<typeof suggestPerioDiagnosis>;
const mockedConfirm = confirmPerioDiagnosis as jest.MockedFunction<typeof confirmPerioDiagnosis>;

const VECTORS = suggestions as unknown as Record<string, PerioDiagnosisSuggestion>;
const STAMP = testStamp([clinicLocation({ locale: 'es-VE', hourCycle: 'h12' })]);
const INPUTS: PerioDiagnosisInputs = {
  boneLossPercent: null,
  teethLostPerio: null,
  verticalBoneLoss: null,
  complexRehabilitation: null,
  smoking: null,
  diabetes: null,
};

function diagnosis(over: Partial<PerioDiagnosis> = {}): PerioDiagnosis {
  return {
    examId: 'e1',
    current: null,
    history: [],
    inputs: INPUTS,
    anamnesis: { smoking: 'SI', cigarettesPerDay: null, diabetes: 'NO' },
    suggestion: VECTORS['ticket-dx573'],
    ...over,
  };
}

function version(over: Partial<PerioDiagnosisVersion> = {}): PerioDiagnosisVersion {
  return {
    id: 'v1',
    version: 1,
    condition: 'PERIODONTITIS',
    stage: 'III',
    extent: 'LOCALIZED',
    grade: 'B',
    inputs: INPUTS,
    suggestion: VECTORS['ticket-dx573'],
    reason: null,
    authorId: 'u1',
    authorName: 'Dra. Laura Gómez',
    createdAt: '2026-10-16T16:00:00.000Z',
    ...over,
  };
}

function renderSection() {
  render(<PerioDiagnosisSection token="tok" patientId="p1" examId="e1" stamp={STAMP} />);
}
const select = (name: string) => screen.getByRole('combobox', { name });

describe('PerioDiagnosisSection (DX-573)', () => {
  beforeEach(() => jest.resetAllMocks());

  it('enseña la sugerencia y su porqué, pero no la da por diagnóstico', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue(diagnosis());
    renderSection();
    expect(await screen.findByText('Periodontitis estadio III, localizada, grado B')).toBeInTheDocument();
    const why = screen.getByRole('list', { name: 'Estadio III' });
    expect(within(why).getByText(/Furca de clase II \(diente 16\)/)).toHaveTextContent('(lo decide)');
    expect(screen.getByText(/^Sin contestar: pérdida ósea en la radiografía, dientes perdidos/)).toBeInTheDocument();
    expect(screen.getByText('La anamnesis dice que fuma.')).toBeInTheDocument();

    // La decisión empieza vacía y así no se guarda.
    expect(select('Diagnóstico')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Confirmar diagnóstico' }));
    expect(screen.getByText('Elige una opción.')).toBeInTheDocument();
    expect(mockedConfirm).not.toHaveBeenCalled();
  });

  it('«Usar la sugerencia» rellena; el profesional la cambia y confirma lo suyo', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue(diagnosis());
    mockedConfirm.mockResolvedValue(diagnosis({ current: version({ grade: 'C' }) }));
    renderSection();
    await user.click(await screen.findByRole('button', { name: 'Usar la sugerencia' }));
    expect(select('Estadio')).toHaveValue('III');
    await user.selectOptions(select('Grado'), 'C');
    await user.click(screen.getByRole('button', { name: 'Confirmar diagnóstico' }));
    expect(await screen.findByText('Periodontitis estadio III, localizada, grado C')).toBeInTheDocument();
    expect(mockedConfirm).toHaveBeenCalledWith('tok', 'p1', 'e1', {
      expectedVersion: 0,
      condition: 'PERIODONTITIS',
      stage: 'III',
      extent: 'LOCALIZED',
      grade: 'C',
      inputs: INPUTS,
    });
    expect(screen.getByText('Diagnóstico confirmado.')).toBeInTheDocument();
    expect(screen.getByText(/^Confirmado por Dra\. Laura Gómez el /)).toBeInTheDocument();
    expect(
      screen.getByText('Se sugirió otra cosa: Periodontitis estadio III, localizada, grado B.'),
    ).toBeInTheDocument();
  });

  it('contestar un dato recalcula en la API; un número imposible no se envía', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue(diagnosis());
    mockedSuggest.mockResolvedValue(diagnosis({ suggestion: VECTORS['tabla-estadio-IV-dientes'] }));
    renderSection();
    const lost = await screen.findByRole('textbox', { name: 'Dientes perdidos por periodontitis' });
    await user.type(lost, '5');
    expect(await screen.findByText('Periodontitis estadio IV, localizada, grado B')).toBeInTheDocument();
    expect(mockedSuggest).toHaveBeenCalledTimes(1);
    expect(mockedSuggest).toHaveBeenCalledWith('tok', 'p1', 'e1', { ...INPUTS, teethLostPerio: 5 });

    await user.clear(lost);
    await user.type(lost, '99');
    expect(screen.getByText('Escribe un número entero de 0 a 32, o déjalo vacío.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usar la sugerencia' })).toBeDisabled();
  });

  it('si el recálculo falla, se puede reintentar', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue(diagnosis());
    mockedSuggest.mockRejectedValueOnce(new ApiError(500, 'boom'));
    renderSection();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Tabaco' }), 'TEN_OR_MORE');
    expect(await screen.findByText('No pudimos recalcular la sugerencia.')).toBeInTheDocument();
    mockedSuggest.mockResolvedValue(diagnosis({ suggestion: VECTORS['ravida-4'] }));
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Periodontitis estadio IV, generalizada, grado C')).toBeInTheDocument();
  });

  it('cambiar uno confirmado pide el motivo y conserva el anterior', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue(diagnosis({ current: version() }));
    const reason = 'Llegaron las radiografías de control';
    mockedConfirm.mockResolvedValue(
      diagnosis({ current: version({ id: 'v2', version: 2, stage: 'IV', reason }), history: [version()] }),
    );
    renderSection();
    await user.click(await screen.findByRole('button', { name: 'Cambiar con una adenda' }));
    expect(select('Estadio')).toHaveValue('III');
    await user.selectOptions(select('Estadio'), 'IV');
    await user.click(screen.getByRole('button', { name: 'Guardar adenda' }));
    expect(screen.getByText('Escribe el motivo, con al menos 10 caracteres.')).toBeInTheDocument();
    expect(mockedConfirm).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'Motivo del cambio' }), reason);
    await user.click(screen.getByRole('button', { name: 'Guardar adenda' }));
    expect(await screen.findByText(`Motivo: ${reason}`)).toBeInTheDocument();
    expect(mockedConfirm.mock.calls[0][3]).toMatchObject({ expectedVersion: 1, stage: 'IV', reason });
    await user.click(screen.getByRole('button', { name: /Versiones anteriores/ }));
    expect(screen.getByText('Periodontitis estadio III, localizada, grado B')).toBeInTheDocument();
  });

  it('409: otra persona guardó antes → ofrece recargar y enseña lo suyo', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValueOnce(diagnosis());
    mockedConfirm.mockRejectedValue(new ApiError(409, 'Otra persona guardó antes un diagnóstico de este examen.'));
    renderSection();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Diagnóstico' }), 'NO_PERIODONTITIS');
    await user.click(screen.getByRole('button', { name: 'Confirmar diagnóstico' }));
    expect(await screen.findByText(/Otra persona guardó antes/)).toBeInTheDocument();
    mockedGet.mockResolvedValue(diagnosis({ current: version() }));
    await user.click(screen.getByRole('button', { name: 'Recargar el diagnóstico' }));
    expect(await screen.findByText(/^Confirmado por/)).toBeInTheDocument();
  });

  it('sin caso no propone estadio; si no carga, se reintenta', async () => {
    const user = setupUser();
    mockedGet.mockRejectedValueOnce(new ApiError(500, 'boom'));
    renderSection();
    mockedGet.mockResolvedValue(diagnosis({ suggestion: VECTORS['caso-sano'] }));
    await user.click(await screen.findByRole('button', { name: /reintentar/i }));
    expect(await screen.findByText('Lo medido no cumple la definición de periodontitis')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Usar la sugerencia' }));
    expect(select('Diagnóstico')).toHaveValue('NO_PERIODONTITIS');
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Estadio' })).not.toBeInTheDocument());
  });
});
