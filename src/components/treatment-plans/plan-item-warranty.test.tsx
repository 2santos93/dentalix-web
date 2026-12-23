import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { testStamp } from '@/lib/test/stamp';
import type { PlanWarranties } from '@/lib/treatment-plans/plan-warranties-api';
import type { TreatmentPlanItem } from '@/lib/treatment-plans/treatment-plans-api';
import { ItemWarrantyLine, type ItemWarrantyContext } from './plan-item-warranty';

const done = {
  id: 'i1',
  planId: 'plan-1',
  status: 'DONE',
  performedLocationId: null,
  cancellationFeeAppointmentId: null,
  redoWaivedAmount: null,
} as TreatmentPlanItem;
const redoItem = { ...done, id: 'i2', status: 'ACCEPTED', redoOfItemId: 'i1', redoWaivedAmount: 100 } as TreatmentPlanItem;

const ofDone = (over: Partial<PlanWarranties['items'][number]> = {}): PlanWarranties => ({
  planId: 'plan-1',
  items: [
    {
      itemId: 'i1',
      warrantyUntil: '2027-10-20',
      warrantyActive: true,
      warrantyConditions: 'Con controles al día.',
      redoItemId: null,
      redoPlanId: null,
      ...over,
    },
  ],
  redos: [],
});

function renderLine(item: TreatmentPlanItem, warranties: PlanWarranties | null, over: Partial<ItemWarrantyContext> = {}) {
  const context = { warranties, onRegisterRedo: jest.fn(), onViewPlan: jest.fn(), ...over };
  const view = render(
    <ItemWarrantyLine
      item={item}
      itemRef={{ tooth: '16', procedure: 'Resina', position: null }}
      context={context}
      money={(n) => `USD ${n}`}
      stamp={testStamp()}
    />,
  );
  return { ...view, context };
}

const registerButton = () => screen.queryByRole('button', { name: /^Registrar retratamiento/ });

describe('ItemWarrantyLine (DX-217)', () => {
  it('vigente: hasta cuándo, sus condiciones y registrar el retratamiento', async () => {
    const { context } = renderLine(done, ofDone());
    expect(screen.getByText('En garantía hasta 20/10/2027')).toBeInTheDocument();
    expect(screen.getByText('Condiciones: Con controles al día.')).toBeInTheDocument();
    await userEvent.click(registerButton()!);
    expect(context.onRegisterRedo).toHaveBeenCalledWith(done);
    expect(registerButton()).toHaveAccessibleName(/diente 16/);
  });

  it('vencida lo dice; sin garantía no hay chip, pero sí se registra', () => {
    const { unmount } = renderLine(done, ofDone({ warrantyActive: false }));
    expect(screen.getByText('Garantía vencida')).toBeInTheDocument();
    unmount();
    renderLine(done, ofDone({ warrantyUntil: null, warrantyActive: false }));
    expect(screen.queryByText(/garantía/i)).not.toBeInTheDocument();
    expect(registerButton()).toBeInTheDocument();
  });

  it('recepción ve la garantía sin poder registrar; el cargo por inasistencia tampoco se repite', () => {
    const { unmount } = renderLine(done, ofDone(), { onRegisterRedo: undefined });
    expect(screen.getByText('En garantía hasta 20/10/2027')).toBeInTheDocument();
    expect(registerButton()).not.toBeInTheDocument();
    unmount();
    renderLine({ ...done, cancellationFeeAppointmentId: 'a1' }, ofDone());
    expect(registerButton()).not.toBeInTheDocument();
  });

  it('con un retratamiento ya registrado no se ofrece otro; si quedó en otro plan, enlaza a él', async () => {
    const { unmount } = renderLine(done, ofDone({ redoItemId: 'i2', redoPlanId: 'plan-1' }));
    expect(screen.getByText('Ya tiene un retratamiento registrado.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();
    const { context } = renderLine(done, ofDone({ redoItemId: 'i2', redoPlanId: 'plan-2' }));
    await userEvent.click(screen.getByRole('button', { name: /^Ver plan/ }));
    expect(context.onViewPlan).toHaveBeenCalledWith('plan-2');
  });

  it('el retratamiento dice de qué, por qué y cuánto no se cobró; sin motivo (recepción), lo omite', () => {
    const original = {
      itemId: 'i1',
      planId: 'plan-1',
      procedureName: 'Resina',
      completedOn: '2026-10-20',
      performedByName: 'Dra. Laura Gómez',
    };
    const redo = { itemId: 'i2', reason: 'DEBONDING' as const, reasonNote: 'Al comer', courtesy: false, original };
    const { unmount } = renderLine(redoItem, { planId: 'plan-1', items: [], redos: [redo] });
    expect(screen.getByText('Retratamiento de: Resina (20/10/2026, Dra. Laura Gómez)')).toBeInTheDocument();
    expect(screen.getByText('Motivo: Descementado o desprendido · Al comer')).toBeInTheDocument();
    expect(screen.getByText('Sin cobro · valor no cobrado: USD 100')).toBeInTheDocument();
    unmount();
    renderLine(redoItem, {
      planId: 'plan-1',
      items: [],
      redos: [{ ...redo, reason: null, reasonNote: null, courtesy: true }],
    });
    expect(screen.queryByText(/^Motivo/)).not.toBeInTheDocument();
    expect(screen.getByText('Sin cobro por cortesía · valor no cobrado: USD 100')).toBeInTheDocument();
  });

  it('mientras las garantías cargan, un ítem normal no añade nada y el sin cobro lo dice', () => {
    const { container, unmount } = renderLine(done, null);
    expect(container).toBeEmptyDOMElement();
    unmount();
    renderLine(redoItem, null);
    expect(screen.getByText('Sin cobro · valor no cobrado: USD 100')).toBeInTheDocument();
  });
});
