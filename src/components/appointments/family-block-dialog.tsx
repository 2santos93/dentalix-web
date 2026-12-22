'use client';
import * as React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { announceAppointmentWarnings } from '@/components/appointments/appointment-warnings';
import { InlineError } from '@/components/errors/inline-error';
import { SectionError } from '@/components/errors/section-error';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { apiErrorMessage } from '@/lib/api/error-message';
import { listAppointmentTypes, type AppointmentType } from '@/lib/appointments/appointment-types-api';
import {
  FAMILY_BLOCK_MAX,
  FAMILY_BLOCK_MAX_PROVIDERS,
  FAMILY_BLOCK_MIN,
  confirmFamilyBlock,
  familyBlockConflictsOf,
  isFamilyBlockStale,
  listFamilyMembers,
  searchFamilyBlock,
  type CreatedFamilyBlock,
  type FamilyBlockConflictItem,
  type FamilyBlockOpenings,
  type FamilyBlockOption,
  type FamilyMember,
  type SearchFamilyBlockInput,
} from '@/lib/appointments/family-block-api';
import { openingsHolidaysNote } from '@/lib/appointments/openings-holidays';
import { listStaff, type StaffMember } from '@/lib/appointments/staff-api';
import { groupOpeningsByDay } from '@/lib/appointments/waitlist-display';
import { ApiError } from '@/lib/api/client';
import { listChairs, type Chair } from '@/lib/chairs/chairs-api';
import { civilDateLabel } from '@/lib/format/date';
import { defaultHoursNote } from '@/lib/locations/default-business-hours';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { screenLocation, sedeTimeRange, useSedeClock, type AgendaClock } from '@/lib/locations/sede-clock';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import { isCivilDay } from '@/lib/time/civil-day';
import { addCivilDays, wallDay } from '@/lib/time/wall-clock';

// Copy as constants (i18n-ready, es-first).
export const familyBlockCopy = {
  titleFromAppointment: 'Agendar también a…',
  titleFromPatient: 'Agendar a la familia',
  descriptionAnchor: (name: string, when: string) =>
    `Citas para la familia de ${name} el mismo día que la suya: ${when}.`,
  descriptionPatient: (name: string) =>
    `Citas el mismo día para ${name} y su familia, seguidas con un profesional o a la vez con varios.`,
  loading: 'Cargando la familia',
  loadError: 'No pudimos cargar la familia del paciente.',
  retry: 'Reintentar',
  emptyTitle: 'Sin familia registrada',
  emptyHint: 'Añade un responsable o un paciente a cargo en la ficha, en «Responsable y familia».',
  noTypes: 'La clínica no tiene tipos de cita activos: se crean en Ajustes › Tipos de cita.',
  noProviders: 'Ningún profesional atiende en esta sede.',
  members: 'Pacientes',
  next: (when: string) => `Próxima cita: ${when}`,
  overdueRecall: (type: string, day: string) => `Control vencido: ${type}, desde el ${day}`,
  noNext: 'Sin próxima cita',
  type: (name: string) => `Tipo de cita de ${name}`,
  pickType: 'Elige un tipo',
  minutes: (n: number) => `${n} min`,
  typeRequired: 'Elige el tipo de cita.',
  minMembers: (n: number) => (n === 1 ? 'Elige al menos un paciente.' : `Elige al menos ${n} pacientes.`),
  maxMembers: `Como mucho ${FAMILY_BLOCK_MAX} pacientes a la vez.`,
  providers: 'Profesionales',
  providersHint: (n: number) =>
    n === 1
      ? 'Para citas a la vez hace falta un profesional más.'
      : `Para citas a la vez hacen falta ${n} profesionales.`,
  providersHintAnchor: (n: number) =>
    n === 1
      ? 'Para citas a la vez hace falta otro profesional, además del que ya atiende la cita.'
      : `Para citas a la vez hacen falta otros ${n} profesionales, además del que ya atiende la cita.`,
  minProviders: 'Elige al menos un profesional.',
  location: 'Sede',
  chair: 'Sillón',
  chairNone: 'Sin sillón',
  chairAny: 'Cualquier sillón libre',
  from: 'Desde',
  to: 'Hasta',
  datesRequired: 'Elige las dos fechas.',
  search: 'Buscar huecos',
  searching: 'Buscando huecos…',
  searchError: 'No pudimos buscar huecos.',
  results: (n: number) => (n === 1 ? '1 hueco para todos' : `${n} huecos para todos`),
  noResults: 'No hay huecos para todos',
  consecutive: 'Seguidas',
  consecutiveHint: 'Una cita detrás de otra con el mismo profesional.',
  consecutiveHintAnchor: 'Ese mismo día, con un solo profesional: primero las más cercanas a la cita.',
  consecutiveEmpty: 'No hay huecos seguidos. Prueba con otro profesional u otras fechas.',
  consecutiveEmptyAnchor: 'No hay huecos seguidos ese día. Prueba con otro profesional.',
  parallel: 'A la vez',
  parallelHint: 'Cada paciente con un profesional distinto.',
  parallelEmpty: 'No hay huecos a la vez con estos profesionales.',
  adjacent: 'Junto a la cita',
  more: (n: number) => `Ver ${n} más`,
  book: 'Agendar',
  bookAt: (mode: string, when: string, providers: string) => `Agendar ${mode} el ${when} con ${providers}`,
  modeConsecutive: 'seguidas',
  modeParallel: 'a la vez',
  truncated: 'Hay más huecos: acota las fechas para verlos todos.',
  unknownProvider: 'Profesional',
  created: (n: number, day: string) => (n === 1 ? `1 cita agendada el ${day}.` : `${n} citas agendadas el ${day}.`),
  confirmError: 'No pudimos agendar las citas. Intenta de nuevo.',
  conflict: 'No se agendó ninguna cita: alguna ya no cabe.',
};
const copy = familyBlockCopy;

