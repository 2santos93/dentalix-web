import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ImageViewerDialog } from './image-viewer-dialog';
import { ApiError } from '@/lib/api/client';
import { saveBlob } from '@/lib/files/save-blob';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { exportPanelsPng } from '@/lib/image-viewer/export-png';
import { getPatientDocumentUrl, listPatientDocuments } from '@/lib/patient-documents/patient-documents-api';
import { makeDocument } from '@/lib/test/patient-documents';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/patient-documents/patient-documents-api', () => ({
  ...jest.requireActual('../../lib/patient-documents/patient-documents-api'),
  getPatientDocumentUrl: jest.fn(),
  listPatientDocuments: jest.fn(),
}));
jest.mock('../../lib/hooks/use-media-query', () => ({ useMediaQuery: jest.fn() }));
jest.mock('../../lib/image-viewer/export-png', () => ({ exportPanelsPng: jest.fn() }));
jest.mock('../../lib/files/save-blob', () => ({ saveBlob: jest.fn() }));

const mockedUrl = jest.mocked(getPatientDocumentUrl);
const mockedList = jest.mocked(listPatientDocuments);
const mockedWide = jest.mocked(useMediaQuery);
const mockedExport = jest.mocked(exportPanelsPng);

const photo = (id: string, extra = {}) =>
  makeDocument({ id, originalName: `${id}.jpg`, mimeType: 'image/jpeg', category: 'PHOTO', ...extra });

function setup(previous: { documentId: string; title: string; caption: string } | null = null) {
  render(
    <ImageViewerDialog
      open
      onOpenChange={jest.fn()}
      token="T"
      patientId="p1"
      image={{ documentId: 'a', title: 'a.jpg', caption: '10/10/2026 · Foto' }}
      previous={previous}
      fmt={null}
    />,
  );
  return setupUser();
}

const panels = () => document.querySelectorAll('[data-image-panel]');
const panel = (name: string) => screen.getByRole('group', { name: new RegExp(`^${name}`) });
const frame = (name: string) => screen.getByRole('img', { name }).parentElement!;
const addImage = async (user: ReturnType<typeof setupUser>, id: string) => {
  await screen.findByRole('option', { name: new RegExp(`${id}\\.jpg`) });
  await user.selectOptions(screen.getByLabelText('Comparar con otra imagen'), id);
  await screen.findByRole('img', { name: `${id}.jpg` });
};

