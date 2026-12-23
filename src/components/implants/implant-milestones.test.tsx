import { render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '@/lib/api/client';
import {
  addImplantMilestone,
  getImplantCatalog,
  listPatientImplants,
  registerImplant,
  voidImplantMilestone,
} from '@/lib/implants/implants-api';
import { listLocations } from '@/lib/locations/locations-api';
import { getPatientRecalls, listRecallTypes, setPatientRecall } from '@/lib/recall/recall-api';
import { makeImplant, makeMilestone, tokenFor } from '@/lib/test/implants';
import { clinicLocation } from '@/lib/test/locations';
import { setupUser } from '@/lib/test/user';
import { PatientImplantsTab } from './patient-implants-tab';

jest.mock('../../lib/implants/implants-api', () => ({
  ...jest.requireActual('../../lib/implants/implants-api'),
  listPatientImplants: jest.fn(),
  registerImplant: jest.fn(),
  addImplantMilestone: jest.fn(),
  voidImplantMilestone: jest.fn(),
  getImplantCatalog: jest.fn(),
}));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/recall/recall-api', () => ({
  ...jest.requireActual('../../lib/recall/recall-api'),
  listRecallTypes: jest.fn(),
  getPatientRecalls: jest.fn(),
  setPatientRecall: jest.fn(),
}));

const mockedList = jest.mocked(listPatientImplants);
const mockedAdd = jest.mocked(addImplantMilestone);
const mockedVoid = jest.mocked(voidImplantMilestone);
const mockedRegister = jest.mocked(registerImplant);
const mockedTypes = jest.mocked(listRecallTypes);
const mockedRecalls = jest.mocked(getPatientRecalls);
const mockedSetRecall = jest.mocked(setPatientRecall);

const DENTIST = tokenFor('DENTIST', 'u-dentist');
const RECEPTION = tokenFor('RECEPTION', 'u-rec');
const TIMELINE = 'Hitos de implante del diente 36';

const checkup = {
  id: 'type-control',
  name: 'Control',
  systemKey: 'CHECKUP',
  active: true,
  sortOrder: 1,
  defaultIntervalMonths: 6,
} as Awaited<ReturnType<typeof listRecallTypes>>[number];

function renderTab(token = DENTIST) {
  return render(<PatientImplantsTab token={token} patientId="p1" />);
}

