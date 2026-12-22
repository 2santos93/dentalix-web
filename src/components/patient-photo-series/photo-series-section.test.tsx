import { act, render, screen, waitFor, within } from '@testing-library/react';
import { PhotoSeriesSection } from './photo-series-section';
import { ApiError } from '@/lib/api/client';
import { locationClock } from '@/lib/locations/sede-clock';
import { convertHeicToJpeg, HeicConversionError } from '@/lib/patient-documents/heic';
import { getPatientDocumentUrl, uploadPatientDocument } from '@/lib/patient-documents/patient-documents-api';
import {
  createPhotoSeries,
  linkSeriesPhoto,
  listPhotoSeries,
  mergeSlot,
  voidPhotoSeries,
} from '@/lib/patient-photo-series/photo-series-api';
import { clinicLocation } from '@/lib/test/locations';
import { makeDocument, tokenFor } from '@/lib/test/patient-documents';
import { makePhotoSeries } from '@/lib/test/photo-series';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/patient-documents/patient-documents-api', () => ({
  ...jest.requireActual('../../lib/patient-documents/patient-documents-api'),
  uploadPatientDocument: jest.fn(),
  getPatientDocumentUrl: jest.fn(),
}));
jest.mock('../../lib/patient-documents/heic', () => ({
  ...jest.requireActual('../../lib/patient-documents/heic'),
  convertHeicToJpeg: jest.fn(),
}));
jest.mock('../../lib/patient-photo-series/photo-series-api', () => ({
  ...jest.requireActual('../../lib/patient-photo-series/photo-series-api'),
  listPhotoSeries: jest.fn(),
  createPhotoSeries: jest.fn(),
  linkSeriesPhoto: jest.fn(),
  voidPhotoSeries: jest.fn(),
}));

const mockedList = jest.mocked(listPhotoSeries);
const mockedCreate = jest.mocked(createPhotoSeries);
const mockedLink = jest.mocked(linkSeriesPhoto);
const mockedVoid = jest.mocked(voidPhotoSeries);
const mockedUpload = jest.mocked(uploadPatientDocument);
const mockedUrl = jest.mocked(getPatientDocumentUrl);
const mockedHeic = jest.mocked(convertHeicToJpeg);

const DENTIST = tokenFor('DENTIST', 'u-dentist');
const clock = locationClock(clinicLocation());
const photo = (name = 'foto.jpg', type = 'image/jpeg') => new File(['x'], name, { type });

function setup(token = DENTIST) {
  const onDocumentUploaded = jest.fn();
  const onPendingChange = jest.fn();
  const view = render(
    <PhotoSeriesSection
      token={token}
      patientId="p1"
      clock={clock}
      refreshKey={0}
      onDocumentUploaded={onDocumentUploaded}
      onPendingChange={onPendingChange}
    />,
  );
  return { user: setupUser(), onDocumentUploaded, onPendingChange, ...view };
}

const header = () => screen.findByRole('button', { name: /Antes\/después/ });
const slot = (name: string) => screen.getByRole('listitem', { name });
const fileInput = (name: string) => screen.getByLabelText(`Archivo para ${name}`);

