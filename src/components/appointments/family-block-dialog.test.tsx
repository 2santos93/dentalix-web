import { render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { FamilyBlockDialog, type FamilyBlockAnchor } from './family-block-dialog';
import { ApiError } from '@/lib/api/client';
import { listAppointmentTypes } from '@/lib/appointments/appointment-types-api';
import {
  confirmFamilyBlock,
  listFamilyMembers,
  searchFamilyBlock,
  type FamilyBlockOpenings,
  type FamilyBlockOption,
  type FamilyMember,
} from '@/lib/appointments/family-block-api';
import { listStaff } from '@/lib/appointments/staff-api';
import { listChairs } from '@/lib/chairs/chairs-api';
import { listLocations } from '@/lib/locations/locations-api';
import { caracasSede } from '@/lib/test/sede-clock';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/appointments/family-block-api', () => ({
  ...jest.requireActual('../../lib/appointments/family-block-api'),
  listFamilyMembers: jest.fn(),
  searchFamilyBlock: jest.fn(),
  confirmFamilyBlock: jest.fn(),
}));
jest.mock('../../lib/appointments/appointment-types-api', () => ({ listAppointmentTypes: jest.fn() }));
jest.mock('../../lib/appointments/staff-api', () => ({ listStaff: jest.fn() }));
jest.mock('../../lib/chairs/chairs-api', () => ({ listChairs: jest.fn() }));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), warning: jest.fn(), error: jest.fn(), info: jest.fn() } }));

const mockedMembers = jest.mocked(listFamilyMembers);
const mockedSearch = jest.mocked(searchFamilyBlock);
const mockedConfirm = jest.mocked(confirmFamilyBlock);

const sede = caracasSede();
const DAY = '2031-03-10';
/** 13:00Z = 9:00 a. m. en Caracas. */
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

const son: FamilyMember = {
  patientId: 'son',
  firstName: 'Tomás',
  lastName: 'Rojas',
  nextAppointment: null,
  overdueRecall: { recallId: 'r1', recallTypeName: 'Limpieza semestral', dueAt: '2031-01-10', appointmentTypeId: 't1' },
};
const daughter: FamilyMember = {
  patientId: 'daughter',
  firstName: 'Sofía',
  lastName: 'Rojas',
  nextAppointment: {
    appointmentId: 'a9',
    start: at('18:00'),
    locationId: sede.id,
    locationName: sede.name,
    timeZone: 'America/Caracas',
    familyBlockId: null,
  },
  overdueRecall: null,
};
const anchor: FamilyBlockAnchor = {
  id: 'apt-1',
  start: at('13:00'),
  end: at('13:30'),
  providerId: 'prov-1',
  locationId: sede.id,
};
const option: FamilyBlockOption = {
  start: at('13:30'),
  end: at('14:00'),
  adjacent: true,
  slots: [{ patientId: 'son', providerId: 'prov-1', chair: null, start: at('13:30'), end: at('14:00') }],
};
const openings = (over: Partial<FamilyBlockOpenings> = {}): FamilyBlockOpenings => ({
  timeZone: 'America/Caracas',
  consecutive: [option],
  parallel: [],
  truncated: false,
  defaultHours: false,
  holidays: [],
  ...over,
});

function renderDialog(withAnchor = true) {
  const handlers = { onOpenChange: jest.fn(), onCreated: jest.fn(), onStale: jest.fn() };
  render(
    <FamilyBlockDialog
      token="tok"
      patient={{ id: 'mother', name: 'Claudia Rojas' }}
      anchor={withAnchor ? anchor : undefined}
      {...handlers}
    />,
  );
  return handlers;
}

