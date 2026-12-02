'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { announceAppointmentWarnings } from '@/components/appointments/appointment-warnings';
import { apiErrorMessage } from '@/lib/api/error-message';
import { ApiError } from '@/lib/api/client';
import {
  findOpenings,
  scheduleFromWaitlist,
  type AppointmentWrite,
  type Opening,
  type WaitlistEntry,
} from '@/lib/appointments/waitlist-api';
import { groupOpeningsByDay } from '@/lib/appointments/waitlist-display';
import type { StaffMember } from '@/lib/appointments/staff-api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { NativeSelect } from '@/components/ui/native-select';
import { isCivilDay } from '@/lib/time/civil-day';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/components/shared/form-field';
import { EmptyState } from '@/components/shared/empty-state';
import { defaultHoursNote } from '@/lib/locations/default-business-hours';
import { SectionError } from '@/components/errors/section-error';
import { InlineError } from '@/components/errors/inline-error';
import { civilDateLabel } from '@/lib/format/date';
import { sedeTime, sedeTimeRange, type SedeClock } from '@/lib/locations/sede-clock';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import { addCivilDays, wallDay } from '@/lib/time/wall-clock';
import { endSentence } from '@/lib/format/text';
import { listChairs, type Chair } from '@/lib/chairs/chairs-api';
import { openingsHolidaysNote, type OpeningsHoliday } from '@/lib/appointments/openings-holidays';
import { getTokenRole } from '@/lib/auth/token-role';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';

// Copy as constants (i18n-ready, es-first).
const copy = {
  title: (name: string) => `Buscar hueco para ${name}`,
  description: (minutes: number) =>
    `Huecos de ${minutes} min dentro del horario de la sede y del profesional en ella, sin chocar con otras citas y fuera de cualquier bloqueo (también los que dejan agendar, como el almuerzo).`,
  provider: 'Profesional',
  // DX-492: filtra los huecos por sillón y agenda en el libre.
  chair: 'Sillón',
  chairNone: 'Sin sillón',
  chairAny: 'Cualquier sillón libre',
  from: 'Desde',
  to: 'Hasta',
  search: 'Buscar',
  results: 'Huecos libres',
  loading: 'Buscando huecos…',
  empty: 'No hay huecos libres en estas fechas',
  emptyHint: 'Prueba con otro profesional o amplía las fechas.',
  loadError: 'No pudimos buscar huecos.',
  retry: 'Reintentar',
  truncated: 'Hay más huecos: acota las fechas para verlos todos.',
  bookHere: 'Agendar aquí',
  bookHereAt: (when: string) => `Agendar aquí el ${when}`,
  scheduled: (name: string, when: string) => endSentence(`Cita agendada: ${name}, ${when}`),
  scheduleError: 'No pudimos agendar la cita. Intenta de nuevo.',
  entryGone: (name: string) =>
    `${name} ya no está en pendientes: alguien lo agendó o lo descartó.`,
  pickProvider: 'Elige un profesional.',
  // DX-471: huecos reservados (DX-446) y «Agendar igualmente» con motivo.
  reservedBadge: 'Reservado',
  reservedHint:
    'Los huecos «Reservado» están guardados para otros tipos de cita: agendar en ellos pide un motivo y queda registrado.',
  overrideTitle: (when: string) => `Agendar igualmente en el hueco reservado · ${when}`,
  overrideReason: 'Motivo (obligatorio)',
  overrideReasonHint: 'Entre 5 y 300 caracteres. Queda registrado con tu nombre.',
  overrideReasonLength: 'Escribe un motivo de entre 5 y 300 caracteres.',
  overrideConfirm: 'Agendar igualmente',
  overrideCancel: 'Volver a los huecos',
};

/** DX-471: quien puede saltarse un hueco reservado (como la API). */
function canOverrideReserved(token: string): boolean {
  const role = getTokenRole(token);
  return role === 'ADMIN' || role === 'DENTIST';
}

const ANY_CHAIR = 'any';
/** Sillones que acepta «Buscar hueco» de una vez. */
const MAX_OPENING_CHAIRS = 12;

/** Días que se buscan por defecto: dos semanas. */
const DEFAULT_SPAN_DAYS = 13;

