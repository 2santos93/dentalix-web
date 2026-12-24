import { apiFetch } from '@/lib/api/client';
import type { components, paths } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';
import type { AppointmentTypeSummary } from './appointment-types-api';
import type { OverdueBalance } from '@/lib/collections/collections-api';
import type { CoverageSummary } from '@/lib/patients/patients-api';
import type { MedicalAlertFlags } from '@/lib/clinical/medical-alerts';
import type { ChairSummary } from '@/lib/chairs/chairs-api';

export type CreateAppointmentInput = components['schemas']['CreateAppointmentDto'];
export type UpdateAppointmentInput = components['schemas']['UpdateAppointmentDto'];

// The status union is re-used from the generated OpenAPI schema
// (`UpdateAppointmentDto.status` carries `@ApiProperty({ enum: AppointmentStatus })`)
// so it stays in sync with the backend `AppointmentStatus` enum without
// duplicating the literal list by hand — same convention as
// `DocType`/`Sex` in `patients-api.ts`.
export type AppointmentStatus = NonNullable<UpdateAppointmentInput['status']>;

export type ListAppointmentsParams = paths['/api/v1/appointments']['get']['parameters']['query'];

/** Shared appointment shape. DX-264: notes are returned only by detail/write,
 * never by the calendar list. ListAppointment tracks that contract explicitly. */
export interface Appointment {
  id: string;
  tenantId: string;
  /** Sede donde ocurre la cita. */
  locationId: string;
  patientId: string;
  /**
   * Patient's name, joined server-side so a row can be labeled without
   * fetching the patient list. Replaces the old `GET /patients?pageSize=100`
   * name map, which showed a raw UUID for everyone past the first 100
   * patients (the endpoint's hard cap). Null if the API couldn't join it.
   */
  patientFirstName: string | null;
  patientLastName: string | null;
  providerId: string;
  /** ISO datetime (UTC on the wire; the frontend renders it in local time). */
  start: string;
  /** ISO datetime (UTC on the wire; the frontend renders it in local time). */
  end: string;
  status: AppointmentStatus;
  reason: string | null;
  notes?: string | null;
  createdById: string | null;
  /** DX-121: tipo de la cita (null en las citas sin tipo). */
  appointmentTypeId: string | null;
  /**
   * DX-121: el tipo embebido — nombre, duración y color `#RRGGBB` validado por
   * la API. Se mantiene aunque el tipo se desactive o retire después.
   */
  appointmentType: AppointmentTypeSummary | null;
  /**
   * DX-005: cuándo se generó el enlace de confirmación vigente (ISO). `null` si
   * nunca se envió o si la cita se reagendó / cambió de estado después.
   */
  confirmationSentAt: string | null;
  /** DX-005: el paciente pidió que lo llamen desde el enlace (ISO); la cita sigue SCHEDULED. */
  callbackRequestedAt: string | null;
  /**
   * DX-126: el paciente respondió al recordatorio de WhatsApp con texto libre
   * («Respondió por WhatsApp»), y lo que escribió. Se limpia con
   * `callbackRequestedAt`. Opcionales: la API de main aún no los manda.
   */
  whatsappReplyAt?: string | null;
  whatsappReplyText?: string | null;
  /** DX-575: última vez que el paciente la gestionó con el asistente de WhatsApp. */
  whatsappAssistantAt?: string | null;
  /**
   * DX-210: «Adelantar si hay hueco» — sale como candidata en «Ocupar este
   * hueco» y se apaga al adelantarla.
   */
  wantsEarlier: boolean;
  /**
   * DX-200: horas del flujo en la clínica (ISO, reloj del servidor): llegó, en
   * sillón, listo para cobrar. `null` en las citas antiguas o sin ese paso.
   * Opcionales aquí solo para no obligar a los dobles de los tests a llevarlas.
   */
  arrivedAt?: string | null;
  seatedAt?: string | null;
  readyForCheckoutAt?: string | null;
  /**
   * DX-211: sillón de la cita (null = sin sillón) y su nombre embebido, con
   * `active: false` si se desactivó después. Opcionales aquí solo para no
   * obligar a los dobles de los tests a llevarlos.
   */
  /** DX-437: franja pedida y cuándo lo pidió el paciente desde el enlace (null = lo marcó el personal). */
  earlierWindow?: 'MORNING' | 'AFTERNOON' | 'ANY' | null;
  earlierRequestedAt?: string | null;
  chairId?: string | null;
  chair?: ChairSummary | null;
  /**
   * DX-470/DX-509: urgencia atendida en sobrecupo (no ocupa la hora del
   * profesional). Deja de serlo al moverla, o al deshacer la llegada o
   * reactivarla con su hora libre. Opcional aquí solo para no obligar a los
   * dobles de los tests a llevarlo.
   */
  overbooked?: boolean;
  /**
   * DX-016: quién la agendó — `ONLINE` = el paciente desde la reserva online
   * (marca «Online» en la agenda). Opcional aquí solo para los dobles de los tests.
   */
  origin?: components['schemas']['AppointmentOrigin'];
  /**
   * DX-562: la serie («cada N semanas») de la cita, con su posición y el total
   * («Serie · 3 de 6»). Ausente en las citas sueltas.
   */
  series?: components['schemas']['AppointmentSeriesRefDto'];
  createdAt: string;
  updatedAt: string;
  /**
   * DX-150: solo en `GET /appointments` (la agenda) — marca «Saldo vencido» del
   * paciente. `amounts` solo llega a ADMIN y RECEPTION.
   */
  balance?: OverdueBalance;
  /** DX-153: cobertura del paciente (sin n.º de afiliado); solo en `GET /appointments`. */
  coverage?: CoverageSummary;
  /**
   * DX-247: banderas médicas del paciente (alerta, premedicación, anamnesis al
   * día / caducada / ausente); solo en `GET /appointments`, nunca la historia.
   */
  medicalAlerts?: MedicalAlertFlags;
  /**
   * DX-279: cancelación (solo en CANCELLED; null en las antiguas): quién, el
   * motivo del catálogo, los minutos de aviso y si fue tardía. El detalle libre
   * del motivo (`cancelReasonText`) solo llega en el detalle y en el PATCH.
   */
  cancelledAt?: string | null;
  cancelledByKind?: components['schemas']['CancellationByKind'] | null;
  cancelReasonCode?: components['schemas']['CancellationReasonCode'] | null;
  cancelReasonText?: string | null;
  noticeMinutes?: number | null;
  lateCancellation?: boolean | null;
  /** DX-279: cuándo se marcó la inasistencia (solo en NO_SHOW). */
  noShowMarkedAt?: string | null;
  /**
   * DX-279: solo en `GET /appointments` — inasistencias y cancelaciones
   * tardías del paciente en 12 meses (en las sedes del usuario), por lote.
   */
  attendance?: components['schemas']['PatientIncidentCountsDto'];
  /**
   * DX-285: «Ortodoncia: saldo vencido» del paciente (solo en la lista): un
   * cargo de ortodoncia realizado y sin pagar de más días que el ajuste de la
   * clínica. Sin importe.
   */
  orthoBalance?: components['schemas']['OrthoBalanceFlagDto'];
  /** DX-206: socio de un plan de la clínica; `null` si no lo es. */
  membership?: components['schemas']['MembershipFlagDto'] | null;
  /**
   * DX-122: solo en la respuesta de crear o mover — avisos que no impidieron la
   * operación (p. ej. «La cita cae en un bloqueo que permite agendar…»).
   */
  warnings?: string[];
  /** DX-233: el código de cada aviso (`PROVIDER_OFF_SCHEDULE`, `SCHEDULE_BLOCK`), mismo orden. */
  warningCodes?: components['schemas']['AppointmentWarningCode'][];
}

