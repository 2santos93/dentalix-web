'use client';
import { Checkbox } from '@/components/ui/checkbox';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import {
  AppointmentPreVisitInstructions,
  useAppointmentTypeInstructions,
} from './appointment-pre-visit-instructions';
import { useSessionLocations } from '@/lib/session/session-store';
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  canMoveAppointments,
  getAppointment,
  listAppointments,
  updateAppointment,
  type Appointment,
  type AppointmentStatus,
  type AppointmentWriteDetail,
} from '@/lib/appointments/appointments-api';
import { getLocationSchedule, type BusinessHours } from '@/lib/locations/schedule-api';
import { getRoster, type MinuteRangeDto, type Roster } from '@/lib/locations/provider-schedule-api';
import { hiddenProviderIds, rosterDayOf } from '@/lib/locations/provider-schedule';
import { getActiveLocationId } from '@/lib/locations/location-store';
import { NEW_APPOINTMENT_EVENT, NEW_APPOINTMENT_PARAM } from '@/lib/ui/new-appointment';
import { useEffectivePermissions } from '@/lib/auth/permissions';
import {
  APPOINTMENT_PARAM,
  appointmentIdFromParam,
  canSeeScheduledProduction,
  scheduledProductionOwnByRole,
} from '@/lib/reports/scheduled-production-api';
import { AgendaScheduledStrip } from '@/components/appointments/agenda-scheduled-strip';
import { canWriteOrtho } from '@/lib/ortho/ortho-roles';
import dynamic from 'next/dynamic';

// DX-190: el atajo de ortodoncia llega en su propio trozo (y solo pide algo con el panel abierto).
const AppointmentOrthoAction = dynamic(
  () => import('@/components/ortho/appointment-ortho-action').then((m) => m.AppointmentOrthoAction),
  { ssr: false },
);
// DX-192: «Paquetes usados» (personal clínico), en su propio trozo como el de ortodoncia.
const AppointmentPackagesAction = dynamic(
  () =>
    import('@/components/sterilization/appointment-packages-action').then((m) => m.AppointmentPackagesAction),
  { ssr: false },
);
// DX-563: «Agendar también a…», igual: el botón y su diálogo llegan al usarlos.
const AppointmentFamilyAction = dynamic(
  () => import('@/components/appointments/appointment-family-action').then((m) => m.AppointmentFamilyAction),
  { ssr: false },
);
const FamilyBlockDialog = dynamic(
  () => import('@/components/appointments/family-block-dialog').then((m) => m.FamilyBlockDialog),
  { ssr: false },
);
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { getTokenRole, getTokenUserId } from '@/lib/auth/token-role';
import { canUseSterilization } from '@/lib/sterilization/sterilization-api';
import {
  blocksOwnAgendaOnly,
  canWriteScheduleBlocks,
  deleteReservedSeries,
  deleteScheduleBlock,
  listScheduleBlocks,
  type ScheduleBlock,
} from '@/lib/appointments/schedule-blocks-api';
import {
  blockLabel,
  blockShownInColumn,
  type ScheduleBlockLike,
} from '@/lib/appointments/schedule-blocks';
import type { MovePatch, MoveTarget } from '@/lib/appointments/day-grid';
import { listStaff, type StaffMember } from '@/lib/appointments/staff-api';
import { monthGridRange, addMonths, monthLabel } from '@/lib/appointments/calendar-grid';
import { DayAgenda } from '@/components/appointments/day-agenda';
import { CoverageDetailLine } from '@/components/appointments/coverage-detail-line';
import { DayColumns } from '@/components/appointments/day-columns';
import { listChairs, type Chair } from '@/lib/chairs/chairs-api';
import {
  NO_CHAIR_COLUMN,
  chairColumnOf,
  chairColumns as buildChairColumns,
  chairDisplayName,
  offeredProvider,
  readColumnsBy,
  writeColumnsBy,
  type ColumnsBy,
} from '@/lib/chairs/chair-columns';
import { announceAppointmentWarnings } from '@/components/appointments/appointment-warnings';
import { MoveAppointmentDialog } from '@/components/appointments/move-appointment-dialog';
import { ChairProviderOfferDialog } from '@/components/appointments/chair-provider-offer-dialog';
import { canOfferNextOpening } from '@/lib/appointments/next-opening';
import { CompletedExitModal } from '@/components/appointments/completed-exit-modal';
import { AppointmentStatusSelect } from '@/components/appointments/appointment-status-select';
import { CancelAppointmentDialog } from '@/components/appointments/cancel-appointment-dialog';
import { AttendanceBadge } from '@/components/appointments/attendance-badge';
import { cancellationSummary } from '@/lib/cancellations/cancellation';
import { completedExitSummary } from '@/lib/appointments/plan-item-reservations';
import {
  MAX_PROVIDER_COLUMNS,
  ProviderColumnsPicker,
} from '@/components/appointments/provider-columns-picker';
import { WeekTimeGrid } from '@/components/appointments/week-time-grid';
import { AgendaStatusLegend, MonthAgenda } from '@/components/appointments/month-agenda';
import { AgendaNewAppointmentForm } from '@/components/appointments/agenda-new-appointment-form';
import { AppointmentMedicalAlerts } from '@/components/clinical/appointment-medical-alerts';
import { ConfirmationLinkPanel } from '@/components/appointments/confirmation-link-panel';
import { WhatsappReplyNotice } from '@/components/whatsapp/whatsapp-reply-notice';
import { CancellationFeePanel } from '@/components/appointments/cancellation-fee-panel';
import { AppointmentRemindersPanel } from '@/components/reminders/appointment-reminders-panel';
import { AppointmentSurveyPanel } from '@/components/satisfaction-surveys/appointment-survey-panel';
import { AppointmentPostOpPanel } from '@/components/postop/appointment-postop-panel';
import { AppointmentCertificateAction } from '@/components/certificates/appointment-certificate-action';
import { AppointmentExternalOrderAction } from '@/components/external-orders/appointment-external-order-action';
import { AppointmentTasksAction } from '@/components/tasks/appointment-tasks-action';
import { AppointmentTaskFlagsProvider } from '@/components/tasks/appointment-task-flags';
import { AnamnesisLinkPanel } from '@/components/anamnesis/anamnesis-link-panel';
import { canDeliverPostOp, postOpPanelMode } from '@/lib/postop/postop-api';
import { NewEvolutionModal } from '@/components/clinical-notes/new-evolution-modal';
import { canRegisterEvolution } from '@/lib/clinical-notes/evolution-access';
import { ScheduleBlockDialog } from '@/components/appointments/schedule-block-dialog';
import { ScheduleBlockEditDialog } from '@/components/appointments/schedule-block-edit-dialog';
import {
  WaitlistPanel,
  attendingStaff,
  waitlistCopy,
} from '@/components/appointments/waitlist-panel';
import { useWaitlist } from '@/components/appointments/use-waitlist';
import { FillOpeningPanel } from '@/components/appointments/fill-opening-panel';
import {
  EARLIER_WINDOW_LABELS,
  REQUESTED_BY_PATIENT_LABEL,
  WANTS_EARLIER_LABEL,
} from '@/components/appointments/wants-earlier-chip';
import { canChangeWantsEarlier } from '@/lib/appointments/wants-earlier';
import {
  canOfferOpenings,
  canSeeOpeningCandidates,
  type OpeningSlot,
} from '@/lib/appointments/opening-candidates';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useVisibleRefresh } from '@/lib/hooks/use-visible-refresh';
import {
  STATUS_LABELS,
  patientLabel,
} from '@/components/appointments/appointment-display';
import { Plus, ChevronLeft, ChevronRight, CalendarOff, ListTodo, NotebookPen, Armchair, FileDown, Siren } from 'lucide-react';
import { ContingencyAgendaDialog, contingencyCopy } from '@/components/appointments/contingency-agenda-dialog';
import { WalkInDialog, walkInCopy } from '@/components/appointments/walk-in-dialog';
import { OVERBOOK_SLOT_TAKEN, canWalkIn, type WalkInResult } from '@/lib/appointments/walk-in';
import { KeepOverbookedDialog, type KeepOverbookedPrompt } from '@/components/appointments/keep-overbooked-dialog';
import { OverbookedChip } from '@/components/appointments/overbooked-chip';
import { OnlineChip } from '@/components/appointments/online-chip';
import { SeriesChip } from '@/components/appointments/series-chip';
import {
  isPendingSeriesStatus,
  SERIES_NOTIFY_REASON_LABELS,
  type AppointmentSeriesChange,
  type CreatedAppointmentSeries,
} from '@/lib/appointments/appointment-series-api';
import { canDownloadContingencyAgenda } from '@/lib/appointments/contingency-agenda-api';
import { InClinicPanel, inClinicCopy } from '@/components/appointments/in-clinic-panel';
import { focusLocationSwitcher } from '@/components/locations/location-switcher';
import {
  dismissReservedToasts,
  PatientFlowActions,
  usePatientFlow,
} from '@/components/appointments/patient-flow-actions';
import { useInClinic } from '@/components/appointments/use-in-clinic';
import {
  inClinicCount,
  notifyInClinicChanged,
  statusOptionsFor,
} from '@/lib/appointments/patient-flow';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { DatePicker } from '@/components/ui/date-picker';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { FormField } from '@/components/shared/form-field';
import { FieldError } from '@/components/errors/field-error';
import { InlineError } from '@/components/errors/inline-error';
import { SectionError } from '@/components/errors/section-error';
import { notifyError } from '@/components/errors/notify';
import { toast } from 'sonner';
import { ApiError, isRejection } from '@/lib/api/api-error';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { civilDateLabel } from '@/lib/format/date';
import { sedeTimeRange, useSedeClock, type AgendaClock } from '@/lib/locations/sede-clock';
import { stampPainters } from '@/lib/locations/sede-stamp';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import { SEDE_LOCALE_ERROR } from '@/lib/locations/use-sede-format';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { Skeleton } from '@/components/ui/skeleton';
import { isCivilDay } from '@/lib/time/civil-day';
import { addCivilDays, civilWeekStart, wallDay, wallDayRange, wallWeekRange } from '@/lib/time/wall-clock';

/** DX-046: cada cuánto se relee la agenda de fondo con la pestaña visible. */
export const AGENDA_REFRESH_MS = 60_000;