describe('FamilyBlockDialog (DX-563)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedMembers.mockReset().mockResolvedValue([son, daughter]);
    mockedSearch.mockReset().mockResolvedValue(openings());
    mockedConfirm.mockReset();
    jest.mocked(listAppointmentTypes).mockResolvedValue([
      { id: 't1', name: 'Limpieza', durationMinutes: 30, isActive: true },
      { id: 't2', name: 'Consulta', durationMinutes: 45, isActive: true },
    ] as never);
    jest.mocked(listStaff).mockResolvedValue([
      { userId: 'prov-1', fullName: 'Dra. Ana Ríos', role: 'DENTIST', locationIds: null },
      { userId: 'prov-2', fullName: 'Dr. Luis Gómez', role: 'DENTIST', locationIds: [sede.id] },
      { userId: 'prov-3', fullName: 'Dra. Otra Sede', role: 'DENTIST', locationIds: ['otra'] },
      { userId: 'rec', fullName: 'Rita Recepción', role: 'RECEPTION', locationIds: null },
    ]);
    jest.mocked(listChairs).mockResolvedValue([]);
    jest.mocked(listLocations).mockResolvedValue([sede]);
  });

  it('desde una cita: próxima cita o control vencido, busca en su día y crea las citas', async () => {
    const user = setupUser();
    const { onCreated } = renderDialog();
    const tomas = await screen.findByRole('checkbox', { name: 'Tomás Rojas' });
    expect(tomas).toHaveAccessibleDescription(/Control vencido: Limpieza semestral/);
    expect(screen.getByRole('checkbox', { name: 'Sofía Rojas' })).toHaveAccessibleDescription(/Próxima cita: .*2:00 p/);
    // Solo quien atiende en la sede, con el de la cita ya marcado.
    expect(screen.getByRole('checkbox', { name: 'Dra. Ana Ríos' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Dr. Luis Gómez' })).not.toBeChecked();
    expect(screen.queryByText('Dra. Otra Sede')).toBeNull();
    expect(screen.queryByText('Rita Recepción')).toBeNull();

    await user.click(tomas);
    // El tipo sale del control vencido.
    expect(screen.getByLabelText('Tipo de cita de Tomás Rojas')).toHaveValue('t1');
    await user.click(screen.getByRole('button', { name: 'Buscar huecos' }));
    expect(await screen.findByRole('heading', { name: '1 hueco para todos' })).toHaveFocus();
    expect(mockedSearch).toHaveBeenCalledWith(
      'tok',
      {
        anchorAppointmentId: 'apt-1',
        members: [{ patientId: 'son', appointmentTypeId: 't1' }],
        providerIds: ['prov-1'],
        from: DAY,
        to: DAY,
      },
      sede.id,
    );
    const consecutive = screen.getByTestId('family-consecutive');
    expect(within(consecutive).getByText('Junto a la cita')).toBeInTheDocument();
    expect(within(screen.getByTestId('family-parallel')).getByText(/hace falta otro profesional/)).toBeInTheDocument();

    const created = { familyBlockId: 'fb', appointments: [{ id: 'n1', warnings: [], warningCodes: [] }] } as never;
    mockedConfirm.mockResolvedValue(created);
    await user.click(within(consecutive).getByRole('button', { name: /^Agendar seguidas el lunes, 10 de marzo/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(mockedConfirm).toHaveBeenCalledWith(
      'tok',
      {
        anchorAppointmentId: 'apt-1',
        members: [{ patientId: 'son', appointmentTypeId: 't1', providerId: 'prov-1', start: at('13:30') }],
      },
      sede.id,
    );
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('1 cita agendada'));
  });

  it('valida pacientes y tipo antes de buscar', async () => {
    const user = setupUser();
    renderDialog();
    await user.click(await screen.findByRole('button', { name: 'Buscar huecos' }));
    expect(screen.getByText('Elige al menos un paciente.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Sofía Rojas' }));
    expect(screen.getByText('Elige el tipo de cita.')).toBeInTheDocument();
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('desde la ficha: el paciente viene marcado, hay fechas y hacen falta dos', async () => {
    const user = setupUser();
    renderDialog(false);
    expect(await screen.findByRole('checkbox', { name: 'Claudia Rojas' })).toBeChecked();
    expect(screen.getByRole('group', { name: 'Pacientes' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Tipo de cita de Claudia Rojas'), 't2');
    await user.click(screen.getByRole('button', { name: 'Buscar huecos' }));
    expect(screen.getByText('Elige al menos 2 pacientes.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Tomás Rojas' }));
    await user.click(screen.getByRole('checkbox', { name: 'Dr. Luis Gómez' }));
    await user.click(screen.getByRole('button', { name: 'Buscar huecos' }));
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(1));
    const input = mockedSearch.mock.calls[0][1];
    expect(input).not.toHaveProperty('anchorAppointmentId');
    expect(input.members).toEqual([
      { patientId: 'mother', appointmentTypeId: 't2' },
      { patientId: 'son', appointmentTypeId: 't1' },
    ]);
    expect(input.providerIds).toEqual(['prov-1', 'prov-2']);
    // Con profesionales de sobra, vacío es que no hay hueco.
    expect(
      await within(screen.getByTestId('family-parallel')).findByText('No hay huecos a la vez con estos profesionales.'),
    ).toBeInTheDocument();
  });

  it('cambiar un dato descarta los huecos encontrados', async () => {
    const user = setupUser();
    renderDialog();
    await user.click(await screen.findByRole('checkbox', { name: 'Tomás Rojas' }));
    await user.click(screen.getByRole('button', { name: 'Buscar huecos' }));
    await screen.findByTestId('family-consecutive');
    await user.selectOptions(screen.getByLabelText('Tipo de cita de Tomás Rojas'), 't2');
    expect(screen.queryByTestId('family-consecutive')).toBeNull();
  });

  it('409: dice quién no cabe y por qué, y vuelve a buscar', async () => {
    const user = setupUser();
    const { onCreated } = renderDialog();
    await user.click(await screen.findByRole('checkbox', { name: 'Tomás Rojas' }));
    await user.click(screen.getByRole('button', { name: 'Buscar huecos' }));
    mockedConfirm.mockRejectedValue(
      new ApiError(409, 'No caben', {
        code: 'APPOINTMENT_FAMILY_BLOCK_CONFLICT',
        familyBlockConflicts: [
          {
            patientId: 'son',
            start: option.start,
            end: option.end,
            reasons: [{ code: 'PROVIDER_OVERLAP', message: 'El profesional ya tiene otra cita.' }],
          },
        ],
      }),
    );
    await user.click(await screen.findByRole('button', { name: /^Agendar seguidas/ }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se agendó ninguna cita');
    expect(alert).toHaveTextContent(/Tomás Rojas.*El profesional ya tiene otra cita\./);
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(2));
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('la cita de partida cambió: avisa a la agenda', async () => {
    const user = setupUser();
    const { onStale } = renderDialog();
    await user.click(await screen.findByRole('checkbox', { name: 'Tomás Rojas' }));
    await user.click(screen.getByRole('button', { name: 'Buscar huecos' }));
    mockedConfirm.mockRejectedValue(
      new ApiError(409, 'La cita cambió. Recarga la agenda.', { code: 'APPOINTMENT_FAMILY_BLOCK_STALE' }),
    );
    await user.click(await screen.findByRole('button', { name: /^Agendar seguidas/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La cita cambió');
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  it('error al cargar con reintento, y vacío sin familia', async () => {
    const user = setupUser();
    mockedMembers.mockRejectedValueOnce(new ApiError(500, 'Error del servidor')).mockResolvedValueOnce([]);
    renderDialog();
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Sin familia registrada')).toBeInTheDocument();
  });
});
