import { render, screen, waitFor, within } from '@testing-library/react';
import { LoadDetailDialog } from './load-detail-dialog';
import { ApiError } from '@/lib/api/client';
import { recordBiologicalResult, rejectLoad, releaseLoad } from '@/lib/sterilization/sterilization-api';
import { testStamp } from '@/lib/test/stamp';
import { utcSede } from '@/lib/test/sede-clock';
import { setupUser } from '@/lib/test/user';
import { makeLoad } from '@/lib/test/sterilization';
import type { SedeStamp } from '@/lib/locations/sede-stamp';

jest.mock('../../lib/sterilization/sterilization-api', () => ({
  ...jest.requireActual('../../lib/sterilization/sterilization-api'),
  releaseLoad: jest.fn(),
  rejectLoad: jest.fn(),
  recordBiologicalResult: jest.fn(),
}));

const stamp = { ...testStamp([utcSede({ id: 'loc1' })]), ready: true, notice: null, clock: null } as SedeStamp;

function renderDialog(load = makeLoad(), isAdmin = false) {
  const onChanged = jest.fn();
  render(
    <LoadDetailDialog
      token="tok"
      load={load}
      stamp={stamp}
      isAdmin={isAdmin}
      onOpenChange={jest.fn()}
      onChanged={onChanged}
    />,
  );
  return { onChanged, dialog: screen.getByRole('dialog', { name: 'Carga S1-A1-125' }) };
}

describe('La carga del libro (DX-192)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('en cuarentena y liberable: «Liberar» la libera y avisa', async () => {
    const user = setupUser();
    jest.mocked(releaseLoad).mockResolvedValue(makeLoad({ status: 'RELEASED', releasable: false }));
    const { onChanged, dialog } = renderDialog();
    expect(within(dialog).getByText('En cuarentena')).toBeInTheDocument();
    expect(within(dialog).getByText('4 min · 134 °C · 2,1 bar')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Liberar' }));
    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ status: 'RELEASED' }), 'Carga liberada.'),
    );
    expect(releaseLoad).toHaveBeenCalledWith('tok', 'load125');
  });

  it('con implantables y sin biológico negativo no se libera: dice por qué', () => {
    const { dialog } = renderDialog(
      makeLoad({
        containsImplants: true,
        biologicalResult: 'PENDING',
        releasable: false,
        releaseBlocker: {
          code: 'LOAD_IMPLANTS_NEED_NEGATIVE_BI',
          message: 'La carga lleva implantables: no se libera hasta registrar el indicador biológico NEGATIVO.',
        },
      }),
    );
    expect(within(dialog).getByRole('button', { name: 'Liberar' })).toBeDisabled();
    expect(
      within(dialog).getByText(
        'La carga lleva implantables: no se libera hasta registrar el indicador biológico NEGATIVO.',
      ),
    ).toBeInTheDocument();
  });

  it('el 409 de la API al liberar se lee en la carga', async () => {
    const user = setupUser();
    jest
      .mocked(releaseLoad)
      .mockRejectedValue(
        new ApiError(409, 'La carga ya está liberada o rechazada: no se edita.', { code: 'LOAD_ALREADY_DECIDED' }),
      );
    const { dialog } = renderDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Liberar' }));
    expect(await within(dialog).findByText('La carga ya está liberada o rechazada: no se edita.')).toBeInTheDocument();
  });

  it('«Rechazar» pide el motivo y lo manda', async () => {
    const user = setupUser();
    jest.mocked(rejectLoad).mockResolvedValue(makeLoad({ status: 'REJECTED' }));
    const { onChanged, dialog } = renderDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    const reject = await screen.findByRole('dialog', { name: 'Rechazar la carga' });
    await user.click(within(reject).getByRole('button', { name: 'Rechazar la carga' }));
    expect(await within(reject).findByText('Escribe el motivo del rechazo.')).toBeInTheDocument();
    expect(rejectLoad).not.toHaveBeenCalled();
    await user.type(within(reject).getByRole('textbox', { name: 'Motivo' }), 'Envoltorio húmedo');
    await user.click(within(reject).getByRole('button', { name: 'Rechazar la carga' }));
    await waitFor(() => expect(rejectLoad).toHaveBeenCalledWith('tok', 'load125', 'Envoltorio húmedo'));
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ status: 'REJECTED' }), 'Carga rechazada.');
  });

  it('corregir un biológico ya leído exige motivo (queda en la auditoría)', async () => {
    const user = setupUser();
    jest
      .mocked(recordBiologicalResult)
      .mockResolvedValue(makeLoad({ biologicalResult: 'POSITIVE', status: 'REJECTED' }));
    const { dialog } = renderDialog(
      makeLoad({ status: 'RELEASED', biologicalResult: 'NEGATIVE', biologicalResultAt: '2026-12-15T09:00:00.000Z' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Corregir biológico' }));
    const bi = await screen.findByRole('dialog', { name: 'Indicador biológico' });
    await user.click(within(bi).getByRole('radio', { name: /Positivo/ }));
    await user.click(within(bi).getByRole('button', { name: 'Registrar resultado' }));
    expect(await within(bi).findByText('Escribe el motivo de la corrección.')).toBeInTheDocument();
    await user.type(
      within(bi).getByRole('textbox', { name: 'Motivo de la corrección' }),
      'Lectura confundida con la del día anterior',
    );
    await user.click(within(bi).getByRole('button', { name: 'Registrar resultado' }));
    await waitFor(() =>
      expect(recordBiologicalResult).toHaveBeenCalledWith('tok', 'load125', {
        result: 'POSITIVE',
        correctionReason: 'Lectura confundida con la del día anterior',
      }),
    );
  });

  it('una liberada no se edita: sin «Liberar» ni «Rechazar», con el aviso', () => {
    const { dialog } = renderDialog(makeLoad({ status: 'RELEASED', releasable: false }));
    expect(within(dialog).queryByRole('button', { name: 'Liberar' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Rechazar' })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/no se edita/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Imprimir etiqueta' })).toHaveAttribute(
      'href',
      '/print/sterilization/load125',
    );
  });

  it('biológico positivo: la lista de afectados solo para ADMIN', () => {
    const positive = makeLoad({ status: 'REJECTED', biologicalResult: 'POSITIVE', loadNumber: 130, code: 'S1-A1-125' });
    renderDialog(positive, false);
    expect(screen.queryByRole('link', { name: 'Ver pacientes afectados' })).not.toBeInTheDocument();
    expect(screen.getByText(/Indicador biológico positivo/)).toBeInTheDocument();
  });

  it('biológico positivo con ADMIN: enlace a los afectados', () => {
    renderDialog(makeLoad({ status: 'REJECTED', biologicalResult: 'POSITIVE' }), true);
    const links = screen.getAllByRole('link', { name: 'Ver pacientes afectados' });
    expect(links[0]).toHaveAttribute('href', '/inventory/esterilizacion/load125/afectados');
  });
});