// Copy as constants (i18n-ready) — es first, matches the rest of the copy
// until next-intl wiring lands.
const copy = {
  detailRetry: 'Reintentar',
  // DX-170: evolución ligada a la cita, desde su tarjeta.
  registerEvolution: 'Registrar evolución',
  evolutionSaved: (patient: string) => `Evolución registrada en la ficha de ${patient}.`,
  newAppointment: 'Nueva cita',
  newAppointmentForDay: 'Nueva cita este día',
  newAppointmentDesc: 'Agenda una cita para un paciente con su profesional, fecha y horario.',
  cancel: 'Cancelar',
  providerLabel: 'Profesional',
  allProviders: 'Todos los profesionales',
  dateLabel: 'Fecha',
  viewLabel: 'Vista',
  monthView: 'Mes',
  dayView: 'Día',
  weekView: 'Semana',
  prevMonth: 'Mes anterior',
  nextMonth: 'Mes siguiente',
  prevDay: 'Día anterior',
  nextDay: 'Día siguiente',
  prevWeek: 'Semana anterior',
  nextWeek: 'Semana siguiente',
  todayBtn: 'Hoy',
  dayDetail: 'Detalle del día',
  refreshing: 'Actualizando…',
  retry: 'Reintentar',
  loading: 'Cargando agenda…',
  // Escalón 2 (control): sin `<label>` visible que le dé contexto (a
  // diferencia de `appointment-form`, donde el mismo fallo se apoya en el
  // `<label htmlFor="appointment-provider">` de fuera del ternario) — la
  // etiqueta tiene que bastarse sola.
  staffFieldError: 'No pudimos cargar profesionales',
  // Escalón 1 con reintento (Mes/Día/Semana, las tres vía `appointmentsReloadKey`):
  // sin "Intenta de nuevo." — `SectionError` trae su propio botón.
  genericAppointmentsError: 'No pudimos cargar la agenda.',
  // Escalón 3 (segundo plano): sin "Intenta de nuevo." — el toast trae acción.
  genericRefreshError: 'No pudimos actualizar la agenda.',
  // DX-567: `?cita=<id>`. Escalón 3: la agenda sigue correcta debajo.
  linkedAppointmentMissing: 'No encontramos esa cita o no tienes acceso a ella.',
  linkedAppointmentError: 'No pudimos abrir la cita.',
  genericStatusChangeError: 'No pudimos cambiar el estado de la cita.',
  /** DX-509: reactivada a sabiendas en sobrecupo. */
  reactivatedOverbooked: 'Cita reactivada. Sigue en sobrecupo.',
  /** Selected-day appointment count, shown above the day panel in the month view. */
  dayCount: (n: number) => (n === 0 ? 'Sin citas' : n === 1 ? '1 cita' : `${n} citas`),
  noProviders: 'No hay profesionales activos en esta clínica.',
  // DX-121: la vista Día en columnas por profesional, o en lista.
  dayLayoutLabel: 'Presentación del día',
  dayColumns: 'Columnas',
  dayList: 'Lista',
  // DX-211: columnas por profesional o por sillón (solo si la sede tiene sillones).
  columnsByLabel: 'Columnas',
  columnsByProviders: 'Profesionales',
  columnsByChairs: 'Sillones',
  chairsError: 'No pudimos cargar los sillones de la sede: la agenda se ve por profesional.',
  genericMoveError: 'No pudimos mover la cita.',
  moved: 'Cita movida.',
  // DX-562: citas en serie.
  seriesCreated: (n: number) => (n === 1 ? 'Se creó 1 cita en serie.' : `Se crearon ${n} citas en serie.`),
  seriesNotified: 'El paciente recibirá un email con todas las fechas.',
  seriesMoved: (n: number) => (n === 1 ? 'Se movió 1 cita de la serie.' : `Se movieron ${n} citas de la serie.`),
  seriesCancelled: (n: number) =>
    n === 0
      ? 'No quedaban citas pendientes de la serie por cancelar.'
      : n === 1
        ? 'Se canceló 1 cita de la serie.'
        : `Se cancelaron ${n} citas de la serie.`,
  // DX-479: por sillón se anuncia a dónde fue (el lector de pantalla no ve la columna).
  movedTo: (where: string, range: string | null) => (range ? `Cita movida a ${where}, ${range}.` : `Cita movida a ${where}.`),
  noChair: 'Sin sillón',
  // DX-210: «Ocupar este hueco» tras cancelar.
  cancelled: 'Cita cancelada.',
  cancelledBy: 'Canceló:',
  completedExitDone: (status: string) => `La cita pasó a «${status}».`,
  fillOpening: 'Ocupar este hueco',
  filled: 'La agenda ya muestra al paciente en el hueco.',
  wantsEarlierHint: 'Saldrá como candidato cuando se libere un hueco en un día anterior.',
  wantsEarlierError: 'No pudimos cambiar «Adelantar si hay hueco».',
  selectProviderPrompt: 'Selecciona un profesional para ver su agenda.',
  statusLabel: 'Estado',
  detailChair: 'Sillón',
  detailProvider: 'Profesional',
  detailType: 'Tipo',
  detailReason: 'Motivo',
  detailAssistant: 'Asistente de WhatsApp',
  // DX-122: bloqueos de agenda y pendientes por agendar.
  blockSchedule: 'Bloquear horario',
  blockCreated: 'Horario bloqueado.',
  walkInCreated: (patient: string) => `${patient || 'El paciente'} ya está en «En clínica».`,
  blocksError: 'No pudimos cargar los bloqueos de la agenda.',
  removeBlockTitle: 'Quitar el bloqueo',
  removeBlockDescription: (label: string) =>
    `«${label}» deja de bloquear la agenda. Las citas no cambian.`,
  removeBlockConfirm: 'Quitar bloqueo',
  // DX-471: una serie de reservados se quita desde el día elegido.
  removeSeriesTitle: 'Quitar el reservado desde este día',
  removeSeriesDescription: (label: string, day: string) =>
    `«${label}» deja de reservar la agenda desde el ${day} (los días siguientes de la serie también). Las citas no cambian.`,
  removeSeriesConfirm: 'Quitar desde este día',
  blockSaved: 'Bloqueo actualizado.',
  removeBlockError: 'No pudimos quitar el bloqueo. Intenta de nuevo.',
  blockRemoved: 'Bloqueo quitado.',
  waitlistButton: 'Pendientes',
  waitlistButtonCount: (n: number) => `Pendientes ${n} · por agendar`,
  waitlistSheetDescription: 'Pacientes que cancelaron o no vinieron, para volver a darles cita.',
  // DX-200: panel «En clínica».
  inClinicButton: 'En clínica',
  inClinicButtonCount: (n: number) => `En clínica: ${n}`,
  inClinicSheetDescription: 'Quién espera, quién está en el sillón y quién está listo para cobrar en la sede.',
  // DX-233: horario de cada profesional en la sede activa.
  showAllProviders: 'Mostrar todos',
  hiddenProviders: (n: number) =>
    n === 1
      ? '1 profesional no atiende este día en esta sede.'
      : `${n} profesionales no atienden este día en esta sede.`,
  nobodyWorks: 'Ningún profesional de las columnas atiende este día en esta sede.',
};


type ViewMode = 'month' | 'day' | 'week';
/** DX-121: la vista Día se ve en columnas por profesional (por defecto) o en lista. */
type DayLayout = 'columns' | 'list';

/**
 * Columnas por defecto: quienes atienden pacientes (odontólogos y
 * administración, que en la clínica suele ser el titular), hasta 12. Si no hay
 * ninguno, el personal entero. Recepción y asistentes se añaden con el selector.
 *
 * DX-089: con una sede activa, solo los clínicos que trabajan en ella
 * (`locationIds` nulo = todas las sedes). Si ninguno, se cae a la regla de
 * siempre para no dejar la vista vacía.
 */
function defaultColumnIds(staff: StaffMember[], activeLocationId: string | null): string[] {
  const clinicians = staff.filter((s) => s.role === 'DENTIST' || s.role === 'ADMIN');
  const inLocation =
    activeLocationId === null
      ? []
      : clinicians.filter((s) => !s.locationIds || s.locationIds.includes(activeLocationId));
  const pool = inLocation.length > 0 ? inLocation : clinicians.length > 0 ? clinicians : staff;
  return pool.slice(0, MAX_PROVIDER_COLUMNS).map((s) => s.userId);
}

// Orden de granularidad, del panorama al detalle.
const VIEW_MODES: ViewMode[] = ['month', 'week', 'day'];

/** Teléfono: Día en lista por defecto y Mes como calendario de puntos (critique-ops §1, research §1.4). */
const PHONE_QUERY = '(max-width: 767px)';
/** Desde aquí «En clínica» y «Pendientes» van en una columna fija junto a la agenda. */
const SIDE_PANEL_QUERY = '(min-width: 1280px)';
const VIEW_LABEL: Record<ViewMode, string> = {
  month: copy.monthView,
  day: copy.dayView,
  week: copy.weekView,
};

/**
 * The `{ from, to }` fetch range for the active view + selected date, in the
 * sede zone (DX-378): the agenda's days are the sede's days, in any browser.
 */
function rangeFor(mode: ViewMode, date: string, timeZone: string): { from: string; to: string } {
  if (mode === 'month') return monthGridRange(date, timeZone);
  if (mode === 'week') return wallWeekRange(date, timeZone);
  return wallDayRange(date, timeZone);
}

