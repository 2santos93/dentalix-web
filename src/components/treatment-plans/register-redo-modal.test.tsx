import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/client';
import { IDEMPOTENCY_KEY_REUSED } from '@/lib/api/idempotency-key';
import { testStamp } from '@/lib/test/stamp';
import { registerRedo, type ItemWarranty } from '@/lib/treatment-plans/plan-warranties-api';
import type { TreatmentPlanItem } from '@/lib/treatment-plans/treatment-plans-api';
import { RegisterRedoModal } from './register-redo-modal';

jest.mock('../../lib/treatment-plans/plan-warranties-api', () => ({
  ...jest.requireActual('../../lib/treatment-plans/plan-warranties-api'),
  registerRedo: jest.fn(),
}));
const mockedRedo = jest.mocked(registerRedo);

const item = { id: 'item-1', planId: 'plan-1', status: 'DONE', performedLocationId: null } as TreatmentPlanItem;
const saved = { id: 'item-2', planId: 'plan-1' } as TreatmentPlanItem;
const warranty: ItemWarranty = {
  itemId: 'item-1',
  warrantyUntil: '2027-10-20',
  warrantyActive: true,
  warrantyConditions: null,
  redoItemId: null,
  redoPlanId: null,
};
const expired: ItemWarranty = { ...warranty, warrantyUntil: '2026-01-05', warrantyActive: false };

function renderModal(overrides: Partial<React.ComponentProps<typeof RegisterRedoModal>> = {}) {
  const props: React.ComponentProps<typeof RegisterRedoModal> = {
    open: true,
    onOpenChange: jest.fn(),
    token: 'tok',
    item,
    warranty,
    subject: 'Resina · diente 16',
    role: 'DENTIST',
    stamp: testStamp(),
    onSaved: jest.fn(),
    ...overrides,
  };
  render(<RegisterRedoModal {...props} />);
  return props;
}

const submit = () => screen.getByRole('button', { name: 'Registrar' });

describe('RegisterRedoModal (DX-217)', () => {
  beforeEach(() => {
    mockedRedo.mockReset().mockResolvedValue(saved);
  });

  it('en garantía dice que no se cobra y manda el motivo; ni a un ADMIN le ofrece «No cobrarlo»', async () => {
    const user = userEvent.setup();
    const props = renderModal({ role: 'ADMIN' });
    expect(screen.getByText('Resina · diente 16')).toBeInTheDocument();
    expect(screen.getByText('En garantía hasta 20/10/2027: no se cobra.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Motivo'), 'DEBONDING');
    await user.click(submit());
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith(saved));
    expect(mockedRedo).toHaveBeenCalledWith('tok', 'plan-1', 'item-1', { reason: 'DEBONDING' }, expect.any(String));
  });

  it('sin motivo no envía: el error va junto al campo, que recibe el foco', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.click(submit());
    const reason = screen.getByLabelText('Motivo');
    expect(reason).toHaveFocus();
    expect(reason).toHaveAccessibleDescription('Elige el motivo del retratamiento.');
    expect(mockedRedo).not.toHaveBeenCalled();
  });

  it('«Otro» exige la nota', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.selectOptions(screen.getByLabelText('Motivo'), 'OTHER');
    await user.type(screen.getByLabelText('Nota'), '   ');
    await user.click(submit());
    expect(screen.getByText('Explica el motivo cuando eliges «Otro».')).toBeInTheDocument();
    expect(screen.getByLabelText('Nota')).toHaveFocus();
    expect(mockedRedo).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Nota'), 'Cambio de color');
    await user.click(submit());
    await waitFor(() =>
      expect(mockedRedo.mock.calls[0][3]).toEqual({ reason: 'OTHER', reasonNote: 'Cambio de color' }),
    );
  });

  it.each([
    [expired, 'La garantía venció el 05/01/2026: se cobra al precio de hoy.'],
    [{ ...expired, warrantyUntil: null }, 'Este tratamiento no tiene garantía: se cobra al precio de hoy.'],
  ])('sin garantía vigente avisa de que se cobra y la dentista no puede evitarlo', (w, text) => {
    renderModal({ warranty: w });
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('un ADMIN lo deja sin cobro fuera de garantía, con una nota obligatoria', async () => {
    const user = userEvent.setup();
    renderModal({ role: 'ADMIN', warranty: expired });
    await user.selectOptions(screen.getByLabelText('Motivo'), 'FRACTURE');
    await user.click(screen.getByRole('checkbox', { name: /^No cobrarlo/ }));
    expect(screen.getByRole('status')).toHaveTextContent('No se cobra, por decisión de la administración.');
    await user.click(submit());
    expect(screen.getByText('Explica por qué no se cobra sin garantía vigente.')).toBeInTheDocument();
    expect(mockedRedo).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Nota'), 'Cortesía');
    await user.click(submit());
    await waitFor(() =>
      expect(mockedRedo.mock.calls[0][3]).toEqual({ reason: 'FRACTURE', reasonNote: 'Cortesía', waive: true }),
    );
  });

  it('un fallo se dice en el modal y el reintento repite la clave; con la clave ya usada, otra', async () => {
    const user = userEvent.setup();
    const props = renderModal();
    mockedRedo.mockRejectedValueOnce(new ApiError(409, 'Este tratamiento ya tiene un retratamiento registrado.'));
    await user.selectOptions(screen.getByLabelText('Motivo'), 'FAILURE');
    await user.click(submit());
    expect(await screen.findByText('Este tratamiento ya tiene un retratamiento registrado.')).toBeInTheDocument();
    expect(props.onSaved).not.toHaveBeenCalled();
    mockedRedo.mockRejectedValueOnce(new ApiError(422, 'Clave repetida', { code: IDEMPOTENCY_KEY_REUSED }));
    await user.click(submit());
    await waitFor(() => expect(mockedRedo).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(submit());
    await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
    const keys = mockedRedo.mock.calls.map((c) => c[4]);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });
});
