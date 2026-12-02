import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { clearSegments, dateGroup, typeDate, typeTime } from './date-segments-for-tests';
import { ScheduleBlockDialog } from './schedule-block-dialog';
import { ApiError } from '@/lib/api/client';
import {
  createReservedSeries,
  createScheduleBlock,
  listAffectedAppointments,
  type SavedScheduleBlock,
} from '@/lib/appointments/schedule-blocks-api';
import { clinicLocation } from '@/lib/test/locations';
import { testAgendaClock } from '@/lib/test/sede-clock';
import { listAppointmentTypes } from '@/lib/appointments/appointment-types-api';

// Los campos de fecha y hora por segmentos (react-aria) hacen el formulario más
// pesado en jsdom: con la máquina cargada, 1 s de espera de `findBy` se quedaba corto
// (mismo arreglo que perio-exam-editor). No cambia ninguna aserción.
configure({ asyncUtilTimeout: 5_000 });

/** Reloj de la sede de pruebas (UTC, 24 h): estas pruebas no tratan del reloj. */
const CLOCK = testAgendaClock();

jest.mock('../../lib/appointments/schedule-blocks-api', () => ({
  createScheduleBlock: jest.fn(),
  createReservedSeries: jest.fn(),
  listAffectedAppointments: jest.fn(),
}));
jest.mock('../../lib/appointments/appointment-types-api', () => ({
  listAppointmentTypes: jest.fn(),
}));
const mockedCreate = createScheduleBlock as jest.MockedFunction<typeof createScheduleBlock>;
const mockedAffected = listAffectedAppointments as jest.MockedFunction<typeof listAffectedAppointments>;
const mockedSeries = createReservedSeries as jest.MockedFunction<typeof createReservedSeries>;
const mockedTypes = listAppointmentTypes as jest.MockedFunction<typeof listAppointmentTypes>;
const typeOf = (id: string, name: string, isUrgent: boolean) => ({
  id,
  tenantId: 't1',
  name,
  durationMinutes: 30,
  color: isUrgent ? '#DC2626' : '#16A34A',
  active: true,
  isUrgent,
  preVisitInstructions: [],
  createdAt: '',
  updatedAt: '',
});

const tokenWithLoc = (loc: string[]): string => {
  const b64url = (value: string) =>
    btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64url('{"alg":"HS256"}')}.${b64url(
    JSON.stringify({ sub: 'u1', role: 'RECEPTION', loc }),
  )}.firma`;
};

const DAY = '2031-03-04';
const staff = [
  { userId: 'prov-1', fullName: 'Dra. Ana Ríos', role: 'DENTIST' as const, locationIds: null },
  { userId: 'prov-2', fullName: 'Dr. Luis Gómez', role: 'DENTIST' as const, locationIds: null },
];
const locations = [
  clinicLocation({ id: 'loc-1', name: 'Sede principal', address: null, country: 'VE' as const, isActive: true, timeZone: 'America/Caracas', createdAt: '' }),
  clinicLocation({ id: 'loc-2', name: 'Sede Norte', address: null, country: 'VE' as const, isActive: true, timeZone: 'America/Caracas', createdAt: '' }),
];
const created = { id: 'b-1' } as SavedScheduleBlock;
const local = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`).toISOString();

function renderDialog(props: Partial<React.ComponentProps<typeof ScheduleBlockDialog>> = {}) {
  const onCreated = jest.fn();
  render(
    <ScheduleBlockDialog clock={CLOCK}
      open
      onOpenChange={jest.fn()}
      token="tok"
      staff={staff}
      locations={locations}
      activeLocationId="loc-1"
      defaultDate={DAY}
      defaultProviderId="prov-2"
      onCreated={onCreated}
      {...props}
    />,
  );
  return onCreated;
}

/** «Liberar a partir de» es un `TimeField` (segmentos hora/minuto, 24 h en `es`). */
async function typeReleaseAt(digits: string) {
  const [hour] = within(screen.getByRole('group', { name: 'Liberar a partir de (opcional)' })).getAllByRole('spinbutton');
  await userEvent.click(hour);
  await userEvent.keyboard(digits);
}