const ANY_CHAIR = 'any';
/** Sillones que acepta la búsqueda de una vez. */
const MAX_CHAIRS = 12;
/** Días que se buscan por defecto: dos semanas. */
const DEFAULT_SPAN_DAYS = 13;
/** Opciones de cada modo que se ven sin pedir más. */
const PAGE = 6;

const dayLabel = (day: string) => civilDateLabel(day, { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = (day: string) => civilDateLabel(day, { weekday: 'short', day: 'numeric', month: 'short' });
const memberName = (m: Pick<FamilyMember, 'firstName' | 'lastName'>) => `${m.firstName} ${m.lastName}`.trim();

/** La cita desde la que se abre: fija la sede y el día. */
export interface FamilyBlockAnchor {
  id: string;
  start: string;
  end: string;
  providerId: string;
  locationId: string;
}

export interface FamilyBlockDialogProps {
  token: string;
  patient: { id: string; name: string };
  anchor?: FamilyBlockAnchor;
  onOpenChange: (open: boolean) => void;
  onCreated: (created: CreatedFamilyBlock) => void;
  /** La cita de partida cambió a la vez: la agenda se relee. */
  onStale?: () => void;
  /** Ver `FormModal.onCloseAutoFocus`. */
  onCloseAutoFocus?: (event: Event) => void;
}

interface Loaded {
  members: FamilyMember[];
  types: AppointmentType[];
  staff: StaffMember[];
}

/**
 * DX-563: citas de varios miembros de una familia en un paso. Se eligen los
 * pacientes con su tipo de cita y los profesionales; la API devuelve huecos
 * seguidos o a la vez y un clic crea todas las citas o ninguna. Se monta solo
 * abierto. Desde una cita (`anchor`), la sede y el día son los suyos.
 */
export function FamilyBlockDialog({
  token,
  patient,
  anchor,
  onOpenChange,
  onCreated,
  onStale,
  onCloseAutoFocus,
}: FamilyBlockDialogProps) {
  const [chosenLocation, setChosenLocation] = useState<string | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const locationsState = useLocationsState(token);
  const locations = locationsState.status === 'ready' ? locationsState.locations : [];
  const activeId = locationsState.status === 'ready' ? locationsState.activeLocationId : null;
  const locationId = anchor?.locationId ?? chosenLocation ?? screenLocation(locations, activeId)?.id ?? null;
  const clockState = useSedeClock(token, locationId);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listFamilyMembers(token, patient.id), listAppointmentTypes(token), listStaff(token)]).then(
      ([members, types, staff]) => {
        if (cancelled) return;
        setData({ members, types, staff });
        setLoadError(null);
      },
      (err: unknown) => {
        if (!cancelled) setLoadError(apiErrorMessage(err, copy.loadError));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, patient.id, reloadKey]);

  function content() {
    if (loadError) {
      return (
        <SectionError
          description={loadError}
          retryLabel={copy.retry}
          onRetry={() => {
            setLoadError(null);
            setData(null);
            setReloadKey((k) => k + 1);
          }}
          className="py-10"
        />
      );
    }
    if (clockState.status === 'error') {
      return (
        <SedeConfigError
          kind={clockState.kind}
          description={clockState.message}
          locationId={clockState.locationId}
          onRetry={clockState.retry}
        />
      );
    }
    if (!data || clockState.status === 'loading' || !locationId) {
      return (
        <div role="status" aria-label={copy.loading} className="flex flex-col gap-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-11 w-40" />
        </div>
      );
    }
    if (data.members.length === 0) {
      return <EmptyState role="status" size="inline" title={copy.emptyTitle} description={copy.emptyHint} />;
    }
    if (data.types.length === 0) {
      return <p className="text-sm text-muted">{copy.noTypes}</p>;
    }
    return (
      <FamilyBlockForm
        token={token}
        patient={patient}
        anchor={anchor}
        data={data}
        clock={clockState.clock}
        locationId={locationId}
        locations={locations.filter((l) => l.isActive)}
        onLocationChange={setChosenLocation}
        onCreated={onCreated}
        onStale={onStale}
      />
    );
  }

  const anchorClock = anchor && clockState.status === 'ready' ? clockState.clock : null;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        // `anywhere` y no `break-words`: un nombre largo sin espacios desbordaba a 320 px.
        className="max-w-2xl [overflow-wrap:anywhere]"
        fullScreenOnMobile
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{anchor ? copy.titleFromAppointment : copy.titleFromPatient}</DialogTitle>
          <DialogDescription>
            {anchor
              ? copy.descriptionAnchor(
                  patient.name,
                  anchorClock
                    ? `${dayLabel(wallDay(anchor.start, anchorClock.timeZone))}, ${sedeTimeRange(anchor.start, anchor.end, anchorClock)}`
                    : '…',
                )
              : copy.descriptionPatient(patient.name)}
          </DialogDescription>
        </DialogHeader>
        {content()}
      </DialogContent>
    </Dialog>
  );
}