describe('ImageViewerDialog (DX-008-bis)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedWide.mockReturnValue(true);
    mockedUrl.mockImplementation(async (_t, _p, id, disposition) => ({
      url: `http://files/${id}?${disposition}`,
      expiresAt: '',
      disposition,
    }));
    mockedList.mockResolvedValue(['a', 'b', 'c', 'd', 'e'].map((id) => photo(id)));
  });

  it('gira, invierte y restablece sin pedir otra vez la imagen', async () => {
    const user = setup();
    const img = await screen.findByRole('img', { name: 'a.jpg' });
    await user.click(screen.getByRole('button', { name: 'Girar' }));
    await user.click(screen.getByRole('button', { name: 'Invertir' }));
    fireEvent.change(screen.getByLabelText('Brillo'), { target: { value: '1.5' } });
    expect(img.style.transform).toContain('rotate(90deg)');
    expect(img.style.filter).toBe('brightness(1.5) contrast(1) invert(1)');
    expect(screen.getByRole('button', { name: 'Invertir' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Restablecer' }));
    expect(img.style.filter).toBe('brightness(1) contrast(1) invert(0)');
    expect(mockedUrl).toHaveBeenCalledTimes(1);
  });

  it('el teclado hace zoom en el panel con el foco, y enlazado mueve los dos', async () => {
    const user = setup();
    await screen.findByRole('img', { name: 'a.jpg' });
    await addImage(user, 'b');
    fireEvent.keyDown(panel('a.jpg'), { key: '+' });
    expect(frame('a.jpg').style.transform).toContain('scale(1.25)');
    expect(frame('b.jpg').style.transform).toContain('scale(1.25)');
    expect(screen.getByText('Ajustando: a.jpg')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Zoom enlazado' }));
    fireEvent.keyDown(panel('b.jpg'), { key: '0' });
    expect(frame('b.jpg').style.transform).toContain('scale(1)');
    expect(frame('a.jpg').style.transform).toContain('scale(1.25)');
  });

  it('el brillo solo cambia la imagen activa aunque el zoom esté enlazado', async () => {
    const user = setup();
    await screen.findByRole('img', { name: 'a.jpg' });
    await addImage(user, 'b');
    fireEvent.change(screen.getByLabelText('Brillo'), { target: { value: '2' } });
    expect(screen.getByRole('img', { name: 'b.jpg' }).style.filter).toContain('brightness(2)');
    expect(screen.getByRole('img', { name: 'a.jpg' }).style.filter).toContain('brightness(1)');
  });

  it('hasta cuatro en pantalla ancha y dos en estrecha', async () => {
    const user = setup();
    for (const id of ['b', 'c', 'd']) await addImage(user, id);
    expect(panels()).toHaveLength(4);
    expect(screen.queryByLabelText('Comparar con otra imagen')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitar d.jpg de la comparación' }));
    expect(screen.getByLabelText('Comparar con otra imagen')).toBeInTheDocument();
  });

  it('en pantalla estrecha, dos', async () => {
    mockedWide.mockReturnValue(false);
    const user = setup();
    await addImage(user, 'b');
    expect(screen.queryByLabelText('Comparar con otra imagen')).not.toBeInTheDocument();
  });

  it('solo ofrece radiografías y fotos vigentes que se pueden ver', async () => {
    mockedList.mockResolvedValue([
      photo('a'),
      photo('b'),
      photo('rx', { category: 'XRAY' }),
      photo('anulada', { voidedAt: '2026-10-11T00:00:00Z' }),
      photo('informe', { category: 'REPORT' }),
      photo('pdf', { mimeType: 'application/pdf' }),
    ]);
    setup();
    await screen.findByRole('option', { name: /rx\.jpg/ });
    const values = within(screen.getByLabelText('Comparar con otra imagen')).getAllByRole('option');
    expect(values.map((o) => (o as HTMLOptionElement).value)).toEqual(['', 'b', 'rx']);
  });

  it('ofrece la misma toma de la serie anterior', async () => {
    const user = setup({ documentId: 'prev', title: 'Perfil derecho', caption: '01/03/2026 · Ortodoncia' });
    await user.click(screen.getByRole('button', { name: 'Comparar con la toma anterior' }));
    expect(await screen.findByRole('img', { name: 'Perfil derecho' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comparar con la toma anterior' })).not.toBeInTheDocument();
  });

  it('el PNG pide los originales por la ruta de descarga y no lleva el nombre del archivo', async () => {
    const blob = new Blob(['x']);
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, blob: async () => blob });
    const original = global.fetch;
    global.fetch = fetchMock as never;
    try {
      const png = new Blob(['png']);
      mockedExport.mockResolvedValue(png);
      const user = setup();
      await screen.findByRole('img', { name: 'a.jpg' });
      await user.click(screen.getByRole('button', { name: 'Descargar PNG' }));
      await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(png, 'imagen.png'));
      expect(mockedUrl).toHaveBeenLastCalledWith('T', 'p1', 'a', 'attachment');
      expect(fetchMock.mock.calls[0][0]).toBe('http://files/a?attachment');
      expect(mockedExport.mock.calls[0][0]).toEqual([
        expect.objectContaining({ blob, caption: '10/10/2026 · Foto' }),
      ]);
    } finally {
      global.fetch = original;
    }
  });

  it('si el PNG falla lo dice, y el visor sigue abierto', async () => {
    const user = setup();
    await screen.findByRole('img', { name: 'a.jpg' });
    mockedUrl.mockRejectedValueOnce(new ApiError(503, ''));
    await user.click(screen.getByRole('button', { name: 'Descargar PNG' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(saveBlob).not.toHaveBeenCalled();
    expect(screen.getByRole('img', { name: 'a.jpg' })).toBeInTheDocument();
  });

  it('si una imagen no carga, «Reintentar» la vuelve a pedir', async () => {
    mockedUrl.mockRejectedValueOnce(new ApiError(500, ''));
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('img', { name: 'a.jpg' })).toBeInTheDocument();
  });
});
