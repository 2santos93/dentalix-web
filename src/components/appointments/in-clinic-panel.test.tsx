import { getCheckoutChecklist } from '@/lib/appointments/checkout-checklist';
import { clearSessionStore } from '@/lib/session/session-store';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { InClinicPanel } from './in-clinic-panel';
import { PatientFlowActions, usePatientFlow } from './patient-flow-actions';
import { useInClinic, type InClinicState } from './use-in-clinic';
import {
  getInClinic,
  undoArrival,
  type CompletedWithoutTimesItem,
  type InClinicItem,
  type InClinicView,
} from '@/lib/appointments/patient-flow';
import { updateAppointment } from '@/lib/appointments/appointments-api';
import { ApiError, apiErrorFromBody } from '@/lib/api/client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { tokenFor } from '@/lib/test/prescriptions';
import { setActiveLocationId } from '@/lib/locations/location-store';
import type { ClinicRole } from '@/lib/me/me-api';
import { listLocations, type ClinicLocation } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';

jest.mock('../../lib/appointments/checkout-checklist', () => ({
  ...jest.requireActual('../../lib/appointments/checkout-checklist'),
  getCheckoutChecklist: jest.fn(),
}));
jest.mock('../../lib/appointments/patient-flow', () => ({
  ...jest.requireActual('../../lib/appointments/patient-flow'),
  getInClinic: jest.fn(),
  undoArrival: jest.fn(),
}));
jest.mock('../../lib/appointments/appointments-api', () => ({
  ...jest.requireActual('../../lib/appointments/appointments-api'),
  updateAppointment: jest.fn(),
}));
jest.mock('../../lib/locations/locations-api', () => ({
  listLocations: jest.fn(),
}));
jest.mock('sonner', () => ({
  toast: { success: jest.fn(), warning: jest.fn(), error: jest.fn(), info: jest.fn(), dismiss: jest.fn() },
}));
const mockedGet = getInClinic as jest.MockedFunction<typeof getInClinic>;
const mockedUndo = undoArrival as jest.MockedFunction<typeof undoArrival>;
const mockedUpdate = updateAppointment as jest.MockedFunction<typeof updateAppointment>;
const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;
const sede = (id: string): ClinicLocation => clinicLocation({ id, name: id });

function item(overrides: Partial<InClinicItem> & { appointmentId: string }): InClinicItem {
  return {
    patientId: `p-${overrides.appointmentId}`,
    patientFirstName: 'Ana',
    patientLastName: 'Ríos',
    providerId: 'dent-1',
    providerName: 'Dra. Lina',
    chairId: null,
    chair: null,
    start: '2026-10-19T13:00:00.000Z',
    end: '2026-10-19T13:30:00.000Z',
    status: 'ARRIVED',
    arrivedAt: '2026-10-19T12:50:00.000Z',
    seatedAt: null,
    readyForCheckoutAt: null,
    minutesInStatus: 12,
    waitedMinutes: 12,
    punctuality: 'ON_TIME',
    orthoBalance: { hasOverdue: false, overdueDays: null },
    membership: null,
    medicalAlerts: {
      hasCriticalAlert: false,
      requiresPremedication: false,
      anamnesisStatus: 'CURRENT',
      alerts: [],
      anamnesisReviewedAt: '2026-09-01T00:00:00.000Z',
    },
    planItemsReservedElsewhere: [],
    urgent: false,
    walkIn: false,
    overbooked: false,
    triageFlags: [],
    triageNote: null,
    turnNumber: null,
    arrivalSource: null,
    checkInPending: [],
    ...overrides,
  };
}

function view(overrides: Partial<InClinicView> = {}): InClinicView {
  return {
    date: '2026-10-19',
    locationId: 'loc-1',
    timeZone: 'America/Caracas',
    locale: 'de-DE',
    hourCycle: 'h23',
    now: '2026-10-19T13:02:00.000Z',
    scope: 'LOCATION',
    waiting: [],
    inChair: [],
    readyForCheckout: [],
    completedWithoutTimes: [],
    ...overrides,
  };
}

/** El panel con el hook real de datos y del flujo, como en la agenda. */
function Harness({ role }: { role: ClinicRole }) {
  const state = useInClinic('T');
  const runner = usePatientFlow('T', state.reload);
  return (
    <>
      <InClinicPanel state={state} role={role} runner={runner} />
      {runner.overbookDialog}
    </>
  );
}

function staticState(overrides: Partial<InClinicState>): InClinicState {
  return { view: null, loading: false, error: null, localeMissing: null, noLocation: false, reload: jest.fn(), ...overrides };
}
const noRunner = { pendingId: null, run: jest.fn() };