interface Candidate {
  id: string;
  name: string;
  detail: string | null;
  defaultTypeId: string;
}

/** Los pacientes que se pueden marcar, con su próxima cita o su control vencido. */
function candidatesOf(
  { members, types }: Loaded,
  patient: { id: string; name: string },
  withPatient: boolean,
  clock: AgendaClock,
  locationId: string,
): Candidate[] {
  const only = types.length === 1 ? types[0].id : '';
  const family = members.map((m): Candidate => {
    const { nextAppointment: next, overdueRecall: recall } = m;
    let detail = copy.noNext;
    if (next) {
      const when = `${shortDay(wallDay(next.start, next.timeZone))}, ${(clock.of(next.locationId) ?? clock).fmt.time(new Date(next.start), next.timeZone)}`;
      detail = copy.next(next.locationId === locationId ? when : `${when} (${next.locationName})`);
    } else if (recall) {
      detail = copy.overdueRecall(
        recall.recallTypeName,
        civilDateLabel(recall.dueAt, { day: 'numeric', month: 'short', year: 'numeric' }),
      );
    }
    const recallType = types.find((t) => t.id === recall?.appointmentTypeId)?.id;
    return { id: m.patientId, name: memberName(m), detail, defaultTypeId: recallType ?? only };
  });
  return withPatient ? [{ id: patient.id, name: patient.name, detail: null, defaultTypeId: only }, ...family] : family;
}

type Mode = 'consecutive' | 'parallel';