function dayLabel(day: string): string {
  return civilDateLabel(day, { weekday: 'long', day: 'numeric', month: 'long' });
}

export function waitlistPatientName(entry: WaitlistEntry): string {
  return `${entry.patientFirstName} ${entry.patientLastName}`.trim();
}

interface OpeningsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  entry: WaitlistEntry;
  /** DX-378: reloj de la sede de la entrada: sus días y sus horas. */
  clock: SedeClock;
  /** Profesionales que se pueden elegir (odontólogos y ADMIN primero). */
  providers: StaffMember[];
  onScheduled: (appointment: AppointmentWrite) => void;
  /** La entrada ya no está abierta (otra persona la agendó o descartó). */
  onEntryGone: () => void;
  /** Ver `FormModal.onCloseAutoFocus`. */
  onCloseAutoFocus?: (event: Event) => void;
}

/** 409 de «Agendar aquí» porque la entrada ya no está OPEN (no por el hueco). */
function isEntryGone(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 409 &&
    apiErrorMessage(err).includes('ya no está en pendientes')
  );
}

/**
 * «Buscar hueco» y «Agendar aquí» (DX-122): huecos del profesional en la sede
 * de la entrada; un clic crea la cita (con todas las reglas de la API) y saca
 * al paciente de la lista. Estados de carga, vacío y error con Reintentar.
 */