describe('ScheduleBlockDialog (DX-122)', () => {
  beforeEach(() => {
    mockedCreate.mockReset().mockResolvedValue(created);
    mockedAffected.mockReset().mockResolvedValue({ items: [], total: 0 });
  });

  it('bloquea las vacaciones de un profesional en días completos, en todas las sedes', async () => {
    const onCreated = renderDialog();
    await typeDate(userEvent, 'Hasta (incluido)', '2031-03-07');
    await userEvent.type(screen.getByLabelText('Nota (opcional)'), 'Congreso');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    const range = { start: local(DAY, '00:00'), end: local('2031-03-08', '00:00') };
    expect(mockedAffected).toHaveBeenCalledWith('tok', { ...range, providerId: 'prov-2', locationId: undefined });
    expect(mockedCreate).toHaveBeenCalledWith('tok', {
      ...range,
      providerId: 'prov-2',
      locationId: undefined,
      kind: 'VACATION',
      allowsBooking: false,
      note: 'Congreso',
      confirmAffected: false,
    });
  });

  it('un almuerzo de la sede: por horas y deja agendar (con aviso)', async () => {
    renderDialog();
    await userEvent.click(screen.getByLabelText('Toda la sede'));
    await userEvent.selectOptions(screen.getByLabelText('Motivo'), 'LUNCH');
    expect(screen.getByLabelText('Permitir agendar encima (con aviso)')).toBeChecked();
    expect(screen.getByLabelText('Días completos')).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(mockedCreate.mock.calls[0][1]).toMatchObject({
      locationId: 'loc-1',
      start: local(DAY, '13:00'),
      end: local(DAY, '14:00'),
      kind: 'LUNCH',
      allowsBooking: true,
    });
    expect(mockedCreate.mock.calls[0][1]).not.toHaveProperty('providerId');
  });

  it('si hay citas dentro, las lista y solo crea al confirmar', async () => {
    mockedAffected.mockResolvedValue({
      total: 3,
      items: [
      {
        id: 'apt-1',
        locationId: 'loc-1',
        providerId: 'prov-2',
        start: local(DAY, '10:00'),
        end: local(DAY, '10:30'),
        status: 'SCHEDULED',
        patientFirstName: 'María',
        patientLastName: 'López',
      },
      ],
    });
    const onCreated = renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));

    const list = await screen.findByRole('list', { name: 'Citas dentro del bloqueo' });
    expect(within(list).getByText('María López')).toBeInTheDocument();
    expect(screen.getByText(/No se borran ni se mueven/)).toBeInTheDocument();
    // La API devuelve las primeras: del resto, cuántas faltan.
    expect(screen.getByText('y 2 citas más.')).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();

    // «Volver» deja cambiar el rango sin empezar de cero.
    await userEvent.click(screen.getByRole('button', { name: 'Volver y cambiar el bloqueo' }));
    expect(screen.getByLabelText('Motivo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    await screen.findByRole('list', { name: 'Citas dentro del bloqueo' });

    await userEvent.click(screen.getByRole('button', { name: 'Bloquear igualmente' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(mockedCreate.mock.calls[0][1]).toMatchObject({ confirmAffected: true });
    expect(mockedAffected).toHaveBeenCalledTimes(2);
  });

  it('un odontólogo solo bloquea su agenda: sin elegir alcance ni profesional', () => {
    renderDialog({ ownProviderId: 'prov-1' });
    expect(screen.queryByLabelText('Toda la sede')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Profesional')).toBeDisabled();
    expect(screen.getByLabelText('Profesional')).toHaveValue('prov-1');
  });

  it('valida el rango sin llamar a la API y enseña el error del servidor', async () => {
    renderDialog();
    await userEvent.click(screen.getByLabelText('Días completos'));
    await typeTime(userEvent, 'Hora de fin', '12:00');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText(/posterior al inicio/)).toBeInTheDocument();
    expect(mockedAffected).not.toHaveBeenCalled();

    await typeTime(userEvent, 'Hora de fin', '15:00');
    mockedCreate.mockRejectedValue(
      new ApiError(403, 'x', { messages: ['Solo puedes bloquear o cambiar tu propia agenda.'] }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText('Solo puedes bloquear o cambiar tu propia agenda.')).toBeInTheDocument();
  });

  it('un 403 técnico de la API («Insufficient role») se enseña en español', async () => {
    mockedCreate.mockRejectedValue(new ApiError(403, 'Insufficient role'));
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(
      await screen.findByText(/No tienes permiso para hacer esto/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Insufficient role')).not.toBeInTheDocument();
  });

  it('sin validación nativa del navegador: fechas vacías dan el mensaje propio', async () => {
    renderDialog();
    await clearSegments(userEvent, 'Desde');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText('Completa el profesional o la sede, y las fechas.')).toBeInTheDocument();
    expect(within(dateGroup('Desde')).getAllByRole('spinbutton')[0]).not.toHaveAttribute('aria-required', 'true');
  });

  it('miembro acotado a sedes: sin «Todas las sedes» y el bloqueo de profesional lleva sede (DX-089)', async () => {
    const token = tokenWithLoc(['loc-1', 'loc-2']);
    const onCreated = renderDialog({ token });
    const select = screen.getByLabelText('Sede');
    expect(within(select).queryByRole('option', { name: 'Todas las sedes' })).not.toBeInTheDocument();
    expect(select).toHaveValue('loc-1');
    expect(
      screen.getByText('Como tu acceso está acotado a sedes, el bloqueo debe tener sede.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(mockedCreate).toHaveBeenCalledWith(
      token,
      expect.objectContaining({ providerId: 'prov-2', locationId: 'loc-1' }),
    );
  });

  it('miembro acotado sin sede activa: propone la primera permitida', async () => {
    renderDialog({ token: tokenWithLoc(['loc-2']), activeLocationId: null });
    expect(screen.getByLabelText('Sede')).toHaveValue('loc-1');
  });

  it('sin restricción conserva «Todas las sedes» y no muestra el aviso', () => {
    renderDialog();
    expect(screen.getByRole('option', { name: 'Todas las sedes' })).toBeInTheDocument();
    expect(screen.getByLabelText('Sede')).toHaveValue('');
    expect(screen.queryByText(/acotado a sedes/)).not.toBeInTheDocument();
  });

  it('miembro acotado sin sedes disponibles: avisa, deshabilita y no pide nada (DX-089)', async () => {
    renderDialog({ token: tokenWithLoc(['loc-1']), locations: [], activeLocationId: null });
    expect(screen.getByText('No tienes ninguna sede disponible para el bloqueo.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bloquear' })).toBeDisabled();
    expect(mockedAffected).not.toHaveBeenCalled();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('miembro acotado con sede activa obsoleta: envía la primera permitida (DX-089)', async () => {
    const token = tokenWithLoc(['loc-1']);
    const onCreated = renderDialog({ token, activeLocationId: 'loc-borrada' });
    expect(screen.getByLabelText('Sede')).toHaveValue('loc-1');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(mockedCreate).toHaveBeenCalledWith(token, expect.objectContaining({ locationId: 'loc-1' }));
  });
});

describe('ScheduleBlockDialog — hueco reservado (DX-446)', () => {
  beforeEach(() => {
    mockedCreate.mockReset().mockResolvedValue(created);
    mockedAffected.mockReset().mockResolvedValue({ items: [], total: 0 });
    mockedTypes
      .mockReset()
      .mockResolvedValue([typeOf('lim', 'Limpieza', false), typeOf('urg', 'Consulta de urgencia', true)]);
  });

  it('«Reservado para…»: urgencias marcadas, sede obligatoria y «Liberar a partir de»', async () => {
    const onCreated = renderDialog();
    await userEvent.selectOptions(screen.getByLabelText('Motivo'), 'RESERVED');
    const urgent = await screen.findByRole('checkbox', { name: /Consulta de urgencia/ });
    expect(urgent).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Limpieza/ })).not.toBeChecked();
    // Un reservado es de una sede: no se ofrece «Todas las sedes».
    expect(screen.queryByRole('option', { name: 'Todas las sedes' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Permitir agendar encima (con aviso)')).not.toBeInTheDocument();
    await typeReleaseAt('1100');
    await userEvent.type(screen.getByLabelText('Nota (opcional)'), 'Urgencias');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(mockedCreate.mock.calls[0][1]).toMatchObject({
      providerId: 'prov-2',
      locationId: 'loc-1',
      start: local(DAY, '15:00'),
      end: local(DAY, '15:30'),
      kind: 'RESERVED',
      allowsBooking: false,
      reservedForTypeIds: ['urg'],
      releaseAtMinute: 660,
      note: 'Urgencias',
    });
  });

  it('sin tipos marcados o con la liberación tras el inicio, no envía', async () => {
    renderDialog();
    await userEvent.selectOptions(screen.getByLabelText('Motivo'), 'RESERVED');
    await userEvent.click(await screen.findByRole('checkbox', { name: /Consulta de urgencia/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText(/Marca al menos un tipo/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: /Limpieza/ }));
    await typeReleaseAt('1600');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText(/tiene que ser antes de la hora de inicio/)).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('si los tipos no cargan, el campo se cambia por un error con reintento', async () => {
    mockedTypes.mockRejectedValueOnce(new Error('boom'));
    renderDialog();
    await userEvent.selectOptions(screen.getByLabelText('Motivo'), 'RESERVED');
    expect(await screen.findByText('Tipos no disponibles')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /reintentar/i }));
    expect(await screen.findByRole('checkbox', { name: /Consulta de urgencia/ })).toBeChecked();
  });
});

describe('ScheduleBlockDialog — reservado recurrente (DX-471)', () => {
  const series = { id: 's-1', seriesId: 's-1' } as Awaited<ReturnType<typeof createReservedSeries>>;
  beforeEach(() => {
    mockedCreate.mockReset();
    mockedSeries.mockReset().mockResolvedValue(series);
    mockedTypes
      .mockReset()
      .mockResolvedValue([typeOf('lim', 'Limpieza', false), typeOf('urg', 'Consulta de urgencia', true)]);
  });

  it('«Repetir cada semana»: días marcados (el del día por omisión), hasta y la regla en minutos de la sede', async () => {
    const onCreated = renderDialog();
    await userEvent.selectOptions(screen.getByLabelText('Motivo'), 'RESERVED');
    await screen.findByRole('checkbox', { name: /Consulta de urgencia/ });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Repetir cada semana' }));
    // 2031-03-04 es martes: viene marcado; se añade el jueves con el teclado.
    expect(screen.getByRole('checkbox', { name: 'Martes' })).toBeChecked();
    screen.getByRole('checkbox', { name: 'Jueves' }).focus();
    await userEvent.keyboard(' ');
    await typeDate(userEvent, 'Repetir hasta (incluido)', '2031-04-29');
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(series));
    expect(mockedCreate).not.toHaveBeenCalled();
    expect(mockedSeries).toHaveBeenCalledWith('tok', {
      providerId: 'prov-2',
      locationId: 'loc-1',
      fromDate: DAY,
      untilDate: '2031-04-29',
      weekdays: [2, 4],
      startMinute: 900,
      endMinute: 930,
      reservedForTypeIds: ['urg'],
      releaseAtMinute: null,
      note: null,
      confirmAffected: false,
    });
  });

  it('sin días marcados no envía; con citas en algún día pide confirmar y reenvía con confirmAffected', async () => {
    mockedSeries.mockRejectedValueOnce(
      new ApiError(409, 'Hay 2 citas en ese horario. Las citas no se borran: revísalas y confirma el bloqueo.'),
    );
    renderDialog();
    await userEvent.selectOptions(screen.getByLabelText('Motivo'), 'RESERVED');
    await screen.findByRole('checkbox', { name: /Consulta de urgencia/ });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Repetir cada semana' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Martes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText('Marca al menos un día de la semana.')).toBeInTheDocument();
    expect(mockedSeries).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Martes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByRole('dialog', { name: 'Hay citas en ese horario' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bloquear igualmente' }));
    await waitFor(() => expect(mockedSeries).toHaveBeenCalledTimes(2));
    expect(mockedSeries.mock.calls[1][1]).toMatchObject({ confirmAffected: true });
  });
});