function FamilyBlockForm({
  token,
  patient,
  anchor,
  data,
  clock,
  locationId,
  locations,
  onLocationChange,
  onCreated,
  onStale,
}: {
  token: string;
  patient: { id: string; name: string };
  anchor?: FamilyBlockAnchor;
  data: Loaded;
  clock: AgendaClock;
  locationId: string;
  locations: ClinicLocation[];
  onLocationChange: (id: string) => void;
  onCreated: (created: CreatedFamilyBlock) => void;
  onStale?: () => void;
}) {
  const ids = useId();
  const candidates = candidatesOf(data, patient, !anchor, clock, locationId);
  const nameOf = (id: string) => candidates.find((c) => c.id === id)?.name ?? '';
  const providers = data.staff.filter(
    (s) =>
      (s.role === 'DENTIST' || s.role === 'ADMIN') && (s.locationIds === null || s.locationIds.includes(locationId)),
  );
  const providerName = (id: string) => data.staff.find((s) => s.userId === id)?.fullName ?? copy.unknownProvider;

  // Desde la ficha, el propio paciente viene marcado (se puede quitar: dos
  // hermanos se agendan desde la ficha de la madre sin ella).
  const [checked, setChecked] = useState<string[]>(anchor ? [] : [patient.id]);
  const [typeOf, setTypeOf] = useState<Record<string, string>>({});
  // Sin tocar, el de la cita de partida (o el primero); al cambiar de sede se
  // descartan los que no atienden en la nueva.
  const [chosenProviders, setChosenProviders] = useState<string[] | null>(null);
  const defaultProvider = providers.find((p) => p.userId === anchor?.providerId) ?? providers[0];
  const providerIds = chosenProviders
    ? chosenProviders.filter((id) => providers.some((p) => p.userId === id))
    : defaultProvider
      ? [defaultProvider.userId]
      : [];

  const [today] = useState(() => sedeToday(clock.timeZone));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => addCivilDays(today, DEFAULT_SPAN_DAYS));

  const [chairsFor, setChairsFor] = useState<{ locationId: string; chairs: Chair[] } | null>(null);
  const [chairChoice, setChairChoice] = useState('');
  const chairs = chairsFor?.locationId === locationId ? chairsFor.chairs : [];
  useEffect(() => {
    let cancelled = false;
    // Opcional: sin sillones (o sin poder leerlos) se busca sin ellos.
    listChairs(token, locationId).then(
      (list) => {
        if (!cancelled) setChairsFor({ locationId, chairs: list });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [token, locationId]);

  const [submitted, setSubmitted] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Los huecos y la búsqueda que los dio: se agenda lo que se buscó.
  const [found, setFound] = useState<{ input: SearchFamilyBlockInput; result: FamilyBlockOpenings } | null>(null);
  const [booking, setBooking] = useState<string | null>(null);
  const [bookError, setBookError] = useState<{ message: string; conflicts: readonly FamilyBlockConflictItem[] } | null>(
    null,
  );
  const requestRef = useRef(0);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const focusResultsRef = useRef(false);
  useEffect(() => {
    if (!found || !focusResultsRef.current) return;
    focusResultsRef.current = false;
    resultsRef.current?.focus({ preventScroll: true });
    // En el teléfono los huecos quedan bajo el formulario (jsdom no tiene `scrollIntoView`).
    resultsRef.current?.scrollIntoView?.({ block: 'start' });
  }, [found]);

  const min = anchor ? FAMILY_BLOCK_MIN - 1 : FAMILY_BLOCK_MIN;
  const max = anchor ? FAMILY_BLOCK_MAX - 1 : FAMILY_BLOCK_MAX;
  const chosen = candidates.filter((c) => checked.includes(c.id));
  const typeIdOf = (c: Candidate) => typeOf[c.id] ?? c.defaultTypeId;
  const membersError = submitted && chosen.length < min ? copy.minMembers(min) : null;
  const providersError = submitted && providerIds.length === 0 ? copy.minProviders : null;
  const datesError = submitted && !anchor && (!isCivilDay(from) || !isCivilDay(to)) ? copy.datesRequired : null;

  /** Cambiar cualquier dato descarta los huecos: eran de otra búsqueda. */
  function edited() {
    requestRef.current += 1;
    setSearching(false);
    setFound(null);
    setSearchError(null);
    setBookError(null);
  }

  async function runSearch(input: SearchFamilyBlockInput) {
    const request = (requestRef.current += 1);
    setSearching(true);
    setSearchError(null);
    try {
      const result = await searchFamilyBlock(token, input, locationId);
      if (request !== requestRef.current) return;
      setFound({ input, result });
    } catch (err) {
      if (request !== requestRef.current) return;
      setFound(null);
      setSearchError(apiErrorMessage(err, copy.searchError));
    } finally {
      if (request === requestRef.current) setSearching(false);
    }
  }

  function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    setBookError(null);
    if (chosen.length < min || chosen.some((c) => !typeIdOf(c)) || providerIds.length === 0) return;
    if (!anchor && (!isCivilDay(from) || !isCivilDay(to))) return;
    const anchorDay = anchor ? wallDay(anchor.start, clock.timeZone) : null;
    const chairIds =
      chairChoice === ANY_CHAIR ? chairs.slice(0, MAX_CHAIRS).map((c) => c.id) : chairChoice ? [chairChoice] : null;
    focusResultsRef.current = true;
    void runSearch({
      ...(anchor ? { anchorAppointmentId: anchor.id } : {}),
      members: chosen.map((c) => ({ patientId: c.id, appointmentTypeId: typeIdOf(c) })),
      providerIds,
      ...(chairIds?.length ? { chairIds } : {}),
      from: anchorDay ?? from,
      to: anchorDay ?? to,
    });
  }

  async function book(option: FamilyBlockOption, key: string) {
    if (!found || booking) return;
    const { input } = found;
    setBookError(null);
    setBooking(key);
    try {
      const created = await confirmFamilyBlock(
        token,
        {
          ...(input.anchorAppointmentId ? { anchorAppointmentId: input.anchorAppointmentId } : {}),
          members: option.slots.map((slot) => ({
            patientId: slot.patientId,
            appointmentTypeId: input.members.find((m) => m.patientId === slot.patientId)?.appointmentTypeId ?? '',
            providerId: slot.providerId,
            ...(slot.chair ? { chairId: slot.chair.id } : {}),
            start: slot.start,
          })),
        },
        locationId,
      );
      toast.success(copy.created(created.appointments.length, dayLabel(wallDay(option.start, clock.timeZone))));
      created.appointments.forEach((a) => announceAppointmentWarnings(a));
      onCreated(created);
    } catch (err) {
      const conflicts = familyBlockConflictsOf(err) ?? [];
      setBookError({
        message: conflicts.length > 0 ? copy.conflict : apiErrorMessage(err, copy.confirmError),
        conflicts,
      });
      if (isFamilyBlockStale(err)) onStale?.();
      // Algo se ocupó entretanto: se vuelve a buscar con los mismos datos.
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) void runSearch(input);
    } finally {
      setBooking(null);
    }
  }

  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  const needed = Math.max(chosen.length, min);
  const total = found ? found.result.consecutive.length + found.result.parallel.length : 0;
  const holidaysNote = found ? openingsHolidaysNote(found.result.holidays) : null;
  const busy = booking !== null;

  const section = (mode: Mode, result: FamilyBlockOpenings) => (
    <OptionSection
      mode={mode}
      options={result[mode]}
      hint={mode === 'parallel' ? copy.parallelHint : anchor ? copy.consecutiveHintAnchor : copy.consecutiveHint}
      empty={
        mode === 'consecutive'
          ? anchor
            ? copy.consecutiveEmptyAnchor
            : copy.consecutiveEmpty
          : parallelPossible(found?.input, anchor)
            ? copy.parallelEmpty
            : anchor
              ? copy.providersHintAnchor(needed)
              : copy.providersHint(needed)
      }
      clock={clock}
      nameOf={nameOf}
      providerName={providerName}
      booking={booking}
      disabled={busy || searching}
      onBook={(option, key) => void book(option, key)}
    />
  );

  return (
    <>
      <form onSubmit={search} noValidate className="flex min-w-0 flex-col gap-5">
        <fieldset
          disabled={busy}
          className="flex min-w-0 flex-col gap-2"
          aria-describedby={membersError ? `${ids}-members-error` : undefined}
        >
          <legend className="mb-1 text-sm font-medium text-ink">{copy.members}</legend>
          <ul className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border">
            {candidates.map((c) => {
              const on = checked.includes(c.id);
              const fieldId = `${ids}-type-${c.id}`;
              return (
                <li key={c.id} data-testid="family-candidate" className="flex min-w-0 flex-col gap-2 px-3 py-2">
                  <Checkbox
                    label={<span className="[overflow-wrap:anywhere]">{c.name}</span>}
                    description={c.detail ?? undefined}
                    checked={on}
                    disabled={!on && chosen.length >= max}
                    onChange={(e) => {
                      setChecked(toggle(checked, c.id, e.target.checked));
                      edited();
                    }}
                  />
                  {on ? (
                    <FormField
                      htmlFor={fieldId}
                      label={copy.type(c.name)}
                      error={submitted && !typeIdOf(c) ? copy.typeRequired : null}
                      className="min-w-0 pl-6 pointer-coarse:pl-7"
                    >
                      <NativeSelect
                        id={fieldId}
                        value={typeIdOf(c)}
                        onChange={(e) => {
                          setTypeOf({ ...typeOf, [c.id]: e.target.value });
                          edited();
                        }}
                      >
                        <option value="">{copy.pickType}</option>
                        {data.types.map((t) => (
                          <option key={t.id} value={t.id}>
                            {`${t.name} · ${copy.minutes(t.durationMinutes)}`}
                          </option>
                        ))}
                      </NativeSelect>
                    </FormField>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {chosen.length >= max ? <p className="text-xs text-muted">{copy.maxMembers}</p> : null}
          {membersError ? <InlineError id={`${ids}-members-error`}>{membersError}</InlineError> : null}
        </fieldset>

        {!anchor && locations.length > 1 ? (
          <FormField htmlFor={`${ids}-location`} label={copy.location}>
            <NativeSelect
              id={`${ids}-location`}
              value={locationId}
              disabled={busy}
              onChange={(e) => {
                onLocationChange(e.target.value);
                setChairChoice('');
                edited();
              }}
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : null}

        <fieldset
          disabled={busy}
          className="flex min-w-0 flex-col gap-2"
          aria-describedby={`${ids}-providers-hint${providersError ? ` ${ids}-providers-error` : ''}`}
        >
          <legend className="mb-1 text-sm font-medium text-ink">{copy.providers}</legend>
          {providers.length === 0 ? <p className="text-sm text-muted">{copy.noProviders}</p> : null}
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {providers.map((p) => {
              const on = providerIds.includes(p.userId);
              return (
                <Checkbox
                  key={p.userId}
                  label={<span className="[overflow-wrap:anywhere]">{p.fullName}</span>}
                  checked={on}
                  disabled={!on && providerIds.length >= FAMILY_BLOCK_MAX_PROVIDERS}
                  onChange={(e) => {
                    setChosenProviders(toggle(providerIds, p.userId, e.target.checked));
                    edited();
                  }}
                />
              );
            })}
          </div>
          <p id={`${ids}-providers-hint`} className="text-xs text-muted">
            {anchor ? copy.providersHintAnchor(needed) : copy.providersHint(needed)}
          </p>
          {providersError ? <InlineError id={`${ids}-providers-error`}>{providersError}</InlineError> : null}
        </fieldset>

        {!anchor || chairs.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {anchor ? null : (
              <>
                <FormField htmlFor={`${ids}-from`} label={copy.from}>
                  <DatePicker
                    id={`${ids}-from`}
                    min={today}
                    value={from || null}
                    disabled={busy}
                    onChange={(next) => {
                      setFrom(next ?? '');
                      if (next && isCivilDay(next) && next > to) setTo(next);
                      edited();
                    }}
                  />
                </FormField>
                <FormField htmlFor={`${ids}-to`} label={copy.to}>
                  <DatePicker
                    id={`${ids}-to`}
                    min={isCivilDay(from) ? from : undefined}
                    value={to || null}
                    disabled={busy}
                    onChange={(next) => {
                      setTo(next ?? '');
                      edited();
                    }}
                  />
                </FormField>
              </>
            )}
            {chairs.length > 0 ? (
              <FormField htmlFor={`${ids}-chair`} label={copy.chair} className="sm:col-span-full">
                <NativeSelect
                  id={`${ids}-chair`}
                  value={chairChoice}
                  disabled={busy}
                  onChange={(e) => {
                    setChairChoice(e.target.value);
                    edited();
                  }}
                >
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
          </div>
        ) : null}
        {datesError ? <InlineError>{datesError}</InlineError> : null}

        <Button
          type="submit"
          variant="secondary"
          className="w-full sm:w-auto sm:self-start"
          loading={searching}
          disabled={busy}
        >
          {copy.search}
        </Button>
      </form>

      {bookError ? (
        <InlineError variant="summary">
          {bookError.message}
          {bookError.conflicts.map((c) => (
            <span key={`${c.patientId}-${c.start}`} className="mt-1 block font-normal">
              {`${nameOf(c.patientId)}, ${sedeTimeRange(c.start, c.end, clock)}: ${c.reasons.map((r) => r.message).join(' ')}`}
            </span>
          ))}
        </InlineError>
      ) : null}
      {searchError ? <InlineError variant="summary">{searchError}</InlineError> : null}
      <p role="status" className="sr-only">
        {searching ? copy.searching : ''}
      </p>

      {found ? (
        <section
          aria-labelledby={`${ids}-results`}
          className="flex min-w-0 flex-col gap-4 border-t border-border-subtle pt-4"
        >
          <h3
            id={`${ids}-results`}
            ref={resultsRef}
            tabIndex={-1}
            className="text-sm font-medium text-ink outline-none"
          >
            {total > 0 ? copy.results(total) : copy.noResults}
          </h3>
          {section('consecutive', found.result)}
          {section('parallel', found.result)}
          {found.result.truncated && !anchor ? <p className="text-xs text-muted">{copy.truncated}</p> : null}
          {holidaysNote ? <p className="text-xs text-muted">{holidaysNote}</p> : null}
          {found.result.defaultHours ? <p className="text-xs text-muted">{defaultHoursNote(clock.fmt)}</p> : null}
        </section>
      ) : null}
    </>
  );
}

/** Si con los profesionales buscados cabía «a la vez»: uno por paciente, sin contar el de la cita de partida. */
function parallelPossible(input: SearchFamilyBlockInput | undefined, anchor?: FamilyBlockAnchor): boolean {
  if (!input) return false;
  return input.providerIds.filter((id) => id !== anchor?.providerId).length >= input.members.length;
}

function OptionSection({
  mode,
  options,
  hint,
  empty,
  clock,
  nameOf,
  providerName,
  booking,
  disabled,
  onBook,
}: {
  mode: Mode;
  options: FamilyBlockOption[];
  hint: string;
  empty: string;
  clock: AgendaClock;
  nameOf: (patientId: string) => string;
  providerName: (userId: string) => string;
  booking: string | null;
  disabled: boolean;
  onBook: (option: FamilyBlockOption, key: string) => void;
}) {
  const headingId = useId();
  const [limit, setLimit] = useState(PAGE);
  const shown = options.slice(0, limit);
  return (
    <section aria-labelledby={headingId} data-testid={`family-${mode}`} className="flex min-w-0 flex-col gap-2">
      <div>
        <h4 id={headingId} className="text-sm font-medium text-ink">
          {copy[mode]}
        </h4>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {options.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
      {groupOpeningsByDay(shown, clock.timeZone).map((group) => (
        <div key={`${group.day}-${group.openings[0].start}`} className="flex flex-col gap-1.5">
          <h5 className="t-caption text-muted first-letter:uppercase">{dayLabel(group.day)}</h5>
          <ul className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border bg-surface">
            {group.openings.map((option) => {
              const key = `${mode}-${option.start}-${option.slots.map((s) => `${s.patientId}:${s.providerId}`).join()}`;
              const range = sedeTimeRange(option.start, option.end, clock);
              const who = [...new Set(option.slots.map((s) => providerName(s.providerId)))].join(', ');
              return (
                <li
                  key={key}
                  data-testid="family-option"
                  className="flex min-w-0 flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium tabular-nums text-ink">
                      {range}
                      {option.adjacent ? <Badge variant="neutral">{copy.adjacent}</Badge> : null}
                    </span>
                    <ul className="flex flex-col gap-0.5 text-xs text-muted">
                      {option.slots.map((slot) => (
                        <li key={slot.patientId} className="[overflow-wrap:anywhere] tabular-nums">
                          {[
                            nameOf(slot.patientId),
                            sedeTimeRange(slot.start, slot.end, clock),
                            providerName(slot.providerId),
                            slot.chair?.name,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="shrink-0"
                    loading={booking === key}
                    disabled={disabled}
                    aria-label={copy.bookAt(
                      mode === 'consecutive' ? copy.modeConsecutive : copy.modeParallel,
                      `${dayLabel(group.day)}, ${range}`,
                      who,
                    )}
                    onClick={() => onBook(option, key)}
                  >
                    {copy.book}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {options.length > limit ? (
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setLimit(options.length)}>
          {copy.more(options.length - limit)}
        </Button>
      ) : null}
    </section>
  );
}