export function OpeningsDialog({
  open,
  onOpenChange,
  token,
  entry,
  clock,
  providers,
  onScheduled,
  onEntryGone,
  onCloseAutoFocus,
}: OpeningsDialogProps) {
  const [today] = useState(() => sedeToday(clock.timeZone));
  const [providerId, setProviderId] = useState(entry.providerId ?? providers[0]?.userId ?? '');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => addCivilDays(today, DEFAULT_SPAN_DAYS));
  // Lo que se busca: cambia al pulsar «Buscar» (no en cada tecla).
  const [query, setQuery] = useState<{ providerId: string; from: string; to: string; chairIds?: string[] }>({
    providerId,
    from,
    to,
  });
  // Opcional: sin sillones (o sin poder leerlos) se busca como siempre.
  const [chairs, setChairs] = useState<Chair[]>([]);
  const [chairChoice, setChairChoice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [truncated, setTruncated] = useState(false);
  // DX-533: la sede no tiene horario y se buscó en el de alta.
  const [defaultHours, setDefaultHours] = useState(false);
  // DX-263-bis: festivos de la sede en el rango (esos días no dan huecos).
  const [holidays, setHolidays] = useState<OpeningsHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bookingStart, setBookingStart] = useState<string | null>(null);
  const [bookError, setBookError] = useState<string | null>(null);
  // DX-471: hueco reservado al que se va a agendar igualmente, y su motivo.
  const [overrideFor, setOverrideFor] = useState<Opening | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const canOverride = canOverrideReserved(token);
  const name = waitlistPatientName(entry);
  const holidaysNote = openingsHolidaysNote(holidays);

  useEffect(() => {
    let cancelled = false;
    listChairs(token, entry.locationId).then(
      (data) => {
        if (!cancelled) setChairs(data);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [token, entry.locationId]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!query.providerId) {
        setLoading(false);
        setLoadError(copy.pickProvider);
        return;
      }
      setLoading(true);
      try {
        const result = await findOpenings(token, {
          providerId: query.providerId,
          locationId: entry.locationId,
          from: query.from,
          to: query.to,
          durationMinutes: entry.durationMinutes,
          patientId: entry.patientId,
          chairIds: query.chairIds,
          // DX-471: el reservado para el tipo de la entrada (p. ej. urgencias) sale libre.
          appointmentTypeId: entry.appointmentTypeId,
          includeReserved: canOverride,
        });
        if (cancelled) return;
        setOpenings(result.openings);
        setTruncated(result.truncated);
        setDefaultHours(result.defaultHours);
        setHolidays(result.holidays ?? []);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) setLoadError(apiErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, entry, query, reloadKey, canOverride]);

  function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBookError(null);
    // Una fecha escrita a medias no se busca: se queda la búsqueda anterior.
    if (!isCivilDay(from) || !isCivilDay(to)) return;
    const chairIds =
      chairChoice === ANY_CHAIR
        ? chairs.slice(0, MAX_OPENING_CHAIRS).map((c) => c.id)
        : chairChoice
          ? [chairChoice]
          : undefined;
    setQuery({ providerId, from, to, chairIds });
  }

  async function book(opening: Opening, reason?: string) {
    // DX-471: un hueco reservado pide antes el motivo.
    if (opening.reserved && reason === undefined) {
      setBookError(null);
      setOverrideError(null);
      setOverrideReason('');
      setOverrideFor(opening);
      return;
    }
    setBookError(null);
    setBookingStart(opening.start);
    try {
      const created = await scheduleFromWaitlist(token, entry.id, {
        providerId: query.providerId,
        start: opening.start,
        ...(opening.chair ? { chairId: opening.chair.id } : {}),
        ...(reason !== undefined ? { overrideReason: reason } : {}),
      });
      setOverrideFor(null);
      const when = `${civilDateLabel(wallDay(created.start, clock.timeZone), { weekday: 'short', day: 'numeric', month: 'short' })} ${sedeTimeRange(created.start, created.end, clock)}`;
      toast.success(copy.scheduled(name, when));
      announceAppointmentWarnings(created);
      onScheduled(created);
    } catch (err) {
      if (isEntryGone(err)) {
        toast.info(copy.entryGone(name));
        onEntryGone();
        return;
      }
      // DX-471: el hueco resultó reservado y quien agenda puede saltárselo.
      if (err instanceof ApiError && err.code === 'RESERVED_SLOT' && err.canOverride === true && reason === undefined) {
        setOverrideReason('');
        setOverrideError(null);
        setOverrideFor(opening);
        setBookError(apiErrorMessage(err, copy.scheduleError));
        return;
      }
      if (reason !== undefined) {
        setOverrideError(apiErrorMessage(err, copy.scheduleError));
        return;
      }
      setBookError(apiErrorMessage(err, copy.scheduleError));
      // El hueco se ocupó o se bloqueó entretanto: se vuelve a buscar.
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
        setReloadKey((k) => k + 1);
      }
    } finally {
      setBookingStart(null);
    }
  }

  const groups = groupOpeningsByDay(openings, clock.timeZone);
  const hasReserved = openings.some((o) => o.reserved);

  function confirmOverride() {
    if (!overrideFor) return;
    const reasonText = overrideReason.trim();
    if (reasonText.length < 5 || reasonText.length > 300) {
      setOverrideError(copy.overrideReasonLength);
      return;
    }
    void book(overrideFor, reasonText);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{copy.title(name)}</DialogTitle>
          <DialogDescription>{copy.description(entry.durationMinutes)}</DialogDescription>
        </DialogHeader>

        <form onSubmit={search} noValidate className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          {chairs.length > 0 ? (
            <FormField htmlFor="openings-chair" label={copy.chair} className="sm:col-span-full">
              <NativeSelect id="openings-chair" value={chairChoice} onChange={(e) => setChairChoice(e.target.value)}>
                <option value="">{copy.chairNone}</option>
                <option value={ANY_CHAIR}>{copy.chairAny}</option>
                {chairs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : null}
          <FormField htmlFor="openings-provider" label={copy.provider}>
            <NativeSelect
              id="openings-provider"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
            >
              {providers.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.fullName}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField htmlFor="openings-from" label={copy.from}>
            <DatePicker
              id="openings-from"
              min={today}
              value={from || null}
              onChange={(next) => {
                setFrom(next ?? '');
                if (next && isCivilDay(next) && next > to) setTo(next);
              }}
            />
          </FormField>
          <FormField htmlFor="openings-to" label={copy.to}>
            <DatePicker
              id="openings-to"
              min={isCivilDay(from) ? from : undefined}
              value={to || null}
              onChange={(next) => setTo(next ?? '')}
            />
          </FormField>
          <Button type="submit" variant="secondary">
            {copy.search}
          </Button>
        </form>

        {bookError ? <InlineError variant="summary">{bookError}</InlineError> : null}

        {overrideFor ? (
          <section
            aria-labelledby="openings-override-title"
            data-testid="openings-override"
            className="flex flex-col gap-3 rounded-lg border border-border bg-surface-sunken p-3"
          >
            <h3 id="openings-override-title" className="text-sm font-medium text-ink">
              {copy.overrideTitle(
                `${dayLabel(wallDay(overrideFor.start, clock.timeZone))} ${sedeTime(overrideFor.start, clock)}`,
              )}
            </h3>
            <FormField htmlFor="openings-override-reason" label={copy.overrideReason}>
              <Input
                id="openings-override-reason"
                value={overrideReason}
                maxLength={300}
                autoFocus
                aria-invalid={overrideError ? true : undefined}
                aria-describedby="openings-override-hint"
                onChange={(e) => {
                  setOverrideReason(e.target.value);
                  setOverrideError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmOverride();
                  }
                }}
              />
              <p id="openings-override-hint" className="mt-1 text-xs text-muted">
                {copy.overrideReasonHint}
              </p>
              {overrideError ? <InlineError>{overrideError}</InlineError> : null}
            </FormField>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => setOverrideFor(null)}>
                {copy.overrideCancel}
              </Button>
              <Button type="button" loading={bookingStart !== null} onClick={confirmOverride}>
                {copy.overrideConfirm}
              </Button>
            </div>
          </section>
        ) : null}

        <section aria-label={copy.results} className="flex max-h-[50dvh] flex-col gap-3 overflow-y-auto">
          {loading ? (
            <div role="status" aria-live="polite" className="flex flex-col gap-2">
              <span className="sr-only">{copy.loading}</span>
              <Skeleton className="h-5 w-40" aria-hidden />
              <Skeleton className="h-11 w-full" aria-hidden />
              <Skeleton className="h-11 w-full" aria-hidden />
            </div>
          ) : loadError ? (
            <SectionError
              description={loadError}
              onRetry={() => setReloadKey((k) => k + 1)}
              retryLabel={copy.retry}
              className="py-10"
            />
          ) : groups.length === 0 ? (
            <EmptyState
              role="status"
              title={copy.empty}
              description={[copy.emptyHint, holidaysNote, defaultHours ? defaultHoursNote(clock.fmt) : null]
                .filter(Boolean)
                .join(' ')}
            />
          ) : (
            <>
              {groups.map((group) => (
                <div key={group.day} className="flex flex-col gap-1.5">
                  <h3 className="t-caption text-muted first-letter:uppercase">{dayLabel(group.day)}</h3>
                  <ul className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border bg-surface">
                    {group.openings.map((opening) => (
                      <li
                        key={`${opening.start}-${opening.chair?.id ?? ''}-${opening.reserved ? 'r' : ''}`}
                        data-testid="opening"
                        className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5"
                      >
                        <span className="flex min-w-0 flex-col text-sm font-medium tabular-nums text-ink sm:flex-row sm:items-baseline sm:gap-2">
                          {sedeTimeRange(opening.start, opening.end, clock)}
                          {opening.chair ? (
                            <span data-testid="opening-chair" className="truncate text-xs font-normal text-muted">
                              {opening.chair.name}
                            </span>
                          ) : null}
                          {opening.reserved ? (
                            <Badge variant="neutral" data-testid="opening-reserved" className="self-start">
                              {copy.reservedBadge}
                            </Badge>
                          ) : null}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          loading={bookingStart === opening.start}
                          disabled={bookingStart !== null}
                          aria-label={copy.bookHereAt(
                            `${dayLabel(group.day)} a las ${sedeTime(opening.start, clock)}${opening.reserved ? ' (hueco reservado)' : ''}`,
                          )}
                          onClick={() => void book(opening)}
                        >
                          {copy.bookHere}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {truncated ? <p className="text-xs text-muted">{copy.truncated}</p> : null}
              {hasReserved ? <p className="text-xs text-muted">{copy.reservedHint}</p> : null}
              {holidaysNote ? (
                <p data-testid="openings-holidays" className="text-xs text-muted">
                  {holidaysNote}
                </p>
              ) : null}
              {defaultHours ? (
                <p data-testid="openings-default-hours" className="text-xs text-muted">
                  {defaultHoursNote(clock.fmt)}
                </p>
              ) : null}
            </>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