/** Weekday + day + month label for the day-panel header, e.g. "lunes, 15 de marzo". */
function longDayLabel(date: string): string {
  return civilDateLabel(date, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** The week's range label for the Semana nav, e.g. "9 – 15 de marzo" (or
 * spanning months, "30 mar – 5 abr"). Civil days: no zone involved. */
function weekRangeLabel(date: string): string {
  const start = civilWeekStart(date);
  const end = addCivilDays(start, 6);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const startStr = civilDateLabel(start, {
    day: 'numeric',
    ...(sameMonth ? {} : { month: 'short' }),
  });
  const endStr = civilDateLabel(end, { day: 'numeric', month: 'long' });
  return `${startStr} – ${endStr}`;
}

/** Suma `mins` a una hora "HH:mm" y devuelve "HH:mm" (acota a 23:59). */
function addMinutesToTime(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(h * 60 + m + mins, 24 * 60 - 1);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Salto a una fecha (DatePicker de la sede: dd/mm/aaaa, nunca el formato del
 * navegador). Lo que se escribe a medias no mueve la agenda: solo un día
 * completo; al cambiar el día desde fuera (‹ ›, Hoy), el campo se alinea.
 */
function AgendaDateField({ date, onDateChange }: { date: string; onDateChange: (date: string) => void }) {
  const [draft, setDraft] = useState<string | null>(date);
  const [shown, setShown] = useState(date);
  if (date !== shown) {
    setShown(date);
    setDraft(date);
  }
  return (
    <DatePicker
      aria-label={copy.dateLabel}
      value={draft}
      onChange={(next) => {
        setDraft(next);
        if (next && isCivilDay(next)) onDateChange(next);
      }}
      className="w-[10.5rem] shrink-0"
    />
  );
}

interface AgendaViewProps {
  token: string;
}

/**
 * Composes the day/provider selectors + `AppointmentForm` (revealed inline —
 * this app has no modal/dialog primitive yet, see `tooth-record-panel.tsx` /
 * `clinical-entries-list.tsx` for the same inline-section convention) +
 * `DayAgenda`. Mirrors `OdontogramTab`'s refresh-without-unmount pattern:
 * after `AppointmentForm` creates a cita, `handleAppointmentCreated` re-fetches
 * the day's appointments via `refreshing` (a small non-blocking "Actualizando…"
 * indicator) instead of `loading` (the full-page state), so `DayAgenda` and
 * the form stay mounted — no remount, no lost scroll/focus.
 *
 * Extracted out of `agenda/page.tsx` (review fix) — same boundary as
 * `patients/[id]/page.tsx` delegating to `OdontogramTab`: the page stays a
 * thin hydration-gate shell, and this component (client-only, no `page.tsx`
 * wrapper) carries all the stateful orchestration so it's unit-testable —
 * see `agenda-view.test.tsx`.
 */
export function AgendaView({ token }: AgendaViewProps) {
  // DX-378: la agenda va en la zona y el reloj de la sede, nunca en los del
  // navegador. Sin ellos no hay días que contar: el error de la sede con su
  // Reintentar en lugar de la agenda.
  const sede = useSedeClock(token);
  if (sede.status === 'loading') {
    return (
      <div role="status" aria-live="polite" className="flex flex-col gap-3">
        <span className="sr-only">{copy.loading}</span>
        <Skeleton aria-hidden className="h-9 w-64" />
        <Skeleton aria-hidden className="h-96 w-full" />
      </div>
    );
  }
  if (sede.status === 'error') {
    return (
      <SedeConfigError
        kind={sede.kind}
        description={sede.message}
        onRetry={sede.retry}
        locationId={sede.locationId}
      />
    );
  }
  return <AgendaScreen token={token} clock={sede.clock} />;
}

/** La agenda con el reloj de la sede ya resuelto. */
function AgendaScreen({ token, clock }: AgendaViewProps & { clock: AgendaClock }) {
  const timeZone = clock.timeZone;
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  // Truthy is all that's needed — the rendered `FieldError` shows a fixed
  // short label (`copy.staffFieldError`), never the server's message.
  const [staffError, setStaffError] = useState(false);
  const [staffReloadKey, setStaffReloadKey] = useState(0);
  const [providerId, setProviderId] = useState('');

  const [selectedDate, setSelectedDate] = useState(() => sedeToday(timeZone));
  // Today in the sede — stable across renders so the calendar's "today"
  // highlight and the "Hoy" button never drift mid-session; recomputed only
  // when the sede of the screen changes to one in another zone (DX-378).
  const [todayIn, setTodayIn] = useState(() => ({ timeZone, day: sedeToday(timeZone) }));
  let today = todayIn.day;
  if (todayIn.timeZone !== timeZone) {
    today = sedeToday(timeZone);
    setTodayIn({ timeZone, day: today });
  }
  // Mes (calendar) | Semana | Día. Sin una elección explícita, la vista de
  // partida depende del ancho: en escritorio y tablet, el Mes (todas las
  // citas de la clínica; elegir un día abre su lista en un panel); en el
  // teléfono, el Día en lista (hora · paciente · profesional · estado), que es
  // lo que se lee con el pulgar (research §1.4). Elegir una vista o una
  // presentación la fija para el resto de la sesión de la pantalla.
  const phone = useMediaQuery(PHONE_QUERY);
  const [pickedView, setPickedView] = useState<ViewMode | null>(null);
  const [pickedDayLayout, setPickedDayLayout] = useState<DayLayout | null>(null);
  const viewMode: ViewMode = pickedView ?? (phone ? 'day' : 'month');
  const dayLayout: DayLayout = pickedDayLayout ?? (phone ? 'list' : 'columns');
  // `null` = todavía la selección por defecto (se deriva del personal).
  const [pickedColumnIds, setPickedColumnIds] = useState<string[] | null>(null);
  // DX-211: «Columnas: Profesionales | Sillones», recordado por usuario.
  const [columnsBy, setColumnsBy] = useState<ColumnsBy>(() => readColumnsBy(getTokenUserId(token)));
  // Sillones de la sede activa (también los inactivos: sus citas los nombran).
  // Best-effort: sin ellos la agenda sigue por profesional.
  const [chairs, setChairs] = useState<Chair[]>([]);
  const [chairsReloadKey, setChairsReloadKey] = useState(0);
  // Horario de la sede activa (sombreado de la vista en columnas). Best-effort:
  // si no se puede leer no se sombrea nada; el servidor sigue validando (422).
  const [hours, setHours] = useState<BusinessHours | null>(null);
  // DX-233: cuadrante del día en la sede activa (horario de cada profesional).
  // Best-effort, como el horario de la sede: sin él no se sombrea ni se oculta.
  const [roster, setRoster] = useState<Roster | null>(null);
  const [showAllProviders, setShowAllProviders] = useState(false);
  const [movingAppointment, setMovingAppointment] = useState<Appointment | null>(null);
  // DX-509-bis: el arrastre de un sobrecupo que chocó abre «Mover a…» con el destino y el siguiente hueco.
  // DX-562: el arrastre de una cita de serie abre «Mover a…» con ese destino.
  const [moveInitialTarget, setMoveInitialTarget] = useState<MoveTarget | null>(null);
  const [moveCollision, setMoveCollision] = useState<{ target: MoveTarget; error: unknown; message: string } | null>(
    null,
  );
  const [movePendingId, setMovePendingId] = useState<string | null>(null);
  // DX-479: soltar en un sillón con otro profesional por defecto pregunta antes del PATCH.
  const [chairProviderOffer, setChairProviderOffer] = useState<{
    appointment: Appointment;
    patch: MovePatch;
    chair: Chair;
    offeredProviderId: string;
  } | null>(null);
  const role = getTokenRole(token);
  const canMove = canMoveAppointments(role);
  // DX-567: tira «Agendado» (ADMIN, DENTIST con lo suyo, FINANCIAL_REPORTS_VIEW).
  // RECEPTION y ASSISTANT sin el permiso no la ven ni piden el endpoint.
  const permissions = useEffectivePermissions();
  const showScheduledStrip = canSeeScheduledProduction(role, permissions);
  const scheduledOwnOnly = scheduledProductionOwnByRole(role, permissions);
  // DX-122: bloqueos de agenda (Día y Semana) y «Pendientes por agendar».
  const canWriteBlocks = canWriteScheduleBlocks(role);
  const ownBlocksOnly = blocksOwnAgendaOnly(role);
  const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);
  const [blocksReloadKey, setBlocksReloadKey] = useState(0);
  const [locations, setLocations] = useState<ClinicLocation[]>([]);
  const [activeLocationId] = useState(getActiveLocationId);
  const [showBlockDialog, setShowBlockDialog] = useState(false);
  // DX-470: «Atender sin cita».
  const [showWalkIn, setShowWalkIn] = useState(false);
  // DX-339: agenda de contingencia en PDF (ADMIN y RECEPTION).
  const [showContingency, setShowContingency] = useState(false);
  const [removingBlock, setRemovingBlock] = useState<ScheduleBlockLike | null>(null);
  // DX-471: «Quitar desde este día» de una serie de reservados (día civil de la sede).
  const [removeSeriesFrom, setRemoveSeriesFrom] = useState<string | null>(null);
  // DX-471: la etiqueta de un bloqueo abre su edición (con «Quitar» dentro).
  const [editingBlock, setEditingBlock] = useState<ScheduleBlock | null>(null);
  const [removeBlockError, setRemoveBlockError] = useState<string | null>(null);
  const [removingBlockPending, setRemovingBlockPending] = useState(false);
  const [waitlistReloadKey, setWaitlistReloadKey] = useState(0);
  const waitlist = useWaitlist(token, waitlistReloadKey);
  // Desde 1280 px la lista va en un panel lateral fijo; por debajo, en un
  // cajón. Se monta UNA sola de las dos (revisión H4).
  const wide = useMediaQuery(SIDE_PANEL_QUERY);
  const waitlistCount = waitlist.loading || waitlist.error ? null : waitlist.total;
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  // DX-200: panel «En clínica» (lateral desde 1280 px; si no, en un cajón).
  // Se relee al cambiar un estado en la agenda, además de su sondeo.
  const [inClinicReloadKey, setInClinicReloadKey] = useState(0);
  const requestLocations = useSessionLocations(token);
  const inClinic = useInClinic(token, { reloadKey: inClinicReloadKey });
  const [inClinicOpen, setInClinicOpen] = useState(false);
  const chooseLocationOnClose = useRef(false);
  const inClinicTotal = inClinic.view ? inClinicCount(inClinic.view) : null;
  // DX-210: el hueco libre (o la cita recién cancelada) a ocupar.
  const [fillSlot, setFillSlot] = useState<OpeningSlot | null>(null);
  // Whether the day panel (right drawer / bottom sheet) is open — opened by
  // clicking a day in the month calendar; shows that day's appointments
  // without pushing the calendar or scrolling the page.
  const [dayPanelOpen, setDayPanelOpen] = useState(false);

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [appointmentsLoading, setAppointmentsLoading] = useState(false);
  const [appointmentsLoadError, setAppointmentsLoadError] = useState<string | null>(null);
  const [appointmentsRefreshing, setAppointmentsRefreshing] = useState(false);
  // Bumped by the retry button on any of the three views' `SectionError` —
  // Mes/Día pass it straight through as `MonthAgenda`/`DayAgenda`'s `onRetry`
  // prop; Semana's error is hand-rolled here instead (no `WeekTimeGrid` error
  // prop exists), so it wires the same key directly. Either way this is the
  // one thing that forces the load effect below to refire.
  const [appointmentsReloadKey, setAppointmentsReloadKey] = useState(0);


  const [showForm, setShowForm] = useState(false);
  // Prefill for `AppointmentForm` when opened from an empty slot in
  // `WeekTimeGrid` (`handleSelectSlot`) — falls back to `selectedDate` alone
  // (no start/end) when the form is opened via the "Nueva cita" toggle
  // instead.
  const [slotPrefill, setSlotPrefill] = useState<
    { date: string; startTime?: string; endTime?: string; providerId?: string; chairId?: string } | null
  >(null);
  // The appointment whose detail sheet (status change + confirmación por
  // enlace) is open — set by `WeekTimeGrid`'s `onSelectAppointment` and by the
  // "Detalle" button of `DayAgenda` rows (Día view and the month's day panel).
  const [detailAppointment, setDetailAppointment] = useState<Appointment | null>(null);
  // DX-170: la cita cuya evolución se está registrando (modal abierto).
  const [evolutionFor, setEvolutionFor] = useState<Appointment | null>(null);
  // DX-563: la cita desde la que se agenda al resto de la familia.
  const [familyFor, setFamilyFor] = useState<Appointment | null>(null);

  // Provider filter defaults to '' = "Todos los profesionales" (the month
  // calendar shows the whole clinic; `listAppointments` omits `providerId`
  // when it's empty). A specific provider narrows every view.

  // Status-change control (`DayAgenda`'s `onStatusChange`/`updatingId` props):
  // `updatingId` tracks which row's PATCH is in flight so `DayAgenda` can
  // disable just that row's select; a failed PATCH surfaces via
  // `notifyError` (background, rung 3) instead of blocking state.
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  // DX-273: salir de «Completada» pide un motivo (modal).
  const [completedExit, setCompletedExit] = useState<{
    id: string;
    to: AppointmentStatus;
  } | null>(null);
  // DX-279: cancelar pide quién cancela y el motivo (modal), y avisa si es tardía.
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  // El selector de estado desde el que se abrió: al cerrar el diálogo el foco
  // vuelve ahí (Radix lo devolvería a la opción de la lista, que ya no existe).
  const statusReturnFocus = useRef<HTMLElement | null>(null);
  // DX-538: el fallo de una acción del detalle, dentro del detalle.
  // DX-538-bis: `retry` nulo cuando la API lo rechazó (4xx): repetirlo daría lo mismo.
  const [detailError, setDetailError] = useState<{
    message: string;
    retry: (() => Promise<void>) | null;
  } | null>(null);

  // Fetch active staff once (retriable) — feeds the provider selector.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function load() {
      setStaffLoading(true);
      try {
        const data = await listStaff(token);
        if (cancelled) return;
        setStaff(data);
        setStaffError(false);
      } catch {
        if (cancelled) return;
        setStaffError(true);
      } finally {
        if (!cancelled) setStaffLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, staffReloadKey]);

  // Con una sede activa, su horario. En «Todas las sedes» se mezclan citas de
  // sedes con horarios distintos: solo se sombrea si la clínica tiene UNA sede
  // (si no, el sombreado de una sede mentiría sobre las demás).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function load() {
      if (getActiveLocationId() === null) {
        const locations = await requestLocations();
        if (locations.length !== 1) return;
      }
      const h = await getLocationSchedule(token);
      if (!cancelled) setHours(h);
    }
    load().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, requestLocations]);

  // DX-233: en Día (columnas) con una sede activa, el cuadrante de ese día.
  // En «Todas las sedes» no hay una sede con la que comparar: nada.
  const rosterWanted = viewMode === 'day' && dayLayout === 'columns' && activeLocationId !== null;
  useEffect(() => {
    if (!token || !rosterWanted || activeLocationId === null) return;
    let cancelled = false;
    getRoster(token, { weekStart: selectedDate, days: 1, locationId: activeLocationId })
      .then((r) => {
        if (!cancelled) setRoster(r);
      })
      .catch(() => {
        if (!cancelled) setRoster(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, rosterWanted, activeLocationId, selectedDate, appointmentsReloadKey]);

  // DX-211: sillones de la sede activa (en «Todas las sedes» no hay columnas por sillón).
  useEffect(() => {
    if (!token || activeLocationId === null) return;
    let cancelled = false;
    listChairs(token, activeLocationId, { includeInactive: true })
      .then((data) => {
        if (!cancelled) setChairs(data);
      })
      .catch(() => {
        if (cancelled) return;
        setChairs([]);
        // Quien trabaja por sillón se entera (escalón 3, con Reintentar); a
        // quien no, no le cambia nada.
        if (readColumnsBy(getTokenUserId(token)) === 'chairs') {
          notifyError(copy.chairsError, { onRetry: () => setChairsReloadKey((k) => k + 1) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, activeLocationId, chairsReloadKey]);

  // Sedes (para «Bloquear horario»). Best-effort: sin ellas se puede bloquear
  // a un profesional en todas las sedes.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    requestLocations()
      .then((data) => {
        if (!cancelled) setLocations(data.filter((l) => l.isActive));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, requestLocations]);

  // Columnas visibles: la selección del usuario (solo ids que siguen en el
  // personal) o la de por defecto.
  const columnIds = (pickedColumnIds ?? defaultColumnIds(staff, activeLocationId)).filter((id) =>
    staff.some((s) => s.userId === id),
  );
  const columnProviders = columnIds
    .map((id) => staff.find((s) => s.userId === id))
    .filter((s): s is StaffMember => s !== undefined);
  const columnsMode = viewMode === 'day' && dayLayout === 'columns';
  // DX-211: la vista por sillón solo existe si la sede tiene alguno activo.
  const hasChairs = chairs.some((c) => c.active);
  const chairMode = columnsMode && hasChairs && columnsBy === 'chairs';
  // DX-233: el cuadrante solo vale para el día que se mira (uno viejo, de otro
  // día, no oculta ni sombrea nada). Quien tiene citas activas ese día se ve
  // siempre: ocultarlo escondería citas reales agendadas fuera de horario.
  const dayRoster = rosterWanted && roster?.from === selectedDate ? roster : null;
  const busyIds = new Set(
    appointments.filter((a) => a.status !== 'CANCELLED').map((a) => a.providerId),
  );
  const offToday = [...hiddenProviderIds(dayRoster, selectedDate)].filter(
    (id) => columnIds.includes(id) && !busyIds.has(id),
  );
  const visibleColumnProviders = showAllProviders
    ? columnProviders
    : columnProviders.filter((p) => !offToday.includes(p.userId));
  const providerRanges: Record<string, MinuteRangeDto[] | null> = Object.fromEntries(
    columnProviders.map((p) => [p.userId, rosterDayOf(dayRoster, p.userId, selectedDate)?.locationRanges ?? null]),
  );
  // Por sillón se pide toda la sede (incluidas las citas sin sillón).
  const columnsKey = columnsMode && !chairMode ? columnIds.join(',') : '';
  // Solo en columnas importa esperar al personal (en las demás vistas no se
  // vuelve a pedir la agenda cuando termina de cargar).
  const waitingForStaff = columnsMode && staffLoading;

  // Patient names come joined on each appointment (`patientFirstName` /
  // `patientLastName`, see `patientLabel`). This used to fetch a
  // `patientId -> name` map via `GET /patients?pageSize=100`, which the API
  // caps at 100 — so in a clinic with more patients than that, every
  // appointment for patient #101+ rendered as a raw UUID. Nothing to fetch
  // here anymore.

  // Full (blocking) load whenever the provider, the selected day, or the view
  // changes. No `providerId` guard: '' means "all providers" — a valid fetch
  // (`listAppointments` just omits the param), which is the month view's default.
  useEffect(() => {
    if (!token) return;
    // En columnas hace falta saber qué profesionales pedir: se espera al
    // personal; sin ninguno no hay nada que cargar (se avisa en la vista).
    if (waitingForStaff || (columnsMode && !chairMode && columnsKey === '')) return;
    let cancelled = false;
    async function load() {
      setAppointmentsLoading(true);
      try {
        const { from, to } = rangeFor(viewMode, selectedDate, timeZone);
        const data = await listAppointments(token, {
          from,
          to,
          ...(chairMode
            ? {}
            : columnsMode
              ? { providerIds: columnsKey.split(',') }
              : { providerId: providerId || undefined }),
        });
        if (cancelled) return;
        setAppointments(data);
        setAppointmentsLoadError(null);
      } catch (err) {
        if (cancelled) return;
        setAppointmentsLoadError(apiErrorMessage(err, copy.genericAppointmentsError));
      } finally {
        if (!cancelled) setAppointmentsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, providerId, selectedDate, viewMode, appointmentsReloadKey, columnsMode, chairMode, columnsKey, waitingForStaff, timeZone]);

  // DX-122: bloqueos del rango visible (Día y Semana; el Mes no los pinta).
  // Si fallan, la agenda sigue siendo correcta: aviso con Reintentar (escalón 3).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function load() {
      if (viewMode === 'month' || !selectedDate) {
        setBlocks([]);
        return;
      }
      try {
        const { from, to } = rangeFor(viewMode, selectedDate, timeZone);
        const data = await listScheduleBlocks(token, { from, to });
        if (!cancelled) setBlocks(data);
      } catch (err) {
        if (cancelled) return;
        notifyError(apiErrorMessage(err, copy.blocksError), {
          onRetry: () => setBlocksReloadKey((k) => k + 1),
        });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, viewMode, selectedDate, blocksReloadKey, timeZone]);

  /** Bloqueos que se pintan en la Semana: los del profesional elegido (o todos) y de la sede activa. */
  const weekBlocks = blocks.filter((b) =>
    providerId
      ? blockShownInColumn(b, providerId, activeLocationId)
      : activeLocationId === null || b.locationId === null || b.locationId === activeLocationId,
  );
  const staffName = (id: string) => staff.find((s) => s.userId === id)?.fullName;

  function handleWalkInCreated(result: WalkInResult) {
    const name = [result.patientFirstName, result.patientLastName].filter(Boolean).join(' ');
    toast.success(copy.walkInCreated(name));
    void refreshAppointmentsInPlace();
  }

  function handleBlockCreated() {
    setShowBlockDialog(false);
    toast.success(copy.blockCreated);
    setBlocksReloadKey((k) => k + 1);
  }

  async function confirmRemoveBlock() {
    if (!removingBlock) return;
    setRemovingBlockPending(true);
    setRemoveBlockError(null);
    try {
      if (removeSeriesFrom !== null && removingBlock.seriesId) {
        await deleteReservedSeries(token, removingBlock.seriesId, removeSeriesFrom);
      } else {
        await deleteScheduleBlock(token, removingBlock.id);
      }
      setRemovingBlock(null);
      setRemoveSeriesFrom(null);
      toast.success(copy.blockRemoved);
      setBlocksReloadKey((k) => k + 1);
    } catch (err) {
      setRemoveBlockError(apiErrorMessage(err, copy.removeBlockError));
    } finally {
      setRemovingBlockPending(false);
    }
  }

  /** Se agendó desde «Pendientes»: la agenda se refresca sin desmontar. */
  function handleWaitlistScheduled() {
    setWaitlistOpen(false);
    void refreshAppointmentsInPlace();
  }

  /**
   * DX-210: abre «Ocupar este hueco». La sede es la de la cita cancelada o,
   * para un hueco libre, la sede activa. En «Todas las sedes» solo hay huecos
   * libres si la clínica tiene UNA sede (sin ella no hay horario con el que
   * calcularlos): esa. Nunca una sede cualquiera de la lista; sin sede cierta
   * no se abre (hay que elegir la sede arriba).
   */
  function openFillOpening(
    slotProviderId: string,
    slot: { start: string; end: string },
    locationId?: string,
  ) {
    const location =
      locationId ?? activeLocationId ?? (locations.length === 1 ? locations[0].id : null);
    if (!location) return;
    if (!clock.of(location)) {
      notifyError(SEDE_LOCALE_ERROR);
      return;
    }
    setDetailAppointment(null);
    setFillSlot({ locationId: location, providerId: slotProviderId, ...slot });
  }

  function handleOpeningFilled() {
    setFillSlot(null);
    toast.success(copy.filled);
    setWaitlistReloadKey((k) => k + 1);
    void refreshAppointmentsInPlace();
  }

  function refreshAppointmentsInPlace(): Promise<void> {
    if (!token) return Promise.resolve();
    setAppointmentsRefreshing(true);
    const { from, to } = rangeFor(viewMode, selectedDate, timeZone);
    return listAppointments(token, {
      from,
      to,
      ...(chairMode
        ? {}
        : columnsMode && columnsKey !== ''
          ? { providerIds: columnsKey.split(',') }
          : { providerId: providerId || undefined }),
    })
      .then((data) => {
        setAppointments(data);
      })
      .catch((err) => {
        notifyError(apiErrorMessage(err, copy.genericRefreshError), {
          onRetry: () => refreshAppointmentsInPlaceRef.current(),
        });
      })
      .finally(() => setAppointmentsRefreshing(false));
  }

  // `refreshAppointmentsInPlace` closes over `providerId`/`selectedDate`/
  // `viewMode` from the render it was created in. The old inline retry
  // button got the current filters for free (a fresh `onClick` every
  // render); the toast's `onRetry` is built once inside the `catch` and can
  // sit on screen across renders, so it must call through a ref kept in
  // sync every render instead of closing over the function directly —
  // otherwise switching provider/date/view while the toast is still up and
  // then hitting "Reintentar" replays the *stale* filters and can overwrite
  // fresh data with the old provider's appointments.
  const refreshAppointmentsInPlaceRef = useRef(refreshAppointmentsInPlace);
  useEffect(() => {
    refreshAppointmentsInPlaceRef.current = refreshAppointmentsInPlace;
  });

  // DX-200: un paso del flujo (desde la tarjeta, el detalle o el panel)
  // refresca la agenda y el panel; por la ref, con los filtros vigentes.
  // DX-509: «Mantener en sobrecupo» al reactivar (el de «Deshacer llegada»
  // lo lleva el runner del flujo).
  const [keepOverbooked, setKeepOverbooked] = useState<KeepOverbookedPrompt | null>(null);
  const flow = usePatientFlow(token, () => {
    setInClinicReloadKey((k) => k + 1);
    void refreshAppointmentsInPlaceRef.current();
  });

  // DX-046: la respuesta del paciente por el enlace (confirmó o canceló) llega
  // sin recargar: relectura de fondo cada minuto con la pestaña visible y al
  // volver a ella. Sin estado de carga (nada parpadea) y sin pisar lo que se
  // está haciendo: con un modal abierto, un arrastre o una escritura en vuelo
  // se espera, y al terminar se relee lo que se saltó.
  const draggingRef = useRef(false);
  const editing =
    showForm ||
    detailAppointment !== null ||
    evolutionFor !== null ||
    familyFor !== null ||
    movingAppointment !== null ||
    moveCollision !== null ||
    chairProviderOffer !== null ||
    movePendingId !== null ||
    updatingId !== null ||
    completedExit !== null ||
    cancelling !== null ||
    showBlockDialog ||
    showWalkIn ||
    showContingency ||
    removingBlock !== null ||
    editingBlock !== null ||
    fillSlot !== null ||
    keepOverbooked !== null ||
    flow.pendingId !== null;
  const appointmentsQuery = JSON.stringify([
    viewMode,
    selectedDate,
    timeZone,
    chairMode,
    columnsMode ? columnsKey : null,
    chairMode || columnsMode ? null : providerId,
  ]);
  const backgroundBlocked =
    appointmentsLoading || appointmentsRefreshing || appointmentsLoadError !== null || waitingForStaff ||
    (columnsMode && !chairMode && columnsKey === '');
  // `epoch` sube en cada render con la agenda ocupada (carga, refresco en el
  // sitio, edición o arrastre): una respuesta de fondo pedida antes no pisa
  // lo que esos caminos ya escribieron.
  const backgroundState = useRef({ editing, query: appointmentsQuery, blocked: true, missed: false, epoch: 0 });
  const backgroundInFlight = useRef(false);
  function refreshAppointmentsInBackground() {
    const state = backgroundState.current;
    if (!token || state.blocked || backgroundInFlight.current) return;
    if (state.editing || draggingRef.current) {
      state.missed = true;
      return;
    }
    const query = state.query;
    const epoch = state.epoch;
    const { from, to } = rangeFor(viewMode, selectedDate, timeZone);
    backgroundInFlight.current = true;
    listAppointments(token, {
      from,
      to,
      ...(chairMode
        ? {}
        : columnsMode
          ? { providerIds: columnsKey.split(',') }
          : { providerId: providerId || undefined }),
    })
      .then((data) => {
        const now = backgroundState.current;
        // Mientras volvía, cambió la vista o empezó una edición: se descarta
        // (la próxima vuelta trae lo bueno).
        if (now.query !== query || now.blocked || now.epoch !== epoch) {
          if (now.editing || draggingRef.current) now.missed = true;
          return;
        }
        if (now.editing || draggingRef.current) {
          now.missed = true;
          return;
        }
        setAppointments((prev) => (JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
      })
      .catch(() => {
        // De fondo y en silencio: la próxima vuelta lo reintenta. Un fallo de
        // red ya pasa la agenda a «Sin conexión» (DX-405) desde el cliente.
      })
      .finally(() => {
        backgroundInFlight.current = false;
      });
  }
  useVisibleRefresh(refreshAppointmentsInBackground, {
    enabled: Boolean(token),
    intervalMs: AGENDA_REFRESH_MS,
  });
  const refreshAppointmentsInBackgroundRef = useRef(refreshAppointmentsInBackground);
  useEffect(() => {
    const state = backgroundState.current;
    state.editing = editing;
    state.query = appointmentsQuery;
    state.blocked = backgroundBlocked;
    if (editing || backgroundBlocked) state.epoch += 1;
    refreshAppointmentsInBackgroundRef.current = refreshAppointmentsInBackground;
  });
  useEffect(() => {
    if (editing || !backgroundState.current.missed) return;
    backgroundState.current.missed = false;
    refreshAppointmentsInBackgroundRef.current();
  }, [editing]);
  function handleDragActiveChange(active: boolean) {
    draggingRef.current = active;
    backgroundState.current.epoch += 1;
    if (!active && backgroundState.current.missed && !backgroundState.current.editing) {
      backgroundState.current.missed = false;
      // Tras soltar viene la escritura (`movePendingId`): se relee al acabar.
      window.setTimeout(() => refreshAppointmentsInBackgroundRef.current(), 0);
    }
  }

  /** DX-492: «Mover a…» desde «En clínica»: la agenda de al lado también cambia. */
  function handleInClinicMoved() {
    void refreshAppointmentsInPlaceRef.current();
  }

  /** Botones rápidos del flujo de una cita de la agenda (DX-200). */
  function renderFlowActions(appointment: Appointment, className = 'mt-2', compact = false) {
    return (
      <PatientFlowActions
        appointmentId={appointment.id}
        status={appointment.status}
        role={role}
        isToday={wallDay(appointment.start, timeZone) === today}
        patientName={patientLabel(appointment)}
        runner={flow}
        className={className}
        ownAppointment={appointment.providerId === userId}
        compact={compact}
      />
    );
  }

  function handleAppointmentCreated(created?: Appointment) {
    setShowForm(false);
    setSlotPrefill(null);
    announceAppointmentWarnings(created);
    refreshAppointmentsInPlace();
  }

  /** DX-562: la serie quedó creada: cuántas citas y si se avisó al paciente. */
  function handleSeriesCreated(result: CreatedAppointmentSeries) {
    setShowForm(false);
    setSlotPrefill(null);
    const notice = result.notifyReason ? SERIES_NOTIFY_REASON_LABELS[result.notifyReason] : null;
    toast.success(copy.seriesCreated(result.appointments.length), {
      description: result.patientNotified ? copy.seriesNotified : (notice ?? undefined),
    });
    refreshAppointmentsInPlace();
  }

  /** `WeekTimeGrid`'s `onSelectDay` — jumps the day selector to the clicked column and switches back to Día view, mirroring a calendar "drill in" interaction. */
  function handleSelectDay(date: string) {
    setSelectedDate(date);
    setPickedView('day');
    setDetailAppointment(null);
  }

  /** `WeekTimeGrid`'s `onSelectSlot` — opens the create form pre-filled with the clicked slot's date/start time (end defaults to +30min). */
  function handleSelectSlot(date: string, startTime: string) {
    setSlotPrefill({ date, startTime, endTime: addMinutesToTime(startTime, 30) });
    setDetailAppointment(null);
    setShowForm(true);
  }

  /** «Nueva cita» de una columna (o clic en un hueco libre): prefija el
   * profesional y, si viene, la hora (fin = +30 min, o la duración del tipo). */
  function handleNewFromColumn(columnProviderId: string, startTime?: string) {
    setSlotPrefill({
      date: selectedDate,
      providerId: columnProviderId,
      ...(startTime ? { startTime, endTime: addMinutesToTime(startTime, 30) } : {}),
    });
    setDetailAppointment(null);
    setShowForm(true);
  }

  /**
   * DX-211: «Nueva cita» de la columna de un sillón, o clic en uno de sus
   * huecos (DX-480). Solo se pasa el sillón: el formulario, con el profesional
   * vacío, propone el del sillón por defecto (`proposeProvider`); los dos
   * quedan editables y cambiar el sillón a mano nunca pisa al profesional ya
   * elegido.
   */
  function handleNewFromChair(columnId: string, startTime?: string) {
    setSlotPrefill({
      date: selectedDate,
      // Solo un sillón activo se puede elegir (los inactivos salen como
      // columna por sus citas, pero no admiten citas nuevas).
      ...(columnId !== NO_CHAIR_COLUMN && chairs.some((c) => c.id === columnId && c.active)
        ? { chairId: columnId }
        : {}),
      ...(startTime ? { startTime, endTime: addMinutesToTime(startTime, 30) } : {}),
    });
    setDetailAppointment(null);
    setShowForm(true);
  }

  function selectColumnsBy(value: ColumnsBy) {
    setColumnsBy(value);
    writeColumnsBy(getTokenUserId(token), value);
  }

  /**
   * Arrastre soltado (DX-121): la tarjeta pasa YA a su destino (vista previa
   * confirmada) y se hace UN PATCH. Si el servidor lo rechaza (409 solape, 422
   * fuera de horario...), la cita vuelve a su sitio y el mensaje sale en un
   * aviso con Reintentar: nunca queda a medias.
   */
  async function handleDrop(appointment: Appointment, patch: MovePatch) {
    if (!token) return;
    // DX-562: una cita pendiente de una serie pregunta «Solo esta cita» o
    // «Esta y las siguientes»: el arrastre abre «Mover a…» con ese destino.
    if (appointment.series && isPendingSeriesStatus(appointment.status) && clock.of(appointment.locationId)) {
      setMoveCollision(null);
      setMoveInitialTarget({
        start: patch.start ?? appointment.start,
        end: patch.end ?? appointment.end,
        providerId: patch.providerId ?? appointment.providerId,
        ...(patch.chairId === undefined ? {} : { chairId: patch.chairId }),
      });
      setMovingAppointment(appointment);
      return;
    }
    // DX-479: a un sillón con OTRO profesional por defecto: se pregunta antes
    // de mover (el profesional nunca cambia solo); «Mantener» es lo de siempre.
    const targetChair = typeof patch.chairId === 'string' ? chairs.find((c) => c.id === patch.chairId) : undefined;
    const offered = targetChair
      ? offeredProvider(patch.providerId ?? appointment.providerId, targetChair, staff.map((s) => s.userId))
      : null;
    if (targetChair && offered !== null) {
      setChairProviderOffer({ appointment, patch, chair: targetChair, offeredProviderId: offered });
      return;
    }
    await performDrop(appointment, patch);
  }

  /** El PATCH del arrastre, ya decidido el profesional. */
  async function performDrop(appointment: Appointment, patch: MovePatch) {
    if (!token) return;
    // La tarjeta pasa YA a su destino; el sillón, con su nombre para la columna.
    const chairPatch =
      patch.chairId === undefined
        ? {}
        : { chairId: patch.chairId, chair: chairs.find((c) => c.id === patch.chairId) ?? null };
    setAppointments((prev) =>
      prev.map((a) => (a.id === appointment.id ? { ...a, ...patch, ...chairPatch } : a)),
    );
    setMovePendingId(appointment.id);
    try {
      const updated = await updateAppointment(token, appointment.id, patch);
      toast.success(
        patch.chairId === undefined
          ? copy.moved
          : copy.movedTo(
              patch.chairId === null ? copy.noChair : `«${chairPatch.chair?.name ?? ''}»`,
              patch.start && patch.end ? sedeTimeRange(patch.start, patch.end, clock.of(appointment.locationId)) : null,
            ),
      );
      announceAppointmentWarnings(updated);
      await refreshAppointmentsInPlace();
    } catch (err) {
      setAppointments((prev) =>
        prev.map((a) => (a.id === appointment.id ? appointment : a)),
      );
      // DX-509-bis: un sobrecupo que no cabe ahí: «Mover a…» con el siguiente hueco libre.
      if (canOfferNextOpening(appointment, err) && clock.of(appointment.locationId)) {
        const target: MoveTarget = {
          start: patch.start ?? appointment.start,
          end: patch.end ?? appointment.end,
          providerId: patch.providerId ?? appointment.providerId,
          ...(patch.chairId === undefined ? {} : { chairId: patch.chairId }),
        };
        setMoveCollision({ target, error: err, message: apiErrorMessage(err, copy.genericMoveError) });
        setMovingAppointment(appointment);
        return;
      }
      // DX-133: un 4xx (solape, fuera de horario) repetiría el mismo rechazo: sin «Reintentar».
      notifyError(
        apiErrorMessage(err, copy.genericMoveError),
        isRejection(err) ? undefined : { onRetry: () => performDrop(appointment, patch) },
      );
    } finally {
      setMovePendingId(null);
    }
  }

  /** DX-479: «Asignar a X» pasa la cita al profesional del sillón: eso ya es reagendar (hueco entero). */
  function assignOfferedProvider() {
    if (!chairProviderOffer) return;
    const { appointment, patch, offeredProviderId } = chairProviderOffer;
    setChairProviderOffer(null);
    void performDrop(appointment, {
      ...patch,
      start: patch.start ?? appointment.start,
      end: patch.end ?? appointment.end,
      providerId: offeredProviderId,
    });
  }

  /** «Mover a…»: sin el reloj de la sede de la cita no se puede elegir su hora. */
  function requestMove(appointment: Appointment) {
    if (!clock.of(appointment.locationId)) {
      notifyError(SEDE_LOCALE_ERROR);
      return;
    }
    setMoveCollision(null);
    setMoveInitialTarget(null);
    setMovingAppointment(appointment);
  }

  /** «Mover a…» confirmado por el servidor: cierra el modal, lo anuncia y refresca. */
  function handleMoved(updated: Appointment) {
    setMovingAppointment(null);
    setMoveCollision(null);
    setMoveInitialTarget(null);
    toast.success(copy.moved);
    announceAppointmentWarnings(updated);
    void refreshAppointmentsInPlace();
  }

  /** DX-562: «Esta y las siguientes» movidas: cierra, lo anuncia y refresca. */
  function handleSeriesMoved(result: AppointmentSeriesChange) {
    setMovingAppointment(null);
    setMoveCollision(null);
    setMoveInitialTarget(null);
    toast.success(copy.seriesMoved(result.appointments.length));
    void refreshAppointmentsInPlace();
  }

  /** Abre el detalle de una cita desde Día o desde el panel del día del Mes.
   * Cierra el panel del día para no apilar dos hojas. */
  function openAppointmentDetail(appointment: Appointment) {
    setDayPanelOpen(false);
    setDetailAppointment(appointment);
  }

  /** `MonthAgenda`'s `onSelectDay` — selects the day and opens the day panel
   * (right drawer / bottom sheet) with that day's appointments; the calendar
   * stays put, nothing pushes the page. */
  function handleSelectMonthDay(date: string) {
    setSelectedDate(date);
    // En el teléfono la lista del día va debajo del calendario (sin hoja).
    if (!phone) setDayPanelOpen(true);
  }

  /** Segmented "Vista" control — switches view and clears any open detail;
   * leaving Mes also closes the day panel. */
  function selectView(mode: ViewMode) {
    setPickedView(mode);
    setDetailAppointment(null);
    if (mode !== 'month') setDayPanelOpen(false);
  }

  /** Toolbar "Nueva cita" — opens the create form for the selected date (no
   * slot prefill); also closes the day panel so the two overlays don't stack. */
  function openNewAppointment() {
    setSlotPrefill(null);
    setDayPanelOpen(false);
    setShowForm(true);
  }

  // A4: la paleta de comandos abre «Nueva cita» — con `?nueva=cita` si viene
  // de otra pantalla, o con un evento si ya está en la Agenda. El parámetro se
  // retira de la URL para que recargar no vuelva a abrir el formulario.
  const openNewAppointmentRef = useRef(openNewAppointment);
  useEffect(() => {
    openNewAppointmentRef.current = openNewAppointment;
  });
  useEffect(() => {
    const open = () => openNewAppointmentRef.current();
    const params = new URLSearchParams(window.location.search);
    if (params.get(NEW_APPOINTMENT_PARAM) === 'cita') {
      params.delete(NEW_APPOINTMENT_PARAM);
      const rest = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
      open();
    }
    window.addEventListener(NEW_APPOINTMENT_EVENT, open);
    return () => window.removeEventListener(NEW_APPOINTMENT_EVENT, open);
  }, []);

  // DX-567: `?cita=<id>` (desde «Previsión» en Reportes) abre esa cita: su día
  // en la zona de su sede, la vista Día y su detalle. El parámetro se retira
  // de la URL (recargar no la reabre); si no existe o no se puede ver, aviso y
  // la agenda normal. Se lee una vez al montar, como `?nueva=cita`. Solo un
  // UUID: otro valor (`../payments/…`) se quita de la URL sin pedir nada.
  const [linkedAppointmentId, setLinkedAppointmentId] = useState<string | null>(() =>
    typeof window === 'undefined'
      ? null
      : appointmentIdFromParam(new URLSearchParams(window.location.search).get(APPOINTMENT_PARAM)),
  );
  const [linkedAppointmentAttempt, setLinkedAppointmentAttempt] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has(APPOINTMENT_PARAM)) {
      params.delete(APPOINTMENT_PARAM);
      const rest = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
    }
    if (!linkedAppointmentId) return;
    let cancelled = false;
    async function openLinked(id: string) {
      try {
        const found = await getAppointment(token, id);
        if (cancelled) return;
        const zone = clock.of(found.locationId)?.timeZone ?? timeZone;
        setSelectedDate(wallDay(found.start, zone));
        setPickedView('day');
        setDayPanelOpen(false);
        setDetailAppointment(found);
        setLinkedAppointmentId(null);
      } catch (err) {
        if (cancelled) return;
        setLinkedAppointmentId(null);
        const missing = err instanceof ApiError && (err.status === 404 || err.status === 403 || err.status === 400);
        if (missing) {
          notifyError(copy.linkedAppointmentMissing);
        } else {
          notifyError(apiErrorMessage(err, copy.linkedAppointmentError), {
            onRetry: () => {
              setLinkedAppointmentId(id);
              setLinkedAppointmentAttempt((n) => n + 1);
            },
          });
        }
      }
    }
    void openLinked(linkedAppointmentId);
    return () => {
      cancelled = true;
    };
    // `clock` y `timeZone` son los de la pantalla ya resuelta: solo cuenta el id pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedAppointmentId, linkedAppointmentAttempt, token]);

  // The selected day's appointments, derived from the month's fetched set —
  // no extra request; the panel and the calendar share one source of truth.
  const selectedDayAppointments = appointments.filter(
    (a) => wallDay(a.start, timeZone) === selectedDate,
  );

  /**
   * `DayAgenda`'s `onStatusChange` — `PATCH`es the appointment's status, then
   * refreshes the day list in place (same no-remount pattern as
   * `handleAppointmentCreated`) so the badge reflects the new status without
   * losing scroll/focus. `refreshAppointmentsInPlace()` is `await`ed (not
   * fire-and-forget) so `updatingId` — and therefore the row's disabled
   * status selector — stays set for the *whole* window until the refetched
   * `appointments` state actually lands, not just until the PATCH settles;
   * otherwise the select would briefly re-enable showing the stale
   * pre-change status (review fix).
   */
  /** DX-299: los diálogos que abre el selector de estado le devuelven el foco al cerrarse. */
  function restoreStatusFocus(event: Event) {
    const trigger = statusReturnFocus.current;
    statusReturnFocus.current = null;
    if (!trigger?.isConnected) return;
    event.preventDefault();
    trigger.focus();
  }

  async function handleStatusChange(
    id: string,
    status: AppointmentStatus,
    trigger?: HTMLElement | null,
  ) {
    if (!token) return;
    setDetailError(null);
    const before = appointments.find((a) => a.id === id);
    // DX-279: cancelar va por el modal de origen y motivo (también desde
    // «Completada», que pide además el motivo de esa salida).
    if (status === 'CANCELLED' && before && before.status !== 'CANCELLED') {
      statusReturnFocus.current = trigger ?? null;
      setCancelling(before);
      return;
    }
    // DX-273: la salida de «Completada» va por el modal del motivo.
    if (before?.status === 'COMPLETED' && status !== 'COMPLETED') {
      statusReturnFocus.current = trigger ?? null;
      setCompletedExit({ id, to: status });
      return;
    }
    setUpdatingId(id);
    try {
      // DX-267-bis: reactivar pasa por las reglas de mover; sus avisos (fuera
      // del horario del profesional, bloqueo que deja agendar) se enseñan.
      announceAppointmentWarnings(await updateAppointment(token, id, { status }));
      await afterStatusChange();
    } catch (err) {
      // DX-509: reactivar una urgencia en sobrecupo cuya hora ya ocupa otra
      // cita: la decisión de mantenerla en sobrecupo es explícita.
      if (err instanceof ApiError && err.code === OVERBOOK_SLOT_TAKEN) {
        setKeepOverbooked({
          message: apiErrorMessage(err, copy.genericStatusChangeError),
          confirm: async () => {
            const kept = await updateAppointment(token, id, { status, keepOverbooked: true });
            toast.success(copy.reactivatedOverbooked);
            announceAppointmentWarnings(kept);
            await afterStatusChange();
          },
        });
        return;
      }
      const message = apiErrorMessage(err, copy.genericStatusChangeError);
      const retry = isRejection(err) ? null : () => handleStatusChange(id, status, trigger);
      // DX-538: con el detalle abierto, el aviso con botón no se podría pulsar.
      if (detailAppointment?.id === id) setDetailError({ message, retry });
      else notifyError(message, retry ? { onRetry: retry } : undefined);
    } finally {
      setUpdatingId(null);
    }
  }

  /**
   * Tras cambiar el estado: DX-122 cancelar o no-show deja al paciente en
   * «Pendientes por agendar» y reactivar lo saca (revisión H1); DX-200
   * completar o cancelar a alguien en la clínica lo saca del panel.
   */
  async function afterStatusChange() {
    setWaitlistReloadKey((k) => k + 1);
    setInClinicReloadKey((k) => k + 1);
    notifyInClinicChanged();
    await refreshAppointmentsInPlace();
  }

  /** DX-562: «Esta y las siguientes» canceladas (sin ofrecer ocupar cada hueco). */
  async function handleSeriesCancelled(result: AppointmentSeriesChange) {
    setCancelling(null);
    toast.success(copy.seriesCancelled(result.appointments.length));
    await afterStatusChange();
  }

  /** DX-279: la cita quedó cancelada con su origen y motivo. */
  async function handleCancelled(before: Appointment) {
    setCancelling(null);
    // DX-210: la cita recién cancelada deja un hueco: se ofrece ocuparlo.
    const offersOpening =
      new Date(before.end).getTime() > Date.now() &&
      canSeeOpeningCandidates(role, getTokenUserId(token), before.providerId);
    toast.success(
      copy.cancelled,
      offersOpening
        ? {
            action: {
              label: copy.fillOpening,
              onClick: () =>
                openFillOpening(
                  before.providerId,
                  { start: before.start, end: before.end },
                  before.locationId,
                ),
            },
          }
        : undefined,
    );
    await afterStatusChange();
  }

  /** DX-273: la cita salió de «Completada»: aviso con el mínimo recalculado. */
  async function handleCompletedExitDone(result: AppointmentWriteDetail) {
    setCompletedExit(null);
    const summary = result.completedExit ? completedExitSummary(result.completedExit, (day) => stampPainters(clock).civilDate(day, result.locationId))
      : [];
    toast.success(copy.completedExitDone(STATUS_LABELS[result.status]), {
      description: summary.length ? summary.join(' ') : undefined,
    });
    setWaitlistReloadKey((k) => k + 1);
    setInClinicReloadKey((k) => k + 1);
    notifyInClinicChanged();
    await refreshAppointmentsInPlace();
  }

  /** DX-210: marcar o desmarcar «Adelantar si hay hueco» desde el detalle. */
  async function handleWantsEarlierChange(id: string, wantsEarlier: boolean) {
    if (!token) return;
    setDetailError(null);
    setUpdatingId(id);
    try {
      await updateAppointment(token, id, { wantsEarlier });
      await refreshAppointmentsInPlace();
    } catch (err) {
      const message = apiErrorMessage(err, copy.wantsEarlierError);
      const retry = isRejection(err) ? null : () => handleWantsEarlierChange(id, wantsEarlier);
      if (detailAppointment?.id === id) setDetailError({ message, retry });
      else notifyError(message, retry ? { onRetry: retry } : undefined);
    } finally {
      setUpdatingId(null);
    }
  }

  // The detail panel's displayed appointment, kept in sync with the
  // server-confirmed `appointments` array (same pattern as `DayAgenda`'s row
  // status selector, whose `value` is also read off `appointments`, not local
  // state) — so a failed status PATCH leaves the real, unchanged status
  // showing instead of the optimistic one (review fix). Falls back to
  // `detailAppointment` itself if it's since dropped out of `appointments`
  // (e.g. a day/week range change while the panel is open).
  const liveDetailAppointment = detailAppointment
    ? appointments.find((a) => a.id === detailAppointment.id) ?? detailAppointment
    : null;
  // DX-564: el tipo de la cita (con sus indicaciones) se pide solo al abrir una que las tiene.
  const preVisitTypes = useAppointmentTypeInstructions(
    token,
    liveDetailAppointment?.appointmentType?.hasPreVisitInstructions ? liveDetailAppointment.appointmentType.id : null,
  );

  const userId = getTokenUserId(token);
  // DX-567: la tira «Agendado» del rango visible (Día: el día; Semana: lunes a
  // domingo), en la sede activa y, fuera de columnas, con el profesional del
  // filtro (nunca en «solo lo suyo»: la API ya acota). Se vuelve a pedir
  // cuando cambian las citas en pantalla.
  const scheduledWeekStart = civilWeekStart(selectedDate);
  const scheduledStrip =
    showScheduledStrip && viewMode !== 'month' ? (
      <AgendaScheduledStrip
        token={token}
        from={viewMode === 'week' ? scheduledWeekStart : selectedDate}
        to={viewMode === 'week' ? addCivilDays(scheduledWeekStart, 6) : selectedDate}
        rangeLabel={viewMode === 'week' ? `de la semana ${weekRangeLabel(selectedDate)}` : `del ${longDayLabel(selectedDate)}`}
        locationId={activeLocationId}
        providerId={scheduledOwnOnly || columnsMode ? null : providerId || null}
        fmt={clock.fmt}
        refreshKey={appointments.map((a) => `${a.id}:${a.status}:${a.start}`).join('|')}
      />
    ) : null;
  // DX-378: «Ocupar este hueco» habla con el reloj de la sede del hueco.
  const fillClock = fillSlot ? clock.of(fillSlot.locationId) : null;
  // «Mover a…» elige la fecha y la hora en el reloj de la sede de la cita.
  const movingClock = movingAppointment ? clock.of(movingAppointment.locationId) : null;

  // La navegación del periodo, según la vista: ‹ › avanzan su unidad.
  const nav =
    viewMode === 'month'
      ? {
          label: monthLabel(selectedDate),
          prevLabel: copy.prevMonth,
          nextLabel: copy.nextMonth,
          step: (d: number) => addMonths(selectedDate, d),
        }
      : viewMode === 'week'
        ? {
            label: weekRangeLabel(selectedDate),
            prevLabel: copy.prevWeek,
            nextLabel: copy.nextWeek,
            step: (d: number) => addCivilDays(selectedDate, 7 * d),
          }
        : {
            label: longDayLabel(selectedDate),
            prevLabel: copy.prevDay,
            nextLabel: copy.nextDay,
            step: (d: number) => addCivilDays(selectedDate, d),
          };

  const counterClass = 'rounded-full bg-surface-active px-1.5 text-xs font-semibold tabular-nums text-ink';

  return (
    // DX-201: el icono de las citas con tareas abiertas, para todas las vistas.
    <AppointmentTaskFlagsProvider token={token} appointments={appointments}>
    <div className="flex flex-col gap-5">
      {/* Barra de la agenda. Fila 1: vista · ‹ › Hoy · fecha · periodo (en el
          teléfono, también «Nueva cita»). Fila 2, la barra de filtros: el filtro
          de profesional (con su etiqueta visible) y la presentación del Día a la
          izquierda; a la derecha, sin panel lateral, «En clínica» y «Pendientes»,
          y en escritorio las acciones, que cierra «Nueva cita» (DESIGN.md: la
          acción principal va en la barra de filtros, a la derecha, en su misma
          fila). Si no cabe, el grupo de la derecha baja entero, alineado a la
          derecha: nunca queda una fila de acciones suelta. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <SegmentedControl
            semantics="toggle"
            fullWidthOnMobile
            aria-label={copy.viewLabel}
            value={viewMode}
            onValueChange={selectView}
            options={VIEW_MODES.map((m) => ({ value: m, label: VIEW_LABEL[m] }))}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={nav.prevLabel}
                onClick={() => setSelectedDate(nav.step(-1))}
              >
                <ChevronLeft />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={nav.nextLabel}
                onClick={() => setSelectedDate(nav.step(1))}
              >
                <ChevronRight />
              </Button>
              <Button type="button" variant="outline" onClick={() => setSelectedDate(today)}>
                {copy.todayBtn}
              </Button>
            </div>
            <AgendaDateField date={selectedDate} onDateChange={setSelectedDate} />
          </div>
          <h2 className="t-title min-w-0 text-ink first-letter:uppercase" data-testid="agenda-period">
            {nav.label}
          </h2>
          {/* En el teléfono «Nueva cita» va junto al periodo; las demás acciones
              bajan, como iconos con su nombre, a la fila de «En clínica» y
              «Pendientes». */}
          {phone ? (
            <div className="ml-auto flex shrink-0 gap-2">
              <Button type="button" onClick={openNewAppointment}>
                <Plus /> {copy.newAppointment}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {staffError ? (
            <FieldError
              label={copy.staffFieldError}
              onRetry={() => setStaffReloadKey((k) => k + 1)}
              className="h-10"
            />
          ) : chairMode ? null : columnsMode ? (
            <ProviderColumnsPicker
              staff={staff}
              selected={columnIds}
              onChange={setPickedColumnIds}
              disabled={staffLoading || staff.length === 0}
            />
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
              <label htmlFor="agenda-provider" className="t-label shrink-0 text-muted">
                {copy.providerLabel}
              </label>
              <NativeSelect
                id="agenda-provider"
                disabled={staffLoading}
                value={providerId}
                onChange={(e) => setProviderId(e.target.value)}
                className="min-w-0 sm:w-56"
              >
                <option value="">{copy.allProviders}</option>
                {staff.map((s) => (
                  <option key={s.userId} value={s.userId}>
                    {s.fullName}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {viewMode === 'day' ? (
            <SegmentedControl
              semantics="toggle"
              size="sm"
              aria-label={copy.dayLayoutLabel}
              value={dayLayout}
              onValueChange={setPickedDayLayout}
              options={[
                { value: 'columns' as const, label: copy.dayColumns },
                { value: 'list' as const, label: copy.dayList },
              ]}
            />
          ) : null}
          {columnsMode && hasChairs ? (
            <div className="flex items-center gap-2">
              <span id="agenda-columns-by" className="t-label shrink-0 text-muted">
                {copy.columnsByLabel}
              </span>
              <SegmentedControl
                semantics="toggle"
                size="sm"
                aria-labelledby="agenda-columns-by"
                value={columnsBy}
                onValueChange={selectColumnsBy}
                options={[
                  { value: 'providers' as const, label: copy.columnsByProviders },
                  { value: 'chairs' as const, label: copy.columnsByChairs },
                ]}
              />
            </div>
          ) : null}
          {!wide || !phone ? (
            // DX-587: `flex-wrap` también en el teléfono: a 320 px «En clínica»,
            // «Pendientes» y los tres iconos no caben en una fila y la agenda
            // se desplazaba en horizontal; los iconos bajan a la siguiente.
            <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto sm:justify-end [&>button]:flex-1 sm:[&>button]:flex-none">
              {!wide ? (
                <>
              {/* DX-200: «En clínica», en un cajón sin panel lateral. */}
              <Button
                type="button"
                variant="secondary"
                aria-label={
                  inClinicTotal === null ? copy.inClinicButton : copy.inClinicButtonCount(inClinicTotal)
                }
                onClick={() => {
                  // QA DX-273 (D1): la hoja ya ofrece «Traer a esta cita»;
                  // el toast quedaría encima sin recibir toques.
                  dismissReservedToasts();
                  setInClinicOpen(true);
                }}
              >
                <Armchair aria-hidden /> {copy.inClinicButton}{' '}
                {inClinicTotal ? <span className={counterClass}>{inClinicTotal}</span> : null}
              </Button>
              {/* DX-122: en pantallas sin panel lateral, los pendientes van en un cajón. */}
              <Button
                type="button"
                variant="secondary"
                aria-label={waitlistCount === null ? copy.waitlistButton : copy.waitlistButtonCount(waitlistCount)}
                onClick={() => setWaitlistOpen(true)}
              >
                <ListTodo aria-hidden /> {copy.waitlistButton}{' '}
                {waitlistCount ? <span className={counterClass}>{waitlistCount}</span> : null}
              </Button>
                </>
              ) : null}
              {!phone ? (
                <>
                  {canDownloadContingencyAgenda(role) ? (
                    <Button type="button" variant="secondary" onClick={() => setShowContingency(true)}>
                      <FileDown aria-hidden /> {contingencyCopy.button}
                    </Button>
                  ) : null}
                  {canWriteBlocks ? (
                    <Button type="button" variant="secondary" onClick={() => setShowBlockDialog(true)}>
                      <CalendarOff aria-hidden /> {copy.blockSchedule}
                    </Button>
                  ) : null}
                  {canWalkIn(role) ? (
                    <Button type="button" variant="secondary" onClick={() => setShowWalkIn(true)}>
                      <Siren aria-hidden /> {walkInCopy.button}
                    </Button>
                  ) : null}
                  <Button type="button" onClick={openNewAppointment}>
                    <Plus /> {copy.newAppointment}
                  </Button>
                </>
              ) : null}
              {canWalkIn(role) && phone ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="flex-none!"
                  title={walkInCopy.button}
                  onClick={() => setShowWalkIn(true)}
                >
                  <Siren aria-hidden />
                  <span className="sr-only">{walkInCopy.button}</span>
                </Button>
              ) : null}
              {canWriteBlocks && phone ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="flex-none!"
                  title={copy.blockSchedule}
                  onClick={() => setShowBlockDialog(true)}
                >
                  <CalendarOff aria-hidden />
                  <span className="sr-only">{copy.blockSchedule}</span>
                </Button>
              ) : null}
              {canDownloadContingencyAgenda(role) && phone ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="flex-none!"
                  title={contingencyCopy.button}
                  onClick={() => setShowContingency(true)}
                >
                  <FileDown aria-hidden />
                  <span className="sr-only">{contingencyCopy.button}</span>
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div
        className={cn(
          'flex flex-col gap-5',
          wide && 'grid grid-cols-[minmax(0,1fr)_18rem] items-start gap-6',
        )}
      >
      <div className="flex min-w-0 flex-col gap-4">
        {appointmentsRefreshing && (
          <p role="status" aria-live="polite" className="text-xs font-medium text-muted">
            {copy.refreshing}
          </p>
        )}

        {/* The active view, full width. The day detail lives in a sheet (on
            the phone, the month's selected day is listed under the calendar). */}
        {viewMode === 'month' ? (
          <div className="flex flex-col gap-3">
            <MonthAgenda
              appointments={appointments}
              clock={clock}
              monthDate={selectedDate}
              selectedDate={selectedDate}
              today={today}
              onSelectDay={handleSelectMonthDay}
              loading={appointmentsLoading}
              error={appointmentsLoadError}
              onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
              compact={phone}
            />
            <AgendaStatusLegend showAlert={!phone} />
            {phone ? (
              <section aria-labelledby="agenda-selected-day" className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 id="agenda-selected-day" className="t-title text-ink first-letter:uppercase">
                    {longDayLabel(selectedDate)}
                  </h3>
                  <span className="t-caption tabular-nums text-muted">
                    {copy.dayCount(selectedDayAppointments.length)}
                  </span>
                </div>
                <DayAgenda
                  appointments={selectedDayAppointments}
                  clock={clock}
                  loading={appointmentsLoading}
                  error={appointmentsLoadError}
                  onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
                  onStatusChange={handleStatusChange}
                  role={role}
                  updatingId={updatingId}
                  onSelectAppointment={openAppointmentDetail}
                  renderActions={renderFlowActions}
                  providerName={staffName}
                />
              </section>
            ) : null}
          </div>
        ) : viewMode === 'week' ? (
          <div className="flex flex-col gap-3">
            {scheduledStrip}
            {/* `WeekTimeGrid` is purely presentational (no loading/error props,
                unlike `DayAgenda`) — mirror `DayAgenda`'s own loading/error
                branches here so Semana still surfaces the feedback the grid
                itself doesn't render. */}
            {appointmentsLoading ? (
              <p role="status" className="text-sm text-muted">
                {copy.loading}
              </p>
            ) : appointmentsLoadError ? (
              <SectionError
                description={appointmentsLoadError}
                onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
                retryLabel={copy.retry}
              />
            ) : (
              <WeekTimeGrid
                appointments={appointments}
                clock={clock}
                weekStart={civilWeekStart(selectedDate)}
                onSelectDay={handleSelectDay}
                onSelectSlot={handleSelectSlot}
                onSelectAppointment={(a) => setDetailAppointment(a)}
                blocks={weekBlocks}
                providerName={staffName}
                selectedProviderId={providerId || null}
              />
            )}
            <AgendaStatusLegend />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {scheduledStrip}
            {columnsMode && offToday.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="text-muted">{copy.hiddenProviders(offToday.length)}</span>
                <Checkbox
                  checked={showAllProviders}
                  onChange={(e) => setShowAllProviders(e.target.checked)}
                  label={copy.showAllProviders}
                />
              </div>
            ) : null}
            {dayLayout === 'list' ? (
              <DayAgenda
                appointments={appointments}
                clock={clock}
                loading={appointmentsLoading}
                error={appointmentsLoadError}
                onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
                onStatusChange={handleStatusChange}
                role={role}
                updatingId={updatingId}
                onSelectAppointment={openAppointmentDetail}
                renderActions={renderFlowActions}
                providerName={staffName}
              />
            ) : chairMode ? (
              <DayColumns
                date={selectedDate}
                clock={clock}
                providers={staff}
                chairColumns={{
                  columns: buildChairColumns(chairs, appointments),
                  columnOf: chairColumnOf,
                }}
                appointments={appointments}
                hours={hours}
                loading={appointmentsLoading}
                error={appointmentsLoadError}
                onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
                canMove={canMove}
                onSelectAppointment={openAppointmentDetail}
                onMoveRequest={requestMove}
                renderFlowAction={(a) => renderFlowActions(a, '', true)}
                onDrop={(a, target) => void handleDrop(a, target)}
                onDragActiveChange={handleDragActiveChange}
                onNewAppointment={handleNewFromChair}
                pendingId={movePendingId}
                blocks={blocks}
                activeLocationId={activeLocationId}
              />
            ) : !staffLoading && !staffError && columnProviders.length === 0 ? (
              <p role="status" className="rounded-lg border border-dashed border-border bg-surface px-4 py-8 text-center text-sm text-muted">
                {copy.noProviders}
              </p>
            ) : !showAllProviders && visibleColumnProviders.length === 0 && !appointmentsLoading ? (
              <p role="status" className="rounded-lg border border-dashed border-border bg-surface px-4 py-8 text-center text-sm text-muted">
                {copy.nobodyWorks}
              </p>
            ) : (
              <DayColumns
                date={selectedDate}
                clock={clock}
                providers={visibleColumnProviders}
                providerRanges={providerRanges}
                appointments={appointments}
                hours={hours}
                loading={appointmentsLoading || staffLoading}
                error={appointmentsLoadError}
                onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
                canMove={canMove}
                onSelectAppointment={openAppointmentDetail}
                onMoveRequest={requestMove}
                renderFlowAction={(a) => renderFlowActions(a, '', true)}
                onDrop={(a, target) => void handleDrop(a, target)}
                onDragActiveChange={handleDragActiveChange}
                onNewAppointment={handleNewFromColumn}
                pendingId={movePendingId}
                blocks={blocks}
                activeLocationId={activeLocationId}
                onSelectBlock={
                  canWriteBlocks
                    ? (block) => {
                        const full = blocks.find((b) => b.id === block.id);
                        if (full) setEditingBlock(full);
                      }
                    : undefined
                }
                // El odontólogo solo quita los suyos (la API daría 403).
                canSelectBlock={(block) => !ownBlocksOnly || block.providerId === userId}
                // DX-210: «Ocupar este hueco» (el odontólogo, solo su columna).
                onFillOpening={openFillOpening}
                canFillOpening={(pid) => canSeeOpeningCandidates(role, userId, pid)}
              />
            )}
          </div>
        )}

        {completedExit && token ? (
          <CompletedExitModal
            open
            onOpenChange={(open) => {
              if (!open) setCompletedExit(null);
            }}
            token={token}
            appointmentId={completedExit.id}
            to={completedExit.to}
            onCloseAutoFocus={restoreStatusFocus}
            onDone={(result) => void handleCompletedExitDone(result)}
          />
        ) : null}

        {cancelling && token ? (
          <CancelAppointmentDialog
            open
            onOpenChange={(open) => {
              if (!open) setCancelling(null);
            }}
            token={token}
            appointmentId={cancelling.id}
            patientName={patientLabel(cancelling)}
            fromStatus={cancelling.status}
            onCloseAutoFocus={restoreStatusFocus}
            onDone={() => void handleCancelled(cancelling)}
            series={cancelling.series}
            onSeriesDone={(result) => void handleSeriesCancelled(result)}
            onSeriesStale={() => void refreshAppointmentsInPlace()}
          />
        ) : null}

        {movingAppointment && movingClock && (
          <MoveAppointmentDialog
            key={movingAppointment.id}
            open
            onOpenChange={(open) => {
              if (!open) {
                setMovingAppointment(null);
                setMoveCollision(null);
                setMoveInitialTarget(null);
              }
            }}
            token={token}
            appointment={movingAppointment}
            clock={movingClock}
            collision={moveCollision}
            initialTarget={moveInitialTarget}
            onSeriesMoved={handleSeriesMoved}
            onSeriesStale={() => void refreshAppointmentsInPlace()}
            providers={staff}
            hours={hours}
            onMoved={handleMoved}
            chairs={chairs.filter((c) => c.locationId === movingAppointment.locationId)}
          />
        )}

        {chairProviderOffer ? (
          <ChairProviderOfferDialog
            open
            chairName={chairProviderOffer.chair.name}
            currentProviderName={staffName(chairProviderOffer.appointment.providerId) ?? ''}
            offeredProviderName={staffName(chairProviderOffer.offeredProviderId) ?? ''}
            onKeep={() => {
              const { appointment, patch } = chairProviderOffer;
              setChairProviderOffer(null);
              void performDrop(appointment, patch);
            }}
            onAssign={assignOfferedProvider}
            onCancel={() => setChairProviderOffer(null)}
          />
        ) : null}

        {/* Create-appointment form (centered dialog — protected focus for a
            multi-field task). */}
        <Dialog
          open={showForm}
          onOpenChange={(open) => {
            setShowForm(open);
            if (!open) setSlotPrefill(null);
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{copy.newAppointment}</DialogTitle>
              <DialogDescription>{copy.newAppointmentDesc}</DialogDescription>
            </DialogHeader>
            <AgendaNewAppointmentForm
              token={token}
              onCreated={handleAppointmentCreated}
              onSeriesCreated={handleSeriesCreated}
              defaultDate={slotPrefill?.date ?? selectedDate}
              defaultStartTime={slotPrefill?.startTime}
              defaultEndTime={slotPrefill?.endTime}
              defaultProviderId={slotPrefill?.providerId}
              defaultChairId={slotPrefill?.chairId}
            />
          </DialogContent>
        </Dialog>

        {/* Day panel — right drawer (sm+) / bottom sheet (mobile). Opens on a
            day click in the month view; shows that day's appointments without
            pushing the calendar or scrolling the page. */}
        <Sheet open={dayPanelOpen} onOpenChange={setDayPanelOpen}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{longDayLabel(selectedDate)}</SheetTitle>
              <SheetDescription>
                {copy.dayCount(selectedDayAppointments.length)}
              </SheetDescription>
            </SheetHeader>
            <SheetBody className="flex flex-col gap-3">
              <DayAgenda
                appointments={selectedDayAppointments}
                clock={clock}
                loading={appointmentsLoading}
                error={appointmentsLoadError}
                onRetry={() => setAppointmentsReloadKey((k) => k + 1)}
                onStatusChange={handleStatusChange}
                role={role}
                updatingId={updatingId}
                onSelectAppointment={openAppointmentDetail}
                renderActions={renderFlowActions}
                providerName={staffName}
              />
            </SheetBody>
            <SheetFooter>
              <Button
                type="button"
                className="w-full"
                onClick={() => {
                  setDayPanelOpen(false);
                  setSlotPrefill(null);
                  setShowForm(true);
                }}
              >
                <Plus /> {copy.newAppointmentForDay}
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        {/* Appointment detail (from the week grid) — same sheet, so status
            changes never render a card that grows the page. */}
        <Sheet
          open={liveDetailAppointment != null}
          onOpenChange={(open) => {
            if (!open) setDetailAppointment(null);
          }}
        >
          {liveDetailAppointment && (
            <SheetContent>
              <SheetHeader>
                <SheetTitle>
                  {patientLabel(liveDetailAppointment)}
                </SheetTitle>
                <SheetDescription>
                  {sedeTimeRange(liveDetailAppointment.start, liveDetailAppointment.end, clock.of(liveDetailAppointment.locationId))}
                </SheetDescription>
              </SheetHeader>
              <SheetBody className="flex flex-col gap-4 [&>*]:shrink-0">
                {/* DX-247: «Requiere premedicación» y las alertas, primero. */}
                <AppointmentMedicalAlerts flags={liveDetailAppointment.medicalAlerts} />
                {/* DX-279: inasistencias y cancelaciones tardías del paciente (12 meses). */}
                <AttendanceBadge counts={liveDetailAppointment.attendance} className="self-start" />
                {/* DX-509: la urgencia sigue sin ocupar la hora del profesional. */}
                <OverbookedChip
                  overbooked={liveDetailAppointment.overbooked}
                  status={liveDetailAppointment.status}
                  className="self-start"
                />
                {/* DX-016: la reservó el paciente desde la reserva online. */}
                <OnlineChip origin={liveDetailAppointment.origin} className="self-start" />
                {/* DX-562: cita de una serie («Serie · 3 de 6»). */}
                <SeriesChip series={liveDetailAppointment.series} className="self-start" />
                {liveDetailAppointment.status === 'CANCELLED' &&
                cancellationSummary(liveDetailAppointment) ? (
                  <p className="text-sm text-muted" data-testid="cancellation-summary">
                    {copy.cancelledBy} {cancellationSummary(liveDetailAppointment)}
                  </p>
                ) : null}
                {/* Quién atiende, qué tipo y para qué: lo que recepción confirma por teléfono. */}
                <DescriptionList columns={1} layout="inline">
                  {staffName(liveDetailAppointment.providerId) ? (
                    <DescriptionItem label={copy.detailProvider}>
                      {staffName(liveDetailAppointment.providerId)}
                    </DescriptionItem>
                  ) : null}
                  {/* DX-211: el sillón de la cita, con «(inactivo)» si se desactivó. */}
                  {liveDetailAppointment.chair ? (
                    <DescriptionItem label={copy.detailChair}>
                      <span data-testid="appointment-chair">{chairDisplayName(liveDetailAppointment.chair)}</span>
                    </DescriptionItem>
                  ) : null}
                  {liveDetailAppointment.appointmentType ? (
                    <DescriptionItem label={copy.detailType}>{liveDetailAppointment.appointmentType.name}</DescriptionItem>
                  ) : null}
                  {/* DX-564: las indicaciones previas del tipo, en todos sus idiomas. */}
                  {liveDetailAppointment.appointmentType?.hasPreVisitInstructions ? (
                    <AppointmentPreVisitInstructions
                      state={preVisitTypes.state}
                      onRetry={preVisitTypes.retry}
                    />
                  ) : null}
                  {liveDetailAppointment.reason ? (
                    <DescriptionItem label={copy.detailReason}>{liveDetailAppointment.reason}</DescriptionItem>
                  ) : null}
                  {/* DX-575: la última vez que el paciente la gestionó con el asistente. */}
                  {liveDetailAppointment.whatsappAssistantAt ? (
                    <DescriptionItem label={copy.detailAssistant} numeric>
                      {stampPainters(clock).dateTime(
                        liveDetailAppointment.whatsappAssistantAt,
                        liveDetailAppointment.locationId,
                      )}
                    </DescriptionItem>
                  ) : null}
                </DescriptionList>
                <CoverageDetailLine
                  coverage={liveDetailAppointment.coverage}
                  stamp={{ civilDate: (day) => stampPainters(clock).civilDate(day, liveDetailAppointment.locationId) }}
                />
                <FormField htmlFor="detail-status" label={copy.statusLabel}>
                  {/* DX-295: las flechas no cambian la cita; solo Enter o un clic. */}
                  <AppointmentStatusSelect
                    id="detail-status"
                    label={copy.statusLabel}
                    value={liveDetailAppointment.status}
                    options={statusOptionsFor(liveDetailAppointment.status, role)}
                    disabled={updatingId === liveDetailAppointment.id}
                    onChange={(status, trigger) => {
                      void handleStatusChange(liveDetailAppointment.id, status, trigger);
                    }}
                  />
                </FormField>
                {detailError ? (
                  <div className="flex flex-col items-start gap-2">
                    <InlineError variant="summary">{detailError.message}</InlineError>
                    {detailError.retry ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void detailError.retry?.()}
                      >
                        {copy.detailRetry}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                {renderFlowActions(liveDetailAppointment, '')}
                {canChangeWantsEarlier(role) &&
                (liveDetailAppointment.status === 'SCHEDULED' ||
                  liveDetailAppointment.status === 'CONFIRMED') ? (
                  <Checkbox
                    id="detail-wants-earlier"
                    checked={liveDetailAppointment.wantsEarlier}
                    disabled={updatingId === liveDetailAppointment.id}
                    onChange={(e) =>
                      void handleWantsEarlierChange(liveDetailAppointment.id, e.target.checked)
                    }
                    label={WANTS_EARLIER_LABEL}
                    description={
                      // DX-437: lo pidió el paciente desde el enlace, con su franja.
                      liveDetailAppointment.earlierRequestedAt
                        ? [
                            copy.wantsEarlierHint,
                            [
                              REQUESTED_BY_PATIENT_LABEL,
                              liveDetailAppointment.earlierWindow
                                ? EARLIER_WINDOW_LABELS[liveDetailAppointment.earlierWindow]
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ') + '.',
                          ].join(' ')
                        : copy.wantsEarlierHint
                    }
                  />
                ) : null}
                {liveDetailAppointment.status === 'CANCELLED' &&
                new Date(liveDetailAppointment.end).getTime() > Date.now() &&
                canSeeOpeningCandidates(role, userId, liveDetailAppointment.providerId) ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full sm:w-auto sm:self-start"
                    onClick={() =>
                      openFillOpening(
                        liveDetailAppointment.providerId,
                        { start: liveDetailAppointment.start, end: liveDetailAppointment.end },
                        liveDetailAppointment.locationId,
                      )
                    }
                  >
                    {copy.fillOpening}
                  </Button>
                ) : null}
                {/* DX-170: la evolución queda ligada a esta cita. Se cierra el
                    panel antes de abrir el modal: dos capas modales a la vez
                    se pelean el foco. Recepción no lo ve (la API da 403). */}
                {canRegisterEvolution(role, liveDetailAppointment, today, timeZone) ? (
                  <Button
                    type="button"
                    className="w-full sm:w-auto sm:self-start"
                    onClick={() => {
                      setEvolutionFor(liveDetailAppointment);
                      setDetailAppointment(null);
                    }}
                  >
                    <NotebookPen aria-hidden />
                    {copy.registerEvolution}
                  </Button>
                ) : null}
                {/* DX-190: el control de ortodoncia de esta cita (si el paciente tiene caso abierto). */}
                {canRegisterEvolution(role, liveDetailAppointment, today, timeZone) && canWriteOrtho(role) ? (
                  <AppointmentOrthoAction key={`ortho-${liveDetailAppointment.id}`} token={token} appointment={liveDetailAppointment} />
                ) : null}
                {/* DX-563: citas del resto de la familia el mismo día (los cuatro roles). */}
                {(liveDetailAppointment.status === 'SCHEDULED' || liveDetailAppointment.status === 'CONFIRMED') &&
                new Date(liveDetailAppointment.start).getTime() > Date.now() ? (
                  <AppointmentFamilyAction
                    key={`family-${liveDetailAppointment.id}`}
                    token={token}
                    patientId={liveDetailAppointment.patientId}
                    onOpen={() => {
                      setFamilyFor(liveDetailAppointment);
                      setDetailAppointment(null);
                    }}
                  />
                ) : null}
                <AppointmentCertificateAction key={`cert-${liveDetailAppointment.id}`} token={token} appointment={liveDetailAppointment} />
                {/* DX-572: orden de estudios o referencia desde la cita (DENTIST y ADMIN). */}
                <AppointmentExternalOrderAction key={`order-${liveDetailAppointment.id}`} token={token} appointment={liveDetailAppointment} />
                {/* DX-192: paquetes esterilizados usados en la cita (personal clínico; recepción no). */}
                {canUseSterilization(role) ? (
                  <AppointmentPackagesAction
                    key={`packages-${liveDetailAppointment.id}`}
                    token={token}
                    appointment={liveDetailAppointment}
                  />
                ) : null}
                {/* DX-201: tareas internas de la cita y «Nueva tarea» (los cuatro roles). */}
                <AppointmentTasksAction
                  key={`tasks-${liveDetailAppointment.id}`}
                  token={token}
                  appointment={liveDetailAppointment}
                  patientName={patientLabel(liveDetailAppointment)}
                />
                {/* DX-291: «Generar cargo» y «Condonar» en una inasistencia o
                    una cancelación tardía (ADMIN y RECEPTION; el servidor
                    dice si este usuario puede decidir). */}
                {(role === 'ADMIN' || role === 'RECEPTION') &&
                (liveDetailAppointment.status === 'NO_SHOW' ||
                  (liveDetailAppointment.status === 'CANCELLED' &&
                    liveDetailAppointment.lateCancellation === true)) ? (
                  <CancellationFeePanel
                    key={`fee-${liveDetailAppointment.id}-${liveDetailAppointment.status}`}
                    token={token}
                    appointmentId={liveDetailAppointment.id}
                  />
                ) : null}
                {/* `key`: el enlace generado vive solo en este panel (el backend
                    guarda únicamente su hash); al cambiar de cita se descarta. */}
                {/* DX-126: el paciente respondió al recordatorio por WhatsApp. */}
                <WhatsappReplyNotice
                  key={`wa-${liveDetailAppointment.id}`}
                  token={token}
                  appointment={liveDetailAppointment}
                  onResolved={() => void refreshAppointmentsInPlace()}
                />
                <ConfirmationLinkPanel
                  key={liveDetailAppointment.id}
                  token={token}
                  appointment={liveDetailAppointment}
                  onLinkCreated={() => void refreshAppointmentsInPlace()}
                />
                {/* DX-099: «Enviar anamnesis» antes de la cita (caduca a su
                    inicio). Solo citas aún por atender. */}
                {liveDetailAppointment.status === 'SCHEDULED' ||
                liveDetailAppointment.status === 'CONFIRMED' ? (
                  <div className="border-t border-border-subtle pt-4">
                    <AnamnesisLinkPanel
                      key={`anamnesis-${liveDetailAppointment.id}`}
                      token={token}
                      patientId={liveDetailAppointment.patientId}
                      appointmentId={liveDetailAppointment.id}
                    />
                  </div>
                ) : null}
                {/* DX-222: indicaciones postoperatorias de la cita (propuesta y entrega).
                    La `key` lleva prefijo: es hermano del panel de confirmación,
                    que ya usa el id de la cita, y dos hermanos con la misma key
                    se duplican al re-renderizar.
                    DX-250: en una cita cancelada o no-show, solo las entregas
                    anteriores (sin acciones); en una de un día que aún no llega,
                    nada (ni se pide su lista). */}
                {(() => {
                  const mode = canDeliverPostOp(role)
                    ? postOpPanelMode(liveDetailAppointment, clock.of(liveDetailAppointment.locationId))
                    : 'none';
                  return mode === 'none' ? null : (
                    <AppointmentPostOpPanel
                      key={`postop-${liveDetailAppointment.id}`}
                      token={token}
                      appointmentId={liveDetailAppointment.id}
                      clock={clock.of(liveDetailAppointment.locationId)}
                      readOnly={mode === 'readonly'}
                    />
                  );
                })()}
                {/* DX-171: la encuesta de satisfacción, solo en una cita atendida
                    (estado y envío por WhatsApp; nunca la nota). */}
                {liveDetailAppointment.status === 'COMPLETED' ? (
                  <AppointmentSurveyPanel
                    key={`survey-${liveDetailAppointment.id}`}
                    token={token}
                    appointmentId={liveDetailAppointment.id}
                    clock={clock.of(liveDetailAppointment.locationId)}
                  />
                ) : null}
                {/* DX-026: se relee al reprogramar o cambiar el estado (la API
                    recalcula los pendientes con la hora y el estado vigentes). */}
                <AppointmentRemindersPanel
                  key={`${liveDetailAppointment.id}-${liveDetailAppointment.start}-${liveDetailAppointment.status}`}
                  token={token}
                  appointmentId={liveDetailAppointment.id}
                  clock={clock.of(liveDetailAppointment.locationId)}
                />
              </SheetBody>
            </SheetContent>
          )}
        </Sheet>
      </div>

      {/* DX-122: panel lateral fijo junto a la agenda (≥ 1280 px). */}
      {wide ? (
        <aside
          aria-label={`${inClinicCopy.title} · ${waitlistCopy.title}`}
          className="sticky top-4 flex max-h-[calc(100dvh-6rem)] flex-col gap-6 divide-y divide-border-subtle overflow-y-auto overscroll-contain [&>*+*]:pt-6"
        >
          <InClinicPanel state={inClinic} role={role} runner={flow} token={token} onMoved={handleInClinicMoved} />
          <WaitlistPanel
            token={token}
            staff={staff}
            clock={clock}
            waitlist={waitlist}
            onScheduled={handleWaitlistScheduled}
          />
        </aside>
      ) : (
        /* Cajón: a pantalla completa en móvil, lateral en tablet. */
        <Sheet open={waitlistOpen} onOpenChange={setWaitlistOpen}>
          <SheetContent className="top-0 h-dvh max-h-none rounded-none border-t-0 sm:w-[26rem]">
            <SheetHeader className="sr-only">
              <SheetTitle>{waitlistCopy.title}</SheetTitle>
              <SheetDescription>{copy.waitlistSheetDescription}</SheetDescription>
            </SheetHeader>
            {/* pt-14: la X de cerrar va arriba a la derecha, sobre el título. */}
            <SheetBody className="pt-14">
              <WaitlistPanel
                token={token}
                staff={staff}
                clock={clock}
                waitlist={waitlist}
                onScheduled={handleWaitlistScheduled}
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
      </div>
      {!wide ? (
        <Sheet open={inClinicOpen} onOpenChange={setInClinicOpen}>
          <SheetContent
            className="top-0 h-dvh max-h-none rounded-none border-t-0 sm:w-[26rem]"
            onCloseAutoFocus={(event) => {
              // «Elegir sede»: al cerrar la hoja, el foco va al selector de sede
              // visible (en el teléfono, el de la barra superior). Si no hay
              // ninguno a la vista, vuelve al botón que abrió la hoja.
              if (!chooseLocationOnClose.current) return;
              chooseLocationOnClose.current = false;
              if (focusLocationSwitcher()) event.preventDefault();
            }}
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{inClinicCopy.title}</SheetTitle>
              <SheetDescription>{copy.inClinicSheetDescription}</SheetDescription>
            </SheetHeader>
            <SheetBody className="pt-14">
              <InClinicPanel
                state={inClinic}
                role={role}
                runner={flow}
                token={token}
                onMoved={handleInClinicMoved}
                onChooseLocation={() => {
                  chooseLocationOnClose.current = true;
                  setInClinicOpen(false);
                }}
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      ) : null}

      {fillSlot && fillClock ? (
        <FillOpeningPanel
          open
          onOpenChange={(open) => {
            if (!open) setFillSlot(null);
          }}
          token={token}
          slot={fillSlot}
          clock={fillClock}
          providerName={staffName(fillSlot.providerId) ?? ''}
          locationName={locations.find((l) => l.id === fillSlot.locationId)?.name ?? ''}
          canAct={canOfferOpenings(role)}
          onAssigned={handleOpeningFilled}
          onAgendaStale={() => void refreshAppointmentsInPlace()}
          onShowWaitlist={() => {
            setFillSlot(null);
            if (!wide) setWaitlistOpen(true);
          }}
        />
      ) : null}

      {evolutionFor ? (
        <NewEvolutionModal
          key={evolutionFor.id}
          open
          onOpenChange={(open) => {
            if (!open) setEvolutionFor(null);
          }}
          token={token}
          patientId={evolutionFor.patientId}
          appointment={{
            id: evolutionFor.id,
            start: evolutionFor.start,
            providerName: staffName(evolutionFor.providerId),
          }}
          onCreated={() => toast.success(copy.evolutionSaved(patientLabel(evolutionFor)))}
        />
      ) : null}

      {familyFor ? (
        <FamilyBlockDialog
          key={familyFor.id}
          token={token}
          patient={{ id: familyFor.patientId, name: patientLabel(familyFor) }}
          anchor={familyFor}
          onOpenChange={(open) => {
            if (!open) setFamilyFor(null);
          }}
          onCreated={() => {
            setFamilyFor(null);
            void refreshAppointmentsInPlace();
          }}
          onStale={() => void refreshAppointmentsInPlace()}
        />
      ) : null}

      {showContingency ? (
        <ContingencyAgendaDialog
          open
          onOpenChange={setShowContingency}
          token={token}
          defaultLocationId={activeLocationId}
        />
      ) : null}

      {flow.overbookDialog}
      <KeepOverbookedDialog prompt={keepOverbooked} onClose={() => setKeepOverbooked(null)} />

      {showWalkIn ? (
        <WalkInDialog
          open
          onOpenChange={setShowWalkIn}
          token={token}
          locationId={activeLocationId}
          defaultProviderId={providerId || null}
          onCreated={handleWalkInCreated}
        />
      ) : null}

      {showBlockDialog ? (
        <ScheduleBlockDialog
          open
          onOpenChange={setShowBlockDialog}
          token={token}
          staff={attendingStaff(staff)}
          locations={locations}
          clock={clock}
          activeLocationId={activeLocationId}
          defaultDate={selectedDate}
          defaultProviderId={providerId || columnIds[0]}
          ownProviderId={ownBlocksOnly ? userId : null}
          onCreated={handleBlockCreated}
        />
      ) : null}

      {editingBlock ? (
        <ScheduleBlockEditDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditingBlock(null);
          }}
          token={token}
          block={editingBlock}
          clock={clock}
          onSaved={() => {
            setEditingBlock(null);
            toast.success(copy.blockSaved);
            setBlocksReloadKey((k) => k + 1);
          }}
          onRemove={(applyTo, fromDate) => {
            setRemoveBlockError(null);
            setRemoveSeriesFrom(applyTo === 'series' ? fromDate : null);
            setRemovingBlock(editingBlock);
            setEditingBlock(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={removingBlock !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemovingBlock(null);
            setRemoveSeriesFrom(null);
          }
        }}
        title={removeSeriesFrom !== null ? copy.removeSeriesTitle : copy.removeBlockTitle}
        description={
          removingBlock
            ? removeSeriesFrom !== null
              ? copy.removeSeriesDescription(
                  blockLabel(removingBlock, removingBlock.providerId ? staffName(removingBlock.providerId) : undefined),
                  civilDateLabel(removeSeriesFrom, { weekday: 'long', day: 'numeric', month: 'long' }),
                )
              : copy.removeBlockDescription(
                  blockLabel(
                    removingBlock,
                    removingBlock.providerId ? staffName(removingBlock.providerId) : undefined,
                  ),
                )
            : undefined
        }
        confirmLabel={removeSeriesFrom !== null ? copy.removeSeriesConfirm : copy.removeBlockConfirm}
        onConfirm={() => void confirmRemoveBlock()}
        confirming={removingBlockPending}
        error={removeBlockError}
      />
    </div>
    </AppointmentTaskFlagsProvider>
  );
}