describe('PhotoSeriesSection (DX-444)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedUrl.mockResolvedValue({ url: 'https://almacen.test/foto', disposition: 'inline' } as never);
  });

  it('sin series: el vacío ofrece «Nueva serie»; al crearla queda abierta con sus tomas en «Falta»', async () => {
    mockedList.mockResolvedValue([]);
    mockedCreate.mockResolvedValue(makePhotoSeries());
    const { user } = setup();
    expect(await screen.findByText('Aún no hay series fotográficas')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nueva serie' }));
    await user.click(screen.getByRole('radio', { name: 'Antes/después' }));
    await user.type(screen.getByLabelText('Etiqueta (opcional)'), '  Inicio ');
    await user.click(screen.getByRole('button', { name: 'Crear serie' }));
    expect(mockedCreate).toHaveBeenCalledWith(DENTIST, 'p1', {
      template: 'AESTHETIC_BEFORE_AFTER',
      takenOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      label: 'Inicio',
    });
    expect(await header()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByText('Falta')).toHaveLength(4);
    expect(screen.getByText('0 de 4 tomas')).toBeInTheDocument();
  });

  it('no pide ninguna foto hasta abrir la serie, y entonces solo las que hay', async () => {
    mockedList.mockResolvedValue([makePhotoSeries({ 1: 'd1', 3: 'd3' })]);
    const { user } = setup();
    const toggle = await header();
    expect(mockedUrl).not.toHaveBeenCalled();
    await user.click(toggle);
    await waitFor(() => expect(mockedUrl).toHaveBeenCalledTimes(2));
    expect(mockedUrl.mock.calls.map((c) => c[2])).toEqual(['d1', 'd3']);
    expect(await screen.findByRole('button', { name: 'Ver la foto de Sonrisa, antes' })).toBeInTheDocument();
    expect(screen.getAllByText('Falta')).toHaveLength(2);
  });

  it('sube la foto con la fecha de la serie, la pone en su toma y la añade a los documentos', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    const doc = makeDocument({ id: 'd2', category: 'PHOTO' });
    mockedUpload.mockResolvedValue(doc);
    mockedLink.mockResolvedValue(makePhotoSeries({ 2: 'd2' }));
    const { user, onDocumentUploaded, onPendingChange } = setup();
    await user.click(await header());
    const file = photo();
    await user.upload(fileInput('Sonrisa, después'), file);
    expect(await screen.findByText('1 de 4 tomas')).toBeInTheDocument();
    expect(mockedUpload.mock.calls[0][2]).toEqual({ file, category: 'PHOTO', clinicalDate: '2026-10-10' });
    expect(mockedLink).toHaveBeenCalledWith(DENTIST, 'p1', 's1', 2, 'd2');
    expect(onDocumentUploaded).toHaveBeenCalledWith(doc);
    expect(onPendingChange).toHaveBeenCalledWith(true);
    expect(onPendingChange).toHaveBeenLastCalledWith(false);
  });

  it('«Tomar foto» abre la cámara trasera', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    const { user } = setup();
    await user.click(await header());
    expect(screen.getByLabelText('Tomar foto para Sonrisa, antes')).toHaveAttribute('capture', 'environment');
  });

  it('si falla al ponerla en la toma, «Reintentar» no vuelve a subirla', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    mockedUpload.mockResolvedValue(makeDocument({ id: 'd1' }));
    mockedLink.mockRejectedValueOnce(new ApiError(503, '')).mockResolvedValueOnce(makePhotoSeries({ 1: 'd1' }));
    const { user } = setup();
    await user.click(await header());
    await user.upload(fileInput('Sonrisa, antes'), photo());
    await user.click(await screen.findByRole('button', { name: 'Reintentar para Sonrisa, antes' }));
    expect(await screen.findByText('1 de 4 tomas')).toBeInTheDocument();
    expect(mockedUpload).toHaveBeenCalledTimes(1);
    expect(mockedLink).toHaveBeenCalledTimes(2);
  });

  it('plegar la serie no pierde una subida fallida', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    mockedUpload.mockRejectedValue(new ApiError(503, ''));
    const { user } = setup();
    await user.click(await header());
    await user.upload(fileInput('Sonrisa, antes'), photo());
    await screen.findByRole('button', { name: 'Reintentar para Sonrisa, antes' });
    await user.click(await header());
    expect(screen.queryByRole('button', { name: /Reintentar/ })).not.toBeInTheDocument();
    await user.click(await header());
    expect(screen.getByRole('button', { name: 'Reintentar para Sonrisa, antes' })).toBeInTheDocument();
  });

  it('una foto repetida (409) no ofrece reintentar', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    mockedUpload.mockRejectedValue(new ApiError(409, 'Este archivo ya está en la ficha.'));
    const { user } = setup();
    await user.click(await header());
    await user.upload(fileInput('Sonrisa, antes'), photo());
    expect(await within(slot('Sonrisa, antes')).findByRole('alert')).toHaveTextContent('ya está en la ficha');
    expect(screen.queryByRole('button', { name: /Reintentar/ })).not.toBeInTheDocument();
  });

  it('una HEIC que no se puede convertir lo dice y no se sube', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    mockedHeic.mockRejectedValue(new HeicConversionError(new Error('x')));
    const { user } = setup();
    await user.click(await header());
    await user.upload(fileInput('Sonrisa, antes'), photo('IMG_1.heic', 'image/heic'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos convertir la foto HEIC');
    expect(mockedUpload).not.toHaveBeenCalled();
  });

  it('dos subidas a la vez con respuestas desordenadas conservan las dos fotos', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    mockedUpload.mockImplementation(async (_t, _p, input) => makeDocument({ id: input.file.name }));
    const answers: Record<number, (s: ReturnType<typeof makePhotoSeries>) => void> = {};
    mockedLink.mockImplementation((_t, _p, _s, position) => new Promise((resolve) => (answers[position] = resolve)));
    const { user } = setup();
    await user.click(await header());
    await user.upload(fileInput('Sonrisa, antes'), photo('a'));
    await user.upload(fileInput('Sonrisa, después'), photo('b'));
    await waitFor(() => expect(Object.keys(answers)).toHaveLength(2));
    await act(async () => answers[2](makePhotoSeries({ 1: 'a', 2: 'b' })));
    await act(async () => answers[1](makePhotoSeries({ 1: 'a' })));
    expect(await screen.findByText('2 de 4 tomas')).toBeInTheDocument();
  });

  it('una foto anulada después vuelve a contar como pendiente', () => {
    const fresh = makePhotoSeries({ 1: 'a' });
    fresh.slots[0].photo!.documentVoided = true;
    expect(mergeSlot(makePhotoSeries({ 1: 'a', 2: 'b' }), fresh, 1).completed).toBe(1);
  });

  it('anula con motivo: la serie queda en la lista, solo para leer', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    mockedVoid.mockResolvedValue(
      makePhotoSeries({}, { voidedAt: '2026-10-11T15:00:00Z', voidedByName: 'Dra. Laura Ruiz', voidReason: 'Duplicada' }),
    );
    const { user } = setup();
    await user.click(await header());
    await user.click(screen.getByRole('button', { name: 'Anular serie' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Motivo de la anulación'), 'Duplicada');
    await user.click(within(dialog).getByRole('button', { name: 'Anular serie' }));
    expect(await screen.findByText(/Motivo: Duplicada/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Elegir archivo/ })).not.toBeInTheDocument();
  });

  it('recepción ve las series pero no crea, sube ni anula', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    const { user } = setup(tokenFor('RECEPTION', 'u-rec'));
    await user.click(await header());
    expect(screen.getAllByText('Falta')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /Nueva serie|Elegir archivo|Tomar foto|Anular/ })).not.toBeInTheDocument();
  });

  it('un compañero no puede anular la serie de otro', async () => {
    mockedList.mockResolvedValue([makePhotoSeries()]);
    const { user } = setup(tokenFor('ASSISTANT', 'u-otra'));
    await user.click(await header());
    expect(screen.queryByRole('button', { name: 'Anular serie' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva serie' })).toBeInTheDocument();
  });

  it('si la lista falla, «Reintentar» la vuelve a pedir', async () => {
    mockedList.mockRejectedValueOnce(new ApiError(500, '')).mockResolvedValueOnce([makePhotoSeries()]);
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await header()).toBeInTheDocument();
  });
});