/** DX-264: the grid receives no appointment notes. */
export type ListAppointment = Omit<Appointment, 'notes'>;
export type AppointmentDetail = Appointment & { notes: string | null };
/**
 * Respuesta del PATCH (DX-273): la cita, los tratamientos reservados en otra
 * cita y, al sacarla de «Completada», el resumen del mínimo recalculado.
 */
export type AppointmentWriteDetail = AppointmentDetail &
  Partial<Pick<components['schemas']['AppointmentWriteDto'], 'planItemsReservedElsewhere' | 'completedExit'>>;

export async function createAppointment(
  token: string,
  input: CreateAppointmentInput,
  locationId?: string,
): Promise<AppointmentDetail> {
  return apiFetch<AppointmentDetail>('/appointments', {
    method: 'POST',
    body: input,
    token,
    ...(locationId ? {headers:{'X-Location-Id':locationId}} : {}),
  });
}

/**
 * `GET /appointments?from&to&providerId`. Returned ASC by `start` within the
 * requested range (backend contract, see `PrismaAppointmentRepository.listByRange`)
 * — callers may still want to re-sort defensively (e.g. `DayAgenda` does).
 */
export async function listAppointments(
  token: string,
  params: ListAppointmentsParams,
): Promise<ListAppointment[]> {
  const search = new URLSearchParams();
  search.set('from', params.from);
  search.set('to', params.to);
  if (params.providerId) search.set('providerId', params.providerId);
  // DX-121: columnas de la vista Día; se repite el parámetro (hasta 12).
  for (const id of params.providerIds ?? []) search.append('providerIds', id);
  if (params.locationId) search.set('locationId', params.locationId);
  // DX-211: solo las citas de estos sillones (se repite el parámetro).
  for (const id of params.chairIds ?? []) search.append('chairIds', id);

  return apiFetch<ListAppointment[]>(`/appointments?${search.toString()}`, {
    token,
  });
}

export async function getAppointment(
  token: string,
  id: string,
): Promise<AppointmentDetail> {
  return apiFetch<AppointmentDetail>(`/appointments/${encodeURIComponent(id)}`, {
    token,
  });
}

/**
 * Quién puede crear y mover citas: los mismos roles que la API
 * (`APPOINTMENT_ROLES`, hoy los cuatro). Solo decide qué se PINTA (p. ej. el
 * arrastre de la vista Día); el servidor responde 403 a cualquier otro.
 */
export const APPOINTMENT_ROLES: readonly ClinicRole[] = [
  'DENTIST',
  'ASSISTANT',
  'RECEPTION',
  'ADMIN',
];

/** `null` (sin sesión de clínica legible) cuenta como "sin permiso". */
export function canMoveAppointments(role: ClinicRole | null): boolean {
  return role !== null && APPOINTMENT_ROLES.includes(role);
}

/**
 * `PATCH /appointments/:id` — reschedule (`start`/`end`), move to another
 * provider (`providerId`, DX-121: 409 si choca, 422 fuera de horario) and/or
 * change `status`.
 */
export async function updateAppointment(
  token: string,
  id: string,
  patch: UpdateAppointmentInput,
): Promise<AppointmentWriteDetail> {
  return apiFetch<AppointmentWriteDetail>(`/appointments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
    token,
  });
}
