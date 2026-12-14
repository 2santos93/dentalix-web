import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PublicSurveyView } from './public-survey-view';
import { ApiError } from '@/lib/api/api-error';
import {
  answerPublicSurvey,
  getPublicSurvey,
  type PublicSurvey,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';

jest.mock('../../lib/satisfaction-surveys/satisfaction-surveys-api', () => ({
  ...jest.requireActual('../../lib/satisfaction-surveys/satisfaction-surveys-api'),
  getPublicSurvey: jest.fn(),
  answerPublicSurvey: jest.fn(),
}));

const mockedGet = getPublicSurvey as jest.MockedFunction<typeof getPublicSurvey>;
const mockedAnswer = answerPublicSurvey as jest.MockedFunction<typeof answerPublicSurvey>;

const REVIEW = 'https://g.page/r/clinica-caracas/review';

function survey(overrides: Partial<PublicSurvey> = {}): PublicSurvey {
  return {
    clinicName: 'Clínica Sonrisas Caracas',
    visitDateLabel: 'martes 16 de febrero de 2027',
    language: 'es',
    expiresAt: '2027-02-23T15:00:00.000Z',
    answered: false,
    reviewUrl: null,
    ...overrides,
  };
}

function apiError(status: number): ApiError {
  return new ApiError(status, 'x');
}

describe('PublicSurveyView (DX-171)', () => {
  beforeEach(() => {
    mockedGet.mockReset();
    mockedAnswer.mockReset();
  });

  it('cargando, luego solo la clínica y el día de la visita; 11 notas del 0 al 10', async () => {
    mockedGet.mockResolvedValue(survey());
    render(<PublicSurveyView linkToken="tok" />);
    expect(screen.getByRole('status')).toHaveTextContent(/cargando/i);
    expect(await screen.findByRole('heading', { level: 1, name: 'Clínica Sonrisas Caracas' })).toBeInTheDocument();
    expect(screen.getByTestId('survey-visit-date')).toHaveTextContent('Tu visita del martes 16 de febrero de 2027');
    expect(screen.getAllByRole('button', { name: /de 10$/ })).toHaveLength(11);
    expect(screen.queryByTestId('survey-review-link')).not.toBeInTheDocument();
  });

  it('sin nota no envía y lo dice; con nota envía nota y comentario', async () => {
    mockedGet.mockResolvedValue(survey());
    mockedAnswer.mockResolvedValue({ reviewUrl: REVIEW });
    render(<PublicSurveyView linkToken="tok" />);
    await screen.findByTestId('survey-submit');
    fireEvent.click(screen.getByTestId('survey-submit'));
    expect(await screen.findByText('Elige una nota del 0 al 10.')).toBeInTheDocument();
    expect(mockedAnswer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '8 de 10' }));
    expect(screen.getByRole('button', { name: '8 de 10' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByLabelText(/contarnos algo más/), { target: { value: '  Muy amables  ' } });
    fireEvent.click(screen.getByTestId('survey-submit'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith('tok', { score: 8, comment: 'Muy amables' }));
    expect(await screen.findByRole('heading', { name: '¡Gracias por responder!' })).toBeInTheDocument();
  });

  it.each([2, 10])('sin «gating»: con nota %i se ofrece el mismo enlace de reseña', async (score) => {
    mockedGet.mockResolvedValue(survey());
    mockedAnswer.mockResolvedValue({ reviewUrl: REVIEW });
    render(<PublicSurveyView linkToken="tok" />);
    fireEvent.click(await screen.findByRole('button', { name: `${score} de 10` }));
    fireEvent.click(screen.getByTestId('survey-submit'));
    expect(await screen.findByTestId('survey-review-link')).toHaveAttribute('href', REVIEW);
  });

  it('ya respondida: las gracias y el enlace, sin formulario', async () => {
    mockedGet.mockResolvedValue(survey({ answered: true, reviewUrl: REVIEW }));
    render(<PublicSurveyView linkToken="tok" />);
    expect(await screen.findByTestId('survey-review-link')).toHaveAttribute('href', REVIEW);
    expect(screen.queryByTestId('survey-submit')).not.toBeInTheDocument();
  });

  it('en inglés si el mensaje salió en inglés', async () => {
    mockedGet.mockResolvedValue(survey({ language: 'en', visitDateLabel: 'Tuesday, February 16, 2027' }));
    render(<PublicSurveyView linkToken="tok" />);
    expect(await screen.findByText(/How likely are you to recommend/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send answer' })).toBeInTheDocument();
  });

  it.each([
    [404, 'Enlace no válido'],
    [410, 'Esta encuesta ya cerró'],
  ])('%i → página en español «%s»', async (status, title) => {
    mockedGet.mockRejectedValue(apiError(status));
    render(<PublicSurveyView linkToken="tok" />);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
  });

  it('error de red: aviso con reintento que vuelve a pedirla', async () => {
    mockedGet.mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce(survey());
    render(<PublicSurveyView linkToken="tok" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Clínica Sonrisas Caracas' })).toBeInTheDocument();
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it('409 al enviar (otra pestaña la respondió): se relee y se ven las gracias', async () => {
    mockedGet.mockResolvedValueOnce(survey()).mockResolvedValueOnce(survey({ answered: true, reviewUrl: REVIEW }));
    mockedAnswer.mockRejectedValue(apiError(409));
    render(<PublicSurveyView linkToken="tok" />);
    fireEvent.click(await screen.findByRole('button', { name: '9 de 10' }));
    fireEvent.click(screen.getByTestId('survey-submit'));
    expect(await screen.findByTestId('survey-review-link')).toBeInTheDocument();
  });
});