describe('Hitos del implante (DX-296)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(getImplantCatalog).mockResolvedValue([]);
    jest.mocked(listLocations).mockResolvedValue([clinicLocation({ locale: 'de-DE', hourCycle: 'h23' })]);
  });

  it('un implante sin hitos: «Colocado» y «Sin hitos registrados»; un pilar no muestra línea de tiempo', async () => {
    mockedList.mockResolvedValue([makeImplant(), makeImplant({ id: 'i2', kind: 'ABUTMENT', toothNumber: '46' })]);
    renderTab();
    const tooth36 = await screen.findByRole('list', { name: 'Implantes del diente 36' });
    expect(tooth36).toHaveTextContent('Colocado');
    expect(within(tooth36).getByText('Sin hitos registrados')).toBeInTheDocument();
    const tooth46 = screen.getByRole('list', { name: 'Implantes del diente 46' });
    expect(tooth46).not.toHaveTextContent('Sin hitos registrados');
    expect(within(tooth46).queryByRole('button', { name: /añadir hito/i })).not.toBeInTheDocument();
  });

  it('torque y carga prevista en la ficha, con el formato de la sede', async () => {
    mockedList.mockResolvedValue([makeImplant({ insertionTorqueNcm: 35.5, loadingProtocol: 'EARLY' })]);
    renderTab();
    expect(await screen.findByText('35,5 Ncm')).toBeInTheDocument();
    expect(screen.getByText('Temprana')).toBeInTheDocument();
  });

  it('la línea de tiempo en orden, con el anulado tachado y su motivo', async () => {
    mockedList.mockResolvedValue([
      makeImplant({
        status: 'FAILED',
        milestones: [
          makeMilestone({ id: 'h1', kind: 'LOADING', prosthesisType: 'SCREW_RETAINED', occurredOn: '2026-11-01' }),
          makeMilestone({
            id: 'h2',
            voidedAt: '2026-12-02T10:00:00.000Z',
            voidedByName: 'Dra. Laura Ruiz',
            voidReason: 'Fecha equivocada',
          }),
          makeMilestone({ id: 'h3', kind: 'FAILED', occurredOn: '2026-12-10', note: 'Periimplantitis' }),
        ],
      }),
    ]);
    renderTab();
    const items = within(await screen.findByRole('list', { name: TIMELINE })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Carga · Prótesis atornillada');
    expect(items[1]).toHaveAttribute('data-status', 'VOIDED');
    expect(items[1]).toHaveTextContent('Motivo: Fecha equivocada');
    expect(within(items[1]).queryByRole('button')).not.toBeInTheDocument();
    expect(items[2]).toHaveTextContent('Fracasado');
    expect(items[2]).toHaveTextContent('Motivo: Periimplantitis');
  });

  it('RECEPTION ve los hitos sin poder añadir ni anular', async () => {
    mockedList.mockResolvedValue([makeImplant({ milestones: [makeMilestone()] })]);
    renderTab(RECEPTION);
    await screen.findByRole('list', { name: TIMELINE });
    expect(screen.queryByRole('button', { name: /hito|anular|acciones/i })).not.toBeInTheDocument();
  });

  it('un odontólogo que no lo registró añade hitos, pero no anula los de otra persona', async () => {
    mockedList.mockResolvedValue([makeImplant({ milestones: [makeMilestone()] })]);
    renderTab(tokenFor('DENTIST', 'u-otro'));
    await screen.findByRole('list', { name: TIMELINE });
    expect(screen.getByRole('button', { name: 'Añadir hito a implante del diente 36' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Anular/ })).not.toBeInTheDocument();
  });

  it('la carga exige el tipo de prótesis; al guardar cambia el estado y ofrece programar el control', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([makeImplant()]);
    mockedAdd.mockResolvedValue(
      makeImplant({
        status: 'LOADED',
        milestones: [makeMilestone({ kind: 'LOADING', prosthesisType: 'OVERDENTURE' })],
      }),
    );
    mockedTypes.mockResolvedValue([checkup]);
    mockedRecalls.mockResolvedValue({ recalls: [], contacts: [], phoneReview: null } as never);
    mockedSetRecall.mockResolvedValue({ recalls: [], contacts: [], phoneReview: null, recallUpdates: [] } as never);
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Añadir hito a implante del diente 36' }));
    const dialog = await screen.findByRole('dialog', { name: 'Añadir hito' });
    await user.selectOptions(within(dialog).getByLabelText('Hito'), 'LOADING');
    const submit = within(dialog).getByRole('button', { name: 'Guardar hito' });
    expect(submit).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText('Tipo de prótesis'), 'OVERDENTURE');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    expect(mockedAdd).toHaveBeenCalledWith(
      DENTIST,
      'impl-1',
      expect.objectContaining({ kind: 'LOADING', prosthesisType: 'OVERDENTURE' }),
    );
    const occurredOn = mockedAdd.mock.calls[0][2].occurredOn;
    expect(await screen.findByText('Cargado')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Programar control' }));
    const recall = await screen.findByRole('dialog', { name: 'Recall de control' });
    await user.click(within(recall).getByRole('button', { name: 'Guardar recall' }));
    expect(mockedSetRecall).toHaveBeenCalledWith(
      DENTIST,
      'p1',
      'type-control',
      expect.objectContaining({ intervalMonths: 6, lastDoneAt: occurredOn }),
    );
    expect(await screen.findByText('Control programado.')).toBeInTheDocument();
  });

  it('sin recall de control activo lo dice, en vez de abrir un diálogo que fallaría', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([makeImplant()]);
    mockedAdd.mockResolvedValue(makeImplant({ milestones: [makeMilestone()] }));
    mockedTypes.mockResolvedValue([{ ...checkup, active: false }]);
    mockedRecalls.mockResolvedValue({ recalls: [], contacts: [], phoneReview: null } as never);
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Añadir hito a implante del diente 36' }));
    const dialog = await screen.findByRole('dialog', { name: 'Añadir hito' });
    await user.selectOptions(within(dialog).getByLabelText('Hito'), 'CONTROL');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar hito' }));
    await user.click(await screen.findByRole('button', { name: 'Programar control' }));
    expect(await screen.findByText(/no tiene activo el recall de control/)).toBeInTheDocument();
  });

  it('el 400 de la API sale en el formulario y no se pierde lo escrito', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([makeImplant()]);
    mockedAdd.mockRejectedValue(new ApiError(400, 'La fecha del hito no puede ser anterior a la colocación'));
    renderTab();
    await user.click(await screen.findByRole('button', { name: 'Añadir hito a implante del diente 36' }));
    const dialog = await screen.findByRole('dialog', { name: 'Añadir hito' });
    await user.type(within(dialog).getByLabelText('Nota (opcional)'), 'Cicatrización correcta');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar hito' }));
    expect(await within(dialog).findByText(/no puede ser anterior a la colocación/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nota (opcional)')).toHaveValue('Cicatrización correcta');
  });

  it('marcar fracasado exige motivo; con el implante terminado ya no se ofrece otra vez', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([makeImplant()]);
    mockedAdd.mockResolvedValue(
      makeImplant({ status: 'FAILED', milestones: [makeMilestone({ kind: 'FAILED', note: 'Movilidad' })] }),
    );
    renderTab();
    const actions = await screen.findByRole('button', { name: 'Acciones de implante del diente 36' });
    await user.click(actions);
    await user.click(await screen.findByRole('menuitem', { name: 'Marcar retirado o fracasado' }));
    const dialog = await screen.findByRole('dialog', { name: 'Marcar retirado o fracasado' });
    await user.selectOptions(within(dialog).getByLabelText('Qué ha pasado'), 'FAILED');
    const submit = within(dialog).getByRole('button', { name: 'Guardar' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Motivo'), 'Movilidad');
    await user.click(submit);
    expect(mockedAdd).toHaveBeenCalledWith(
      DENTIST,
      'impl-1',
      expect.objectContaining({ kind: 'FAILED', note: 'Movilidad', prosthesisType: undefined }),
    );
    expect(await screen.findByText('Motivo: Movilidad')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Programar control' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Acciones de implante del diente 36' }));
    expect(await screen.findByRole('menuitem', { name: 'Anular' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Marcar retirado o fracasado' })).not.toBeInTheDocument();
  });

  it('anular un hito pide motivo y pinta el estado que devuelve la API', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([
      makeImplant({
        status: 'LOADED',
        milestones: [makeMilestone({ kind: 'LOADING', prosthesisType: 'CEMENT_RETAINED' })],
      }),
    ]);
    mockedVoid.mockResolvedValue(
      makeImplant({
        milestones: [
          makeMilestone({
            kind: 'LOADING',
            prosthesisType: 'CEMENT_RETAINED',
            voidedAt: '2026-12-02T10:00:00.000Z',
            voidReason: 'Otro diente',
          }),
        ],
      }),
    );
    renderTab();
    await user.click(await screen.findByRole('button', { name: /^Anular carga del .* de implante del diente 36$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anular hito' });
    await user.type(within(dialog).getByLabelText('Motivo de la anulación'), 'Otro diente');
    await user.click(within(dialog).getByRole('button', { name: 'Anular hito' }));
    expect(mockedVoid).toHaveBeenCalledWith(DENTIST, 'impl-1', 'hito-1', 'Otro diente');
    expect(await screen.findByText(/Motivo: Otro diente/)).toBeInTheDocument();
    expect(screen.getByText('Colocado')).toBeInTheDocument();
  });

  it('el alta envía torque y carga de un implante; en un pilar ni se piden ni se envían', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue([]);
    mockedRegister.mockResolvedValue(makeImplant());
    renderTab();
    await user.click(await screen.findByRole('button', { name: /registrar implante/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar implante' });
    await user.type(within(dialog).getByLabelText('Diente (FDI)'), '36');
    await user.type(within(dialog).getByLabelText('Fabricante'), 'Straumann');
    await user.type(within(dialog).getByLabelText('Referencia (REF)'), 'R');
    await user.type(within(dialog).getByLabelText('Lote'), 'L');
    await user.type(within(dialog).getByLabelText(/^Torque de inserción/), '35,5');
    await user.selectOptions(within(dialog).getByLabelText(/^Carga prevista/), 'DELAYED');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar implante' }));
    expect(mockedRegister).toHaveBeenLastCalledWith(
      DENTIST,
      'p1',
      expect.objectContaining({ insertionTorqueNcm: 35.5, loadingProtocol: 'DELAYED' }),
    );
    await user.click(await screen.findByRole('button', { name: /registrar implante/i }));
    const second = await screen.findByRole('dialog', { name: 'Registrar implante' });
    await user.type(within(second).getByLabelText(/^Torque de inserción/), '35');
    await user.selectOptions(within(second).getByLabelText('Tipo de componente'), 'ABUTMENT');
    expect(within(second).queryByLabelText(/^Torque/)).not.toBeInTheDocument();
    await user.type(within(second).getByLabelText('Diente (FDI)'), '36');
    await user.type(within(second).getByLabelText('Fabricante'), 'Straumann');
    await user.type(within(second).getByLabelText('Referencia (REF)'), 'R');
    await user.type(within(second).getByLabelText('Lote'), 'L');
    await user.click(within(second).getByRole('button', { name: 'Registrar implante' }));
    expect(mockedRegister).toHaveBeenLastCalledWith(
      DENTIST,
      'p1',
      expect.objectContaining({ kind: 'ABUTMENT', insertionTorqueNcm: undefined, loadingProtocol: undefined }),
    );
  });
});
