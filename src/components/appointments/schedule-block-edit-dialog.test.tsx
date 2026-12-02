import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { typeDate } from './date-segments-for-tests';
import { ScheduleBlockEditDialog } from './schedule-block-edit-dialog';
import { ApiError } from '@/lib/api/client';
import {
  getReservedSeries,
  updateReservedSeries,
  updateScheduleBlock,
  type ScheduleBlock,
} from '@/lib/appointments/schedule-blocks-api';
import { listAppointmentTypes } from '@/lib/appointments/appointment-types-api';
import { testAgendaClock } from '@/lib/test/sede-clock';

configure({ asyncUtilTimeout: 5_000 });

jest.mock('../../lib/appointments/schedule-blocks-api', () => ({
  getReservedSeries: jest.fn(),
  updateReservedSeries: jest.fn(),
  updateScheduleBlock: jest.fn(),
}));
jest.mock('../../lib/appointments/appointment-types-api', () => ({
  listAppointmentTypes: jest.fn(),
}));
const mockedUpdate = updateScheduleBlock as jest.MockedFunction<typeof updateScheduleBlock>;
const mockedSeries = getReservedSeries as jest.MockedFunction<typeof getReservedSeries>;
const mockedUpdateSeries = updateReservedSeries as jest.MockedFunction<typeof updateReservedSeries>;
const mockedTypes = listAppointmentTypes as jest.MockedFunction<typeof listAppointmentTypes>;

/** Reloj de pruebas (UTC, 24 h). */
const CLOCK = testAgendaClock();
const DAY = '2031-03-04'; // martes
const at = (day: string, hhmm: string) => `${day}T${hhmm}:00.000Z`;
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

function block(overrides: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'b-1',
    tenantId: 't1',
    providerId: 'prov-1',
    locationId: null,
    start: at(DAY, '15:00'),
    end: at(DAY, '15:30'),
    kind: 'RESERVED',
    allowsBooking: false,
    note: 'Urgencias',
    reservedForTypeIds: ['urg'],
    releaseAtMinute: 660,
    reservedForTypes: [],
    releaseAt: null,
    released: false,
    seriesId: null,
    createdById: 'u1',
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function renderEdit(b: ScheduleBlock) {
  const onSaved = jest.fn();
  const onRemove = jest.fn();
  render(
    <ScheduleBlockEditDialog
      open
      onOpenChange={jest.fn()}
      token="tok"
      block={b}
      clock={CLOCK}
      onSaved={onSaved}
      onRemove={onRemove}
    />,
  );
  return { onSaved, onRemove };
}

async function setTime(label: string, digits: string) {
  const [hour] = within(screen.getByRole('group', { name: label })).getAllByRole('spinbutton');
  await userEvent.click(hour);
  await userEvent.keyboard(digits);
}

describe('ScheduleBlockEditDialog (DX-471)', () => {
  beforeEach(() => {
    mockedUpdate.mockReset().mockResolvedValue({} as never);
    mockedUpdateSeries.mockReset().mockResolvedValue({} as never);
    mockedSeries.mockReset().mockResolvedValue({
      id: 's-1',
      seriesId: 's-1',
      locationId: null,
      providerId: 'prov-1',
      timeZone: 'UTC',
      fromDate: DAY,
      untilDate: '2031-04-29',
      weekdays: [2, 4],
      startMinute: 900,
      endMinute: 930,
      reservedForTypeIds: ['urg'],
      releaseAtMinute: 660,
      note: 'Urgencias',
      upcoming: 16,
    });
    mockedTypes
      .mockReset()
      .mockResolvedValue([typeOf('lim', 'Limpieza', false), typeOf('urg', 'Consulta de urgencia', true)]);
  });

  it('un reservado suelto: horas, tipos y liberación precargados; guarda con PATCH del bloque', async () => {
    const { onSaved } = renderEdit(block());
    expect(screen.getByRole('dialog', { name: 'Editar hueco reservado' })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: /Consulta de urgencia/ })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Este día y los siguientes de la serie' })).not.toBeInTheDocument();
    await setTime('Hora de fin', '1600');
    await userEvent.click(screen.getByRole('checkbox', { name: /Limpieza/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockedUpdate).toHaveBeenCalledWith('tok', 'b-1', {
      start: at(DAY, '15:00'),
      end: at(DAY, '16:00'),
      note: 'Urgencias',
      reservedForTypeIds: ['urg', 'lim'],
      releaseAtMinute: 660,
      confirmAffected: false,
    });
  });

  it('con citas debajo: 409, lo dice y confirma con «Guardar igualmente»', async () => {
    mockedUpdate.mockRejectedValueOnce(
      new ApiError(409, 'Hay 1 cita en ese horario. Las citas no se borran: revísalas y confirma el bloqueo.', {}),
    );
    const { onSaved } = renderEdit(block());
    await screen.findByRole('checkbox', { name: /Consulta de urgencia/ });
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByRole('dialog', { name: 'Hay citas en ese horario' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar igualmente' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockedUpdate.mock.calls[1][2]).toMatchObject({ confirmAffected: true });
  });

  it('de una serie: «Este día y los siguientes» lee la regla y guarda la serie desde ese día', async () => {
    const { onSaved, onRemove } = renderEdit(block({ seriesId: 's-1' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Este día y los siguientes de la serie' }));
    expect(await screen.findByRole('checkbox', { name: 'Jueves' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Viernes' }));
    await typeDate(userEvent, 'Repetir hasta (incluido)', '2031-05-27');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockedUpdate).not.toHaveBeenCalled();
    expect(mockedUpdateSeries).toHaveBeenCalledWith('tok', 's-1', {
      fromDate: DAY,
      untilDate: '2031-05-27',
      weekdays: [2, 4, 5],
      startMinute: 900,
      endMinute: 930,
      reservedForTypeIds: ['urg'],
      releaseAtMinute: 660,
      note: 'Urgencias',
      confirmAffected: false,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Quitar desde este día' }));
    expect(onRemove).toHaveBeenCalledWith('series', DAY);
  });

  it('si la serie no carga, error con reintento y no se puede guardar la serie', async () => {
    mockedSeries.mockRejectedValueOnce(new Error('boom'));
    renderEdit(block({ seriesId: 's-1' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Este día y los siguientes de la serie' }));
    expect(await screen.findByText(/No pudimos leer la serie/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /reintentar/i }));
    expect(await screen.findByRole('checkbox', { name: 'Jueves' })).toBeChecked();
  });

  it('un almuerzo: horas, «Permitir agendar» y nota; «Quitar bloqueo» avisa a la agenda', async () => {
    const { onSaved, onRemove } = renderEdit(
      block({ kind: 'LUNCH', allowsBooking: true, note: null, reservedForTypeIds: [], releaseAtMinute: null }),
    );
    expect(screen.getByRole('dialog', { name: 'Editar: Almuerzo' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Permitir agendar encima (con aviso)'));
    await userEvent.type(screen.getByLabelText('Nota (opcional)'), 'Equipo');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockedUpdate).toHaveBeenCalledWith('tok', 'b-1', {
      start: at(DAY, '15:00'),
      end: at(DAY, '15:30'),
      note: 'Equipo',
      allowsBooking: false,
      confirmAffected: false,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Quitar bloqueo' }));
    expect(onRemove).toHaveBeenCalledWith('one', DAY);
  });
});