describe('InClinicPanel: «Ya llegué» del paciente (DX-265)', () => {
  it('marca distinta y sus pendientes en quien llegó por su cuenta; nada en la llegada de recepción', () => {
    const self = item({
      appointmentId: 'a1',
      arrivalSource: 'SEDE_QR',
      checkInPending: ['ANAMNESIS', 'LATE'],
    });
    const staff = item({ appointmentId: 'a2' });
    render(
      <InClinicPanel
        state={staticState({ view: view({ waiting: [self, staff] }) })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    const marks = screen.getAllByTestId('in-clinic-self-check-in');
    expect(marks).toHaveLength(1);
    expect(marks[0].closest('[data-appointment-id]')).toHaveAttribute('data-appointment-id', 'a1');
    expect(marks[0]).toHaveTextContent('Llegó por su cuenta · QR');
    const list = screen.getByRole('list', { name: 'Pendiente con Ana Ríos antes de sentarse' });
    expect(list).toHaveTextContent('Anamnesis');
    expect(list).toHaveTextContent('Llegó tarde');
  });

  it('por el enlace y sin pendientes: solo la marca', () => {
    render(
      <InClinicPanel
        state={staticState({
          view: view({ waiting: [item({ appointmentId: 'a1', arrivalSource: 'PATIENT_LINK' })] }),
        })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    expect(screen.getByTestId('in-clinic-self-check-in')).toHaveTextContent('Llegó por su cuenta · enlace');
    expect(screen.queryByRole('list', { name: /pendiente con/i })).not.toBeInTheDocument();
  });
});

describe('InClinicPanel: atendidas hoy sin tiempos (DX-275)', () => {
  const done = (overrides: Partial<CompletedWithoutTimesItem> & { appointmentId: string }): CompletedWithoutTimesItem => ({
    patientId: `p-${overrides.appointmentId}`,
    patientFirstName: 'Ana',
    patientLastName: 'Rondón',
    providerId: 'dent-1',
    providerName: 'Dra. Lina',
    start: '2026-10-19T13:00:00.000Z',
    end: '2026-10-19T13:30:00.000Z',
    arrivedAt: null,
    seatedAt: null,
    readyForCheckoutAt: null,
    timingIssue: 'WITHOUT_TIMES',
    missingMarks: ['ARRIVED', 'IN_CHAIR', 'READY_FOR_CHECKOUT'],
    ...overrides,
  });

  it('una línea con el recuento y, al abrirla, cada cita con lo que le falta; sin tocar las marcas de DX-265', async () => {
    const self = item({ appointmentId: 'a1', arrivalSource: 'SEDE_QR', checkInPending: ['ANAMNESIS'] });
    render(
      <InClinicPanel
        state={staticState({
          view: view({
            waiting: [self],
            completedWithoutTimes: [
              done({ appointmentId: 'c1' }),
              done({
                appointmentId: 'c2',
                patientFirstName: 'Luis',
                patientLastName: 'Guerra',
                timingIssue: 'INCOHERENT',
                missingMarks: [],
                arrivedAt: '2026-10-19T08:00:00.000Z',
                seatedAt: '2026-10-19T13:00:00.000Z',
                readyForCheckoutAt: '2026-10-19T13:30:00.000Z',
              }),
            ],
          }),
        })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    // Las marcas de DX-265 siguen en su sitio.
    expect(screen.getByTestId('in-clinic-self-check-in')).toHaveTextContent('Llegó por su cuenta · QR');
    // Las atendidas no cuentan como pacientes en la clínica.
    expect(screen.getByTestId('in-clinic-count')).toHaveTextContent('1 paciente');
    const block = screen.getByTestId('in-clinic-without-times');
    expect(screen.getByTestId('in-clinic-without-times-count')).toHaveTextContent('2 citas de hoy sin tiempos');
    expect(block).not.toHaveAttribute('open');
    await userEvent.click(screen.getByText('2 citas de hoy sin tiempos'));
    expect(block).toHaveAttribute('open');
    const rows = within(block).getAllByTestId('in-clinic-without-times-item');
    expect(rows[0]).toHaveTextContent('Ana Rondón');
    expect(rows[0]).toHaveTextContent('Sin tiempos');
    expect(rows[0]).toHaveTextContent('Falta: llegada, sillón, listo para cobrar');
    expect(rows[0]).toHaveTextContent('Dra. Lina');
    expect(rows[1]).toHaveTextContent('Tiempos incoherentes');
    expect(rows[1]).toHaveTextContent('Tiene las tres horas, pero no cuadran.');
  });

  it('una sola: en singular; ninguna: nada', () => {
    const { unmount } = render(
      <InClinicPanel
        state={staticState({ view: view({ completedWithoutTimes: [done({ appointmentId: 'c1', missingMarks: ['READY_FOR_CHECKOUT'] })] }) })}
        role="DENTIST"
        runner={noRunner}
      />,
    );
    expect(screen.getByTestId('in-clinic-without-times-count')).toHaveTextContent('1 cita de hoy sin tiempos');
    expect(screen.getByTestId('in-clinic-without-times-item')).toHaveTextContent('Falta: listo para cobrar');
    unmount();
    render(<InClinicPanel state={staticState({ view: view() })} role="RECEPTION" runner={noRunner} />);
    expect(screen.queryByTestId('in-clinic-without-times')).not.toBeInTheDocument();
  });
});

describe('InClinicPanel: turno del día (DX-588)', () => {
  it('chip «Turno N» en la tarjeta de quien tiene turno; nada en quien no', () => {
    const withTurn = item({ appointmentId: 'a1', turnNumber: 7 });
    const withoutTurn = item({ appointmentId: 'a2', turnNumber: null });
    render(
      <InClinicPanel
        state={staticState({ view: view({ waiting: [withTurn], inChair: [withoutTurn] }) })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    const turns = screen.getAllByTestId('in-clinic-turn');
    expect(turns).toHaveLength(1);
    expect(turns[0]).toHaveTextContent('Turno 7');
    expect(turns[0].closest('[data-appointment-id]')).toHaveAttribute('data-appointment-id', 'a1');
  });
});

describe('InClinicPanel: sillón y «Mover a…» (DX-492)', () => {
  const chair = { id: 'ch-1', name: 'Sillón 1', active: true };
  const seated = item({ appointmentId: 'a1', chairId: 'ch-1', chair });

  it('muestra el sillón de quien lo tiene y nada de quien no', () => {
    render(
      <InClinicPanel
        state={staticState({ view: view({ waiting: [seated, item({ appointmentId: 'a2' })] }) })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    const chairs = screen.getAllByTestId('in-clinic-chair');
    expect(chairs).toHaveLength(1);
    expect(chairs[0]).toHaveTextContent('Sillón 1');
  });

  it('un sillón desactivado se dice', () => {
    render(
      <InClinicPanel
        state={staticState({
          view: view({ waiting: [{ ...seated, chair: { ...chair, active: false } }] }),
        })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    expect(screen.getByTestId('in-clinic-chair')).toHaveTextContent('Sillón 1 (inactivo)');
  });

  it('DX-538-bis: el fallo de un paso se pinta junto a esa cita, dentro de la hoja', () => {
    const failing = {
      pendingId: null,
      run: jest.fn(),
      error: { appointmentId: 'a2', message: 'La cita ya cambió de estado.', retry: null },
    };
    render(
      <InClinicPanel
        state={staticState({ view: view({ waiting: [seated, item({ appointmentId: 'a2' })] }) })}
        role="RECEPTION"
        runner={failing}
      />,
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('La cita ya cambió de estado.');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('«Mover a…» solo con sesión', () => {
    const state = staticState({ view: view({ waiting: [seated] }) });
    const name = /Mover a… la cita de Ana Ríos/;
    const { rerender } = render(<InClinicPanel state={state} role="RECEPTION" runner={noRunner} />);
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    rerender(<InClinicPanel state={state} role="RECEPTION" runner={noRunner} token="T" />);
    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });
});

describe('InClinicPanel (DX-200)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setActiveLocationId('loc-1');
  });

  it('agrupa en espera / en sillón / listo para cobrar, con minutos y color por puntualidad', async () => {
    mockedGet.mockResolvedValue(
      view({
        waiting: [
          item({ appointmentId: 'a1' }),
          item({
            appointmentId: 'a2',
            patientFirstName: 'Berta',
            punctuality: 'LATE',
            minutesInStatus: 4,
            arrivedAt: '2026-10-19T13:03:00.000Z',
          }),
        ],
        inChair: [item({ appointmentId: 'a3', status: 'IN_CHAIR', punctuality: 'VERY_LATE', minutesInStatus: 2 })],
        readyForCheckout: [item({ appointmentId: 'a4', status: 'READY_FOR_CHECKOUT', minutesInStatus: 7 })],
      }),
    );
    render(<Harness role="RECEPTION" />);

    const waiting = await screen.findByTestId('in-clinic-group-waiting');
    expect(within(waiting).getByRole('heading', { name: /En espera/ })).toBeInTheDocument();
    const rows = within(waiting).getAllByTestId('in-clinic-item');
    expect(rows.map((r) => r.getAttribute('data-punctuality'))).toEqual(['ON_TIME', 'LATE']);
    expect(within(rows[0]).getByText('Espera 12 min')).toBeInTheDocument();
    // La hora de la cita y de la llegada, en la zona de la sede; la
    // puntualidad también en texto (no solo color).
    expect(within(rows[0]).getByText('Cita 09:00 · Dra. Lina')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Llegó 09:03 · hasta 5 min tarde')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('in-clinic-group-inChair')).getByText('En sillón 2 min'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('in-clinic-group-readyForCheckout')).getByText('Por cobrar 7 min'),
    ).toBeInTheDocument();
    expect(screen.getByText('4 pacientes')).toBeInTheDocument();
  });

  it('DX-470 (QA): una llegada sin cita no muestra puntualidad («tarde») ni su color', () => {
    render(
      <InClinicPanel
        state={staticState({
          view: view({
            waiting: [
              item({
                appointmentId: 'u1',
                urgent: true,
                walkIn: true,
                punctuality: 'LATE',
                minutesInStatus: 3,
                arrivedAt: '2026-10-19T13:03:00.000Z',
              }),
              item({ appointmentId: 'n1', patientFirstName: 'Berta', punctuality: 'LATE', arrivedAt: '2026-10-19T13:03:00.000Z' }),
            ],
          }),
        })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    const [walkIn, normal] = screen.getAllByTestId('in-clinic-item');
    expect(walkIn).not.toHaveTextContent(/tarde/i);
    expect(within(walkIn).getByText(/^Llegó \d{1,2}:\d{2}/)).toBeInTheDocument();
    expect(walkIn).not.toHaveAttribute('data-punctuality');
    const badge = within(walkIn).getByText('Espera 3 min');
    expect(badge).not.toHaveAttribute('data-status');
    expect(normal).toHaveTextContent(/hasta 5 min tarde/);
  });

  it('DX-470: la urgencia sin cita sale con su insignia, sus señales y la nota', () => {
    render(
      <InClinicPanel
        state={staticState({
          view: view({
            waiting: [
              item({
                appointmentId: 'u1',
                urgent: true,
                walkIn: true,
                overbooked: true,
                triageFlags: ['PAIN', 'SWELLING'],
                triageNote: 'Muela 36',
              }),
              item({ appointmentId: 'n1', patientFirstName: 'Berta' }),
            ],
          }),
        })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    const [urgent, normal] = screen.getAllByTestId('in-clinic-item');
    const triage = within(urgent).getByRole('list', { name: 'Señales de triaje de Ana Ríos' });
    expect(within(triage).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Urgencia',
      'Sin cita',
      'Sobrecupo',
      'Dolor',
      'Inflamación',
    ]);
    expect(within(urgent).getByText('Muela 36')).toBeInTheDocument();
    expect(within(normal).queryByTestId('in-clinic-triage')).not.toBeInTheDocument();
  });

  it('in-clinic panel shows 12 h for an h12 location and 24 h for an h23 location', () => {
    const waiting = [item({ appointmentId: 'a1', start: '2026-10-19T19:00:00.000Z', arrivedAt: '2026-10-19T18:55:00.000Z' })];
    const { unmount } = render(
      <InClinicPanel
        state={staticState({ view: view({ timeZone: 'America/New_York', locale: 'en-US', hourCycle: 'h12', waiting }) })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    expect(screen.getByText('Cita 3:00 p. m. · Dra. Lina')).toBeInTheDocument();
    expect(screen.getByText('Llegó 2:55 p. m. · a tiempo')).toBeInTheDocument();
    unmount();
    clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente
    render(
      <InClinicPanel
        state={staticState({ view: view({ timeZone: 'Asia/Tokyo', locale: 'ja-JP', hourCycle: 'h23', waiting }) })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    expect(screen.getByText('Cita 04:00 · Dra. Lina')).toBeInTheDocument();
    expect(screen.getByText('Llegó 03:55 · a tiempo')).toBeInTheDocument();
  });

  it('in-clinic panel without format shows SedeConfigError locale', async () => {
    const reload = jest.fn();
    const noFormat = view({
      locale: null as unknown as string,
      hourCycle: null as unknown as 'h23',
      waiting: [item({ appointmentId: 'a1' })],
    });
    render(<InClinicPanel state={staticState({ view: noFormat, reload })} role="RECEPTION" runner={noRunner} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Falta un dato de la sede');
    expect(alert).toHaveTextContent(
      'No se pudo saber el formato regional o el reloj de la sede. Vuelve a intentarlo o revisa la sede en Ajustes → Sedes.',
    );
    // Ninguna hora con otro formato ni otro reloj.
    expect(screen.queryByTestId('in-clinic-item')).not.toBeInTheDocument();
    await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(reload).toHaveBeenCalled();
  });

  it('a 409 LOCATION_LOCALE_REQUIRED is the location section, not «No se pudo cargar»', async () => {
    useAuthStore.setState({ accessToken: tokenFor('ADMIN') });
    try {
      mockedGet.mockRejectedValue(
        apiErrorFromBody(
          409,
          {
            statusCode: 409,
            error: 'Conflict',
            code: 'LOCATION_LOCALE_REQUIRED',
            message: 'Configura el formato regional y el reloj de la sede y vuelve a intentarlo.',
            locationId: 'sede-sin-reloj',
          },
          null,
        ),
      );
      render(<Harness role="ADMIN" />);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Falta un dato de la sede');
      // El texto es el de la API (spec §10); nunca el genérico de carga.
      expect(alert).toHaveTextContent('Configura el formato regional y el reloj de la sede y vuelve a intentarlo.');
      expect(alert).not.toHaveTextContent('No se pudo cargar');
      expect(within(alert).getByRole('link', { name: 'Configurar sede' })).toHaveAttribute(
        'href',
        '/settings/sedes?sede=sede-sin-reloj',
      );
      mockedGet.mockResolvedValue(view());
      await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByText('Nadie en espera')).toBeInTheDocument();
    } finally {
      useAuthStore.setState({ accessToken: null });
    }
  });

  it('another load error keeps the generic section', async () => {
    mockedGet.mockRejectedValue(new ApiError(500, 'boom'));
    render(<Harness role="ADMIN" />);
    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent('Falta un dato de la sede');
    expect(within(alert).queryByRole('link', { name: 'Configurar sede' })).not.toBeInTheDocument();
  });

  it('vacío: «Nadie en espera»', async () => {
    mockedGet.mockResolvedValue(view());
    render(<Harness role="ADMIN" />);
    expect(await screen.findByText('Nadie en espera')).toBeInTheDocument();
  });

  it('carga: esqueleto; error sin datos: reintentar en la sección', async () => {
    mockedGet.mockRejectedValueOnce(new Error('caído')).mockResolvedValueOnce(view());
    render(<Harness role="ADMIN" />);
    expect(screen.getByTestId('in-clinic-loading')).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar quién está en la clínica.');
    await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Nadie en espera')).toBeInTheDocument();
  });

  it('en «Todas las sedes» con varias sedes pide elegir una y no pide el panel', async () => {
    setActiveLocationId(null);
    mockedLocations.mockResolvedValue([sede('loc-1'), sede('loc-2')]);
    render(<Harness role="ADMIN" />);
    expect(await screen.findByText('Elige una sede para ver quién está en la clínica.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Elegir sede' })).toBeInTheDocument();
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it('a pantalla completa sin sede: estado vacío con «Elegir sede» dentro, sin decir dónde está el selector', async () => {
    const choose = jest.fn();
    render(
      <InClinicPanel
        state={staticState({ noLocation: true })}
        role="ADMIN"
        runner={noRunner as never}
        showTitle={false}
        onChooseLocation={choose}
      />,
    );
    const empty = screen.getByTestId('in-clinic-no-location');
    expect(within(empty).getByText('Este panel es por sede')).toBeInTheDocument();
    expect(empty).not.toHaveTextContent(/arriba/);
    await userEvent.click(within(empty).getByRole('button', { name: 'Elegir sede' }));
    expect(choose).toHaveBeenCalled();
  });

  it('una clínica de una sede no elige sede: el panel es el de esa sede', async () => {
    setActiveLocationId(null);
    mockedLocations.mockResolvedValue([sede('unica')]);
    mockedGet.mockResolvedValue(view());
    render(<Harness role="RECEPTION" />);
    expect(await screen.findByText('Nadie en espera')).toBeInTheDocument();
    expect(mockedGet).toHaveBeenCalledWith('T', 'unica');
  });

  it('el odontólogo ve «Te esperan» y solo «En sillón» como acción', async () => {
    mockedGet.mockResolvedValue(view({ scope: 'MINE', waiting: [item({ appointmentId: 'a1' })] }));
    render(<Harness role="DENTIST" />);
    const waiting = await screen.findByTestId('in-clinic-group-waiting');
    expect(within(waiting).getByRole('heading', { name: /Te esperan/ })).toBeInTheDocument();
    expect(within(waiting).getByRole('button', { name: 'En sillón' })).toBeInTheDocument();
    expect(within(waiting).queryByRole('button', { name: 'Deshacer llegada' })).not.toBeInTheDocument();
  });

  it('«En sillón» cambia el estado y vuelve a leer el panel', async () => {
    mockedGet
      .mockResolvedValueOnce(view({ waiting: [item({ appointmentId: 'a1' })] }))
      .mockResolvedValueOnce(view({ inChair: [item({ appointmentId: 'a1', status: 'IN_CHAIR' })] }));
    mockedUpdate.mockResolvedValue({} as never);
    render(<Harness role="ASSISTANT" />);
    await userEvent.click(await screen.findByRole('button', { name: 'En sillón' }));
    expect(mockedUpdate).toHaveBeenCalledWith('T', 'a1', { status: 'IN_CHAIR' });
    expect(toast.success).toHaveBeenCalledWith('Ana Ríos pasó al sillón.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Listo para cobrar' })).toHaveFocus());
    await waitFor(() =>
      expect(within(screen.getByTestId('in-clinic-group-inChair')).getAllByTestId('in-clinic-item')).toHaveLength(1),
    );
  });

  it('DX-242 I1: un sondeo anterior al PATCH no consume el foco del siguiente paso', async () => {
    jest.useFakeTimers();
    try {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      let resolvePoll!: (value: InClinicView) => void;
      let resolvePatch!: () => void;
      mockedGet
        .mockResolvedValueOnce(view({ waiting: [item({ appointmentId: 'race' })] }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolvePoll = resolve; }))
        .mockResolvedValue(view({ inChair: [item({ appointmentId: 'race', status: 'IN_CHAIR' })] }));
      mockedUpdate.mockImplementationOnce(() => new Promise((resolve) => {
        resolvePatch = () => resolve({} as never);
      }));
      render(<Harness role="ASSISTANT" />);
      await act(async () => { await Promise.resolve(); });
      await act(async () => { jest.advanceTimersByTime(45_000); });
      expect(mockedGet).toHaveBeenCalledTimes(2);
      await user.click(screen.getByRole('button', { name: 'En sillón' }));
      await act(async () => {
        resolvePoll(view({ waiting: [item({ appointmentId: 'race', minutesInStatus: 13 })] }));
      });
      await act(async () => { resolvePatch(); });
      expect(mockedGet).toHaveBeenCalledTimes(3);
      expect(screen.getByRole('button', { name: 'Listo para cobrar' })).toHaveFocus();
      expect(document.body).not.toHaveFocus();
    } finally {
      jest.useRealTimers();
    }
  });

  it('DX-242 I1: conserva el foco si el GET antiguo llega después del PATCH y antes de la relectura', async () => {
    jest.useFakeTimers();
    try {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      let resolvePoll!: (value: InClinicView) => void;
      let resolveFresh!: (value: InClinicView) => void;
      let resolvePatch!: () => void;
      mockedGet
        .mockResolvedValueOnce(view({ waiting: [item({ appointmentId: 'late' })] }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolvePoll = resolve; }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolveFresh = resolve; }));
      mockedUpdate.mockImplementationOnce(() => new Promise((resolve) => {
        resolvePatch = () => resolve({} as never);
      }));
      render(<Harness role="ASSISTANT" />);
      await act(async () => { await Promise.resolve(); });
      await act(async () => { jest.advanceTimersByTime(45_000); });
      await user.click(screen.getByRole('button', { name: 'En sillón' }));
      await act(async () => { resolvePatch(); });
      expect(mockedGet).toHaveBeenCalledTimes(2);
      await act(async () => {
        resolvePoll(view({ waiting: [item({ appointmentId: 'late', minutesInStatus: 13 })] }));
      });
      expect(mockedGet).toHaveBeenCalledTimes(3);
      await act(async () => {
        resolveFresh(view({ inChair: [item({ appointmentId: 'late', status: 'IN_CHAIR' })] }));
      });
      expect(screen.getByRole('button', { name: 'Listo para cobrar' })).toHaveFocus();
    } finally {
      jest.useRealTimers();
    }
  });

  it('DX-242 I1: si el PATCH falla tras aquel sondeo, restaura su botón y descarta la intención', async () => {
    jest.useFakeTimers();
    try {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      let resolvePoll!: (value: InClinicView) => void;
      let rejectPatch!: (error: Error) => void;
      mockedGet
        .mockResolvedValueOnce(view({ waiting: [item({ appointmentId: 'failed' })] }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolvePoll = resolve; }))
        .mockResolvedValue(view({ waiting: [item({ appointmentId: 'failed' })] }));
      mockedUpdate.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectPatch = reject; }));
      render(<Harness role="ASSISTANT" />);
      await act(async () => { await Promise.resolve(); });
      await act(async () => { jest.advanceTimersByTime(45_000); });
      await user.click(screen.getByRole('button', { name: 'En sillón' }));
      await act(async () => {
        resolvePoll(view({ waiting: [item({ appointmentId: 'failed', minutesInStatus: 13 })] }));
      });
      await act(async () => { rejectPatch(new Error('sin conexión')); });
      expect(screen.getByRole('button', { name: 'En sillón' })).toHaveFocus();
      expect(toast.error).toHaveBeenCalled();
      // Un cambio posterior de otra persona no reutiliza la intención fallida.
      const external = document.createElement('button');
      document.body.append(external);
      external.focus();
      mockedGet.mockResolvedValue(view({ inChair: [item({ appointmentId: 'failed', status: 'IN_CHAIR' })] }));
      await act(async () => { jest.advanceTimersByTime(45_000); });
      expect(external).toHaveFocus();
      external.remove();
    } finally {
      jest.useRealTimers();
    }
  });

  it('DX-242: completar la última cita lleva foco al encabezado de su grupo', async () => {
    mockedGet.mockResolvedValueOnce(view({ readyForCheckout: [item({ appointmentId:'last', status:'READY_FOR_CHECKOUT' })] })).mockResolvedValueOnce(view());
    mockedUpdate.mockResolvedValue({} as never);
    jest.mocked(getCheckoutChecklist).mockResolvedValue({
      appointmentId: 'last',
      patientId: 'p1',
      nextAppointmentStart: null,
      recallDueOn: '2027-01-01',
      hasPhone: true,
      hasEmail: true,
      remindersOptedOut: false,
      recallTypes: [],
      balance: { hasOverdue: false, overdueDays: null },
      pending: [],
    });
    render(<Harness role="RECEPTION"/>);
    await userEvent.click(await screen.findByRole('button', {name:'Completar'}));
    await userEvent.click(await screen.findByRole('button', {name:'Completar la cita'}));
    await waitFor(() => expect(within(screen.getByTestId('in-clinic-group-readyForCheckout')).getByRole('heading')).toHaveFocus());
    expect(document.body).not.toHaveFocus();
  });

  it('DX-242: abre pantalla completa y nunca muestra UUID como nombre', () => {
    render(<InClinicPanel state={staticState({view:view({waiting:[item({appointmentId:'anon', patientFirstName:null, patientLastName:null, patientId:'uuid-clinico'})]})})} role="RECEPTION" runner={noRunner}/>);
    expect(screen.getByText('Paciente sin nombre')).toBeInTheDocument();
    expect(screen.queryByText('uuid-clinico')).not.toBeInTheDocument();
    expect(screen.getByRole('link', {name:'Abrir a pantalla completa'})).toHaveAttribute('href','/agenda/en-clinica');
  });

  it('«Deshacer llegada» usa su ruta; un 409 avisa sin Reintentar (DX-538-bis: daría lo mismo) y relee', async () => {
    mockedGet.mockResolvedValue(view({ waiting: [item({ appointmentId: 'a1' })] }));
    mockedUndo.mockRejectedValue(
      new ApiError(409, 'Solo se deshace la llegada de un paciente en espera.', undefined),
    );
    render(<Harness role="RECEPTION" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Deshacer llegada' }));
    expect(mockedUndo).toHaveBeenCalledWith('T', 'a1');
    expect(toast.error).toHaveBeenCalledWith(
      'Solo se deshace la llegada de un paciente en espera.',
      expect.objectContaining({ action: undefined }),
    );
    await waitFor(() => expect(mockedGet).toHaveBeenCalledTimes(2));
  });

  describe('«Deshacer llegada» de una urgencia en sobrecupo (DX-509)', () => {
    const SLOT_TAKEN = () =>
      apiErrorFromBody(
        409,
        {
          statusCode: 409,
          code: 'OVERBOOK_SLOT_TAKEN',
          canKeepOverbooked: true,
          message:
            'Esta urgencia se atendió en sobrecupo y su hora ya la ocupa otra cita del profesional. Muévela a otra hora o mantenla como sobrecupo.',
        },
        null,
      );

    it('su hora ocupada: pregunta; «Mantener en sobrecupo» reintenta con keepOverbooked y relee', async () => {
      mockedGet.mockResolvedValue(
        view({ waiting: [item({ appointmentId: 'a1', walkIn: true, urgent: true, overbooked: true })] }),
      );
      mockedUndo.mockRejectedValueOnce(SLOT_TAKEN()).mockResolvedValueOnce({} as never);
      render(<Harness role="RECEPTION" />);
      await userEvent.click(await screen.findByRole('button', { name: 'Deshacer llegada' }));

      const dialog = await screen.findByRole('dialog', { name: 'Su hora ya está ocupada' });
      expect(dialog).toHaveTextContent('su hora ya la ocupa otra cita del profesional');
      // No es un fallo en segundo plano: sin toast de error.
      expect(toast.error).not.toHaveBeenCalled();
      expect(mockedUndo).toHaveBeenCalledTimes(1);
      // El intento rechazado ya releyó el panel (como cualquier paso).
      await waitFor(() => expect(mockedGet).toHaveBeenCalledTimes(2));

      await userEvent.click(within(dialog).getByRole('button', { name: 'Mantener en sobrecupo' }));
      await waitFor(() => expect(mockedUndo).toHaveBeenLastCalledWith('T', 'a1', { keepOverbooked: true }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Su hora ya está ocupada' })).not.toBeInTheDocument(),
      );
      expect(toast.success).toHaveBeenCalledWith('Se deshizo la llegada de Ana Ríos. Sigue en sobrecupo.');
      await waitFor(() => expect(mockedGet).toHaveBeenCalledTimes(3));
    });

    it('«Volver» no cambia nada', async () => {
      mockedGet.mockResolvedValue(
        view({ waiting: [item({ appointmentId: 'a1', walkIn: true, urgent: true, overbooked: true })] }),
      );
      mockedUndo.mockRejectedValueOnce(SLOT_TAKEN());
      render(<Harness role="RECEPTION" />);
      await userEvent.click(await screen.findByRole('button', { name: 'Deshacer llegada' }));
      const dialog = await screen.findByRole('dialog', { name: 'Su hora ya está ocupada' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Volver' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(mockedUndo).toHaveBeenCalledTimes(1);
    });

    it('si mantenerla también falla, el diálogo lo dice y sigue abierto', async () => {
      mockedGet.mockResolvedValue(
        view({ waiting: [item({ appointmentId: 'a1', walkIn: true, urgent: true, overbooked: true })] }),
      );
      mockedUndo
        .mockRejectedValueOnce(SLOT_TAKEN())
        .mockRejectedValueOnce(new ApiError(409, 'La cita cambió mientras tanto.', {}));
      render(<Harness role="RECEPTION" />);
      await userEvent.click(await screen.findByRole('button', { name: 'Deshacer llegada' }));
      const dialog = await screen.findByRole('dialog', { name: 'Su hora ya está ocupada' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Mantener en sobrecupo' }));
      expect(await within(dialog).findByText('La cita cambió mientras tanto.')).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Su hora ya está ocupada' })).toBeInTheDocument();
    });
  });

  it('un refresco que falla con datos en pantalla los conserva (aviso en segundo plano)', () => {
    render(
      <InClinicPanel
        state={staticState({ view: view({ waiting: [item({ appointmentId: 'a1' })] }), error: null })}
        role="ADMIN"
        runner={noRunner}
      />,
    );
    expect(screen.getAllByTestId('in-clinic-item')).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('los botones miden 44 px en móvil', async () => {
    mockedGet.mockResolvedValue(view({ waiting: [item({ appointmentId: 'a1' })] }));
    render(<Harness role="ADMIN" />);
    for (const button of await screen.findAllByRole('button', { name: /En sillón|Deshacer llegada/ })) {
      expect(button.className).toMatch(/\bh-11\b/);
    }
  });
  it('el total del panel se anuncia en una región viva (aria-live polite)', () => {
    const { rerender } = render(
      <InClinicPanel state={staticState({ view: view() })} role="ADMIN" runner={noRunner} />,
    );
    const live = screen.getByTestId('in-clinic-count');
    expect(live).toHaveAttribute('aria-live', 'polite');
    rerender(
      <InClinicPanel
        state={staticState({ view: view({ waiting: [item({ appointmentId: 'a1' })] }) })}
        role="ADMIN"
        runner={noRunner}
      />,
    );
    expect(screen.getByTestId('in-clinic-count')).toHaveTextContent('1 paciente');
  });

  it('sondea cada 45 s; un refresco fallido conserva los datos y al desmontar no queda intervalo', async () => {
    jest.useFakeTimers();
    try {
      mockedGet
        .mockResolvedValueOnce(view({ waiting: [item({ appointmentId: 'a1' })] }))
        .mockRejectedValueOnce(new Error('caído'));
      const { unmount } = render(<Harness role="ADMIN" />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(await screen.findAllByTestId('in-clinic-item')).toHaveLength(1);
      expect(mockedGet).toHaveBeenCalledTimes(1);
      await act(async () => {
        jest.advanceTimersByTime(45_000);
      });
      expect(mockedGet).toHaveBeenCalledTimes(2);
      // El refresco falló: los datos siguen y avisa en segundo plano.
      expect(screen.getAllByTestId('in-clinic-item')).toHaveLength(1);
      expect(toast.error).toHaveBeenCalledWith(
        'No pudimos actualizar el panel «En clínica».',
        expect.anything(),
      );
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente
      await act(async () => {
        jest.advanceTimersByTime(5 * 45_000);
      });
      expect(mockedGet).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tras dar un paso el foco no se pierde: pasa al botón siguiente del grupo', async () => {
    const runner = { pendingId: null, run: jest.fn().mockResolvedValue(undefined) };
    const props = { appointmentId: 'a1', role: 'RECEPTION' as const, isToday: true, patientName: 'Ana', runner };
    const { rerender } = render(<PatientFlowActions {...props} status="SCHEDULED" />);
    const arrive = screen.getByRole('button', { name: 'Llegó' });
    await userEvent.click(arrive);
    expect(arrive).toHaveFocus();
    rerender(<PatientFlowActions {...props} status="ARRIVED" />);
    expect(screen.getByRole('button', { name: 'Deshacer llegada' })).toHaveFocus();
  });

  it('el contador de la cabecera (followChanges) relee en cuanto se da un paso en la pestaña, sin esperar al sondeo', async () => {
    mockedGet
      .mockResolvedValueOnce(view({ scope: 'MINE', waiting: [item({ appointmentId: 'a1' })] }))
      .mockResolvedValueOnce(view({ scope: 'MINE', waiting: [item({ appointmentId: 'a1' })] }))
      .mockResolvedValue(view({ scope: 'MINE', inChair: [item({ appointmentId: 'a1', status: 'IN_CHAIR' })] }));
    mockedUpdate.mockResolvedValue({} as never);
    function Counter() {
      const { view: v } = useInClinic('T', { silent: true, followChanges: true });
      return <p data-testid="counter">{v ? v.waiting.length : '-'}</p>;
    }
    render(
      <>
        <Counter />
        <Harness role="DENTIST" />
      </>,
    );
    await waitFor(() => expect(screen.getByTestId('counter')).toHaveTextContent('1'));
    await userEvent.click(await screen.findByRole('button', { name: 'En sillón' }));
    await waitFor(() => expect(screen.getByTestId('counter')).toHaveTextContent('0'));
  });
});

describe('InClinicPanel: alertas médicas (DX-247)', () => {
  it('muestra la misma alerta que la agenda junto al paciente; sin alertas, nada', async () => {
    const user = userEvent.setup();
    render(
      <InClinicPanel
        state={staticState({
          view: view({
            waiting: [
              item({
                appointmentId: 'a1',
                patientFirstName: 'Jorge',
                medicalAlerts: {
                  hasCriticalAlert: true,
                  requiresPremedication: true,
                  anamnesisStatus: 'CURRENT',
                  alerts: ['profilaxisAntibiotica'],
                  anamnesisReviewedAt: '2026-09-01T00:00:00.000Z',
                },
              }),
              item({ appointmentId: 'a2', patientFirstName: 'Lucía' }),
            ],
          }),
        })}
        role="RECEPTION"
        runner={noRunner}
      />,
    );
    const indicators = screen.getAllByTestId('medical-alert-indicator');
    expect(indicators).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Alertas médicas de Jorge Ríos' }));
    expect(screen.getByTestId('medical-alert-popover')).toHaveTextContent('Requiere premedicación');
    expect(screen.getByTestId('medical-alert-popover')).toHaveTextContent('Requiere profilaxis antibiótica');
  });
});
