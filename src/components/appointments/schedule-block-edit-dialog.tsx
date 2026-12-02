'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { ApiError } from '@/lib/api/client';
import {
  getReservedSeries,
  updateReservedSeries,
  updateScheduleBlock,
  type ScheduleBlock,
} from '@/lib/appointments/schedule-blocks-api';
import { SCHEDULE_BLOCK_KIND_LABELS } from '@/lib/appointments/schedule-blocks';
import { listAppointmentTypes, type AppointmentType } from '@/lib/appointments/appointment-types-api';
import type { AgendaClock } from '@/lib/locations/sede-clock';
import { SEDE_TIME_ZONE_ERROR } from '@/lib/locations/use-sede-time-zone';
import { minutesToTime, timeToMinutes } from '@/lib/locations/schedule-api';
import { addCivilDays, wallDay, wallInstant, wallMinuteOfDay } from '@/lib/time/wall-clock';
import { isCivilDay } from '@/lib/time/civil-day';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { TimeField } from '@/components/ui/date-field';
import { DatePicker } from '@/components/ui/date-picker';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { Badge } from '@/components/ui/badge';
import { FieldError } from '@/components/errors/field-error';
import { WeekdayPicker } from '@/components/appointments/weekday-picker';

// Copy as constants (i18n-ready, es-first).
const copy = {
  title: (kind: string) => `Editar: ${kind}`,
  reservedTitle: 'Editar hueco reservado',
  description: 'Cambia las horas, la nota o, en un reservado, sus tipos y su liberación. Las citas no se tocan.',
  confirmTitle: 'Hay citas en ese horario',
  confirmSubmit: 'Guardar igualmente',
  submit: 'Guardar cambios',
  applyTo: 'Aplicar a',
  applyOne: 'Solo este día',
  applySeries: 'Este día y los siguientes de la serie',
  seriesLoading: 'Cargando la serie…',
  seriesError: 'No pudimos leer la serie. Edita solo este día o reintenta.',
  seriesRetry: 'Reintentar',
  date: 'Día',
  fromDate: 'Desde',
  toDate: 'Hasta (incluido)',
  wholeDays: 'Días completos',
  fromTime: 'Hora de inicio',
  toTime: 'Hora de fin',
  allowsBooking: 'Permitir agendar encima (con aviso)',
  note: 'Nota (opcional)',
  weekdays: 'Días de la semana',
  weekdaysHint: 'Desde este día, un hueco cada día marcado, a la misma hora de la sede.',
  until: 'Repetir hasta (incluido)',
  reservedTypes: 'Tipos de cita permitidos',
  reservedTypesHint: 'Solo estos tipos se pueden agendar en el hueco (marca al menos uno).',
  urgentBadge: 'Urgencia',
  typesLoading: 'Cargando tipos de cita…',
  typesError: 'Tipos no disponibles',
  releaseAt: 'Liberar a partir de (opcional)',
  releaseHint:
    'Desde esa hora de la sede, el día del hueco, se puede agendar cualquier tipo de cita. Vacío: no se libera.',
  remove: 'Quitar bloqueo',
  removeSeries: 'Quitar desde este día',
  missing: 'Completa las fechas y las horas.',
  backwards: 'El final tiene que ser posterior al inicio.',
  reservedNeedsType: 'Marca al menos un tipo de cita para el hueco reservado.',
  releaseBeforeStart: '«Liberar a partir de» tiene que ser antes de la hora de inicio.',
  needsDay: 'Marca al menos un día de la semana.',
  untilBefore: '«Repetir hasta» no puede ser anterior al día.',
  genericError: 'No pudimos guardar el bloqueo. Intenta de nuevo.',
};

type ApplyTo = 'one' | 'series';

interface ScheduleBlockEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  block: ScheduleBlock;
  /** El reloj de la sede del bloqueo (o el de la pantalla, si no tiene sede). */
  clock: AgendaClock;
  onSaved: () => void;
  /** «Quitar»: solo este día o, en una serie, desde este día (`fromDate`). */
  onRemove: (applyTo: ApplyTo, fromDate: string) => void;
}

const DAY_MINUTES = 24 * 60;

/**
 * DX-471: editar un bloqueo desde la agenda (al pulsar su etiqueta). Un
 * reservado edita sus horas, tipos, liberación y nota; si es de una serie
 * semanal, «Solo este día» o «Este día y los siguientes» (días de la semana y
 * hasta cuándo). Los días y horas son los del reloj de su sede. Como al
 * crearlo, nunca mueve citas: si el cambio deja alguna dentro, pide confirmar.
 */
export function ScheduleBlockEditDialog({
  open,
  onOpenChange,
  token,
  block,
  clock,
  onSaved,
  onRemove,
}: ScheduleBlockEditDialogProps) {
  const zoneClock = block.locationId ? clock.of(block.locationId) : clock;
  const timeZone = zoneClock?.timeZone ?? clock.timeZone;
  const reserved = block.kind === 'RESERVED';
  const inSeries = reserved && Boolean(block.seriesId);

  const startDay = wallDay(block.start, timeZone);
  const startMinute = wallMinuteOfDay(block.start, timeZone);
  const endMinute = wallMinuteOfDay(block.end, timeZone);
  const endsAtMidnight = endMinute === 0 && wallDay(block.end, timeZone) !== startDay;
  const initiallyWhole = !reserved && startMinute === 0 && endsAtMidnight;

  const [applyTo, setApplyTo] = useState<ApplyTo>('one');
  const [wholeDays, setWholeDays] = useState(initiallyWhole);
  const [fromDate, setFromDate] = useState(startDay);
  const [toDate, setToDate] = useState(() =>
    initiallyWhole ? addCivilDays(wallDay(block.end, timeZone), -1) : wallDay(block.end, timeZone),
  );
  const [fromTime, setFromTime] = useState(minutesToTime(startMinute));
  const [toTime, setToTime] = useState(endsAtMidnight && reserved ? '23:59' : minutesToTime(endMinute));
  const [allowsBooking, setAllowsBooking] = useState(block.allowsBooking);
  const [note, setNote] = useState(block.note ?? '');
  const [reservedTypeIds, setReservedTypeIds] = useState<string[]>(block.reservedForTypeIds);
  const [releaseAt, setReleaseAt] = useState(block.releaseAtMinute != null ? minutesToTime(block.releaseAtMinute) : '');
  const [types, setTypes] = useState<AppointmentType[] | null>(null);
  const [typesError, setTypesError] = useState(false);
  const [typesReload, setTypesReload] = useState(0);
  // Serie: los días de la semana y el último día, leídos de la API.
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [untilDate, setUntilDate] = useState(startDay);
  const [seriesState, setSeriesState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [seriesReload, setSeriesReload] = useState(0);
  const [affectedMessage, setAffectedMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!reserved) return;
    let cancelled = false;
    listAppointmentTypes(token)
      .then((list) => {
        if (!cancelled) setTypes([...list].sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent)));
      })
      .catch(() => {
        if (!cancelled) setTypesError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reserved, token, typesReload]);

  useEffect(() => {
    if (!inSeries || applyTo !== 'series' || !block.seriesId) return;
    let cancelled = false;
    getReservedSeries(token, block.seriesId)
      .then((series) => {
        if (cancelled) return;
        setWeekdays(series.weekdays);
        setUntilDate(series.untilDate >= startDay ? series.untilDate : startDay);
        setSeriesState('ready');
      })
      .catch(() => {
        if (!cancelled) setSeriesState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [inSeries, applyTo, block.seriesId, token, startDay, seriesReload]);

  // Cualquier cambio vuelve a pedir la confirmación de citas afectadas.
  function touched<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setAffectedMessage(null);
    };
  }

  function toggleType(id: string, checked: boolean) {
    setAffectedMessage(null);
    setReservedTypeIds((current) => (checked ? [...current, id] : current.filter((t) => t !== id)));
  }

  const series = inSeries && applyTo === 'series';

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!zoneClock) {
      setError(SEDE_TIME_ZONE_ERROR);
      return;
    }
    const from = timeToMinutes(wholeDays ? '00:00' : fromTime);
    const to = wholeDays ? 0 : timeToMinutes(toTime);
    const lastDay = reserved ? fromDate : toDate;
    if (from === null || to === null || !isCivilDay(fromDate) || !isCivilDay(lastDay)) {
      setError(copy.missing);
      return;
    }
    const start = wallInstant(fromDate, from, timeZone);
    const end = wholeDays ? wallInstant(addCivilDays(lastDay, 1), 0, timeZone) : wallInstant(lastDay, to, timeZone);
    if (end.getTime() <= start.getTime()) {
      setError(copy.backwards);
      return;
    }
    const releaseAtMinute = reserved && releaseAt ? timeToMinutes(releaseAt) : null;
    if (reserved) {
      if (reservedTypeIds.length === 0) {
        setError(copy.reservedNeedsType);
        return;
      }
      if (releaseAtMinute !== null && releaseAtMinute >= from) {
        setError(copy.releaseBeforeStart);
        return;
      }
    }
    if (series) {
      if (weekdays.length === 0) {
        setError(copy.needsDay);
        return;
      }
      if (!isCivilDay(untilDate) || untilDate < fromDate) {
        setError(copy.untilBefore);
        return;
      }
    }
    setSubmitting(true);
    try {
      const confirmAffected = affectedMessage !== null;
      if (series && block.seriesId) {
        await updateReservedSeries(token, block.seriesId, {
          fromDate,
          untilDate,
          weekdays,
          startMinute: from,
          endMinute: Math.min(to === 0 ? DAY_MINUTES : to, DAY_MINUTES),
          reservedForTypeIds: reservedTypeIds,
          releaseAtMinute,
          note: note.trim() || null,
          confirmAffected,
        });
      } else {
        await updateScheduleBlock(token, block.id, {
          start: start.toISOString(),
          end: end.toISOString(),
          note: note.trim() || null,
          ...(reserved ? { reservedForTypeIds: reservedTypeIds, releaseAtMinute } : { allowsBooking }),
          confirmAffected,
        });
      }
      onSaved();
    } catch (err) {
      // Citas dentro del nuevo rango: se dice y se confirma con el mismo botón.
      if (err instanceof ApiError && err.status === 409 && affectedMessage === null) {
        setAffectedMessage(apiErrorMessage(err, copy.genericError));
      } else {
        setError(apiErrorMessage(err, copy.genericError));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const kindLabel = SCHEDULE_BLOCK_KIND_LABELS[block.kind as keyof typeof SCHEDULE_BLOCK_KIND_LABELS] ?? 'Bloqueo';
  const confirming = affectedMessage !== null;

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={confirming ? copy.confirmTitle : reserved ? copy.reservedTitle : copy.title(kindLabel)}
      description={confirming ? (affectedMessage ?? undefined) : copy.description}
      onSubmit={handleSubmit}
      submitLabel={confirming ? copy.confirmSubmit : copy.submit}
      submitting={submitting}
      submitDisabled={series && seriesState !== 'ready'}
      error={error}
      size="lg"
      touchTargets
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {inSeries ? (
          <RadioGroup
            id="block-edit-apply"
            legend={copy.applyTo}
            value={applyTo}
            onValueChange={(next) => touched(setApplyTo)(next as ApplyTo)}
            className="sm:col-span-2"
            optionsClassName="flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-5"
          >
            <RadioOption id="block-edit-apply" value="one" label={copy.applyOne} />
            <RadioOption value="series" label={copy.applySeries} />
          </RadioGroup>
        ) : null}

        {reserved ? (
          <FormField htmlFor="block-edit-date" label={series ? copy.fromDate : copy.date} className="sm:col-span-2">
            <DatePicker
              id="block-edit-date"
              value={fromDate || null}
              onChange={(next) => touched(setFromDate)(next ?? '')}
            />
          </FormField>
        ) : (
          <>
            <Checkbox
              checked={wholeDays}
              onChange={(e) => touched(setWholeDays)(e.target.checked)}
              label={copy.wholeDays}
              className="sm:col-span-2"
            />
            <FormField htmlFor="block-edit-from-date" label={copy.fromDate}>
              <DatePicker
                id="block-edit-from-date"
                value={fromDate || null}
                onChange={(next) => {
                  touched(setFromDate)(next ?? '');
                  if (next && isCivilDay(next) && next > toDate) setToDate(next);
                }}
              />
            </FormField>
            <FormField htmlFor="block-edit-to-date" label={copy.toDate}>
              <DatePicker
                id="block-edit-to-date"
                value={toDate || null}
                min={isCivilDay(fromDate) ? fromDate : undefined}
                onChange={(next) => touched(setToDate)(next ?? '')}
              />
            </FormField>
          </>
        )}

        {!wholeDays ? (
          <>
            <FormField htmlFor="block-edit-from-time" label={copy.fromTime}>
              <TimeField
                id="block-edit-from-time"
                value={fromTime || null}
                onChange={(next) => touched(setFromTime)(next ?? '')}
              />
            </FormField>
            <FormField htmlFor="block-edit-to-time" label={copy.toTime}>
              <TimeField
                id="block-edit-to-time"
                value={toTime || null}
                onChange={(next) => touched(setToTime)(next ?? '')}
              />
            </FormField>
          </>
        ) : null}

        {series ? (
          seriesState === 'error' ? (
            <FieldError
              label={copy.seriesError}
              className="sm:col-span-2"
              onRetry={() => {
                setSeriesState('loading');
                setSeriesReload((k) => k + 1);
              }}
            />
          ) : seriesState !== 'ready' ? (
            <p className="text-sm text-muted sm:col-span-2" role="status" aria-live="polite">
              {copy.seriesLoading}
            </p>
          ) : (
            <>
              <WeekdayPicker
                id="block-edit-weekdays"
                legend={copy.weekdays}
                hint={copy.weekdaysHint}
                value={weekdays}
                onChange={touched(setWeekdays)}
              />
              <FormField htmlFor="block-edit-until" label={copy.until} className="sm:col-span-2">
                <DatePicker
                  id="block-edit-until"
                  value={untilDate || null}
                  min={isCivilDay(fromDate) ? fromDate : undefined}
                  onChange={(next) => touched(setUntilDate)(next ?? '')}
                />
              </FormField>
            </>
          )
        ) : null}

        {reserved ? (
          <>
            <fieldset className="sm:col-span-2" aria-describedby="block-edit-types-hint">
              <legend className="mb-1.5 text-sm font-medium text-ink">{copy.reservedTypes}</legend>
              <p id="block-edit-types-hint" className="mb-2 text-xs text-muted">
                {copy.reservedTypesHint}
              </p>
              {typesError ? (
                <FieldError
                  label={copy.typesError}
                  className="h-10"
                  onRetry={() => {
                    setTypesError(false);
                    setTypes(null);
                    setTypesReload((k) => k + 1);
                  }}
                />
              ) : types === null ? (
                <p className="text-sm text-muted" aria-live="polite">
                  {copy.typesLoading}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {types.map((t) => (
                    <li key={t.id}>
                      <Checkbox
                        checked={reservedTypeIds.includes(t.id)}
                        onChange={(e) => toggleType(t.id, e.target.checked)}
                        label={
                          <span className="flex min-w-0 flex-wrap items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="size-3 shrink-0 rounded-sm"
                              style={{ backgroundColor: t.color }}
                            />
                            <span className="min-w-0 break-words">{t.name}</span>
                            {t.isUrgent ? <Badge variant="danger">{copy.urgentBadge}</Badge> : null}
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
            <FormField htmlFor="block-edit-release" label={copy.releaseAt} className="sm:col-span-2">
              <TimeField
                id="block-edit-release"
                value={releaseAt || null}
                aria-describedby="block-edit-release-hint"
                onChange={(value) => touched(setReleaseAt)(value ?? '')}
              />
              <p id="block-edit-release-hint" className="mt-1 text-xs text-muted">
                {copy.releaseHint}
              </p>
            </FormField>
          </>
        ) : (
          <Checkbox
            checked={allowsBooking}
            onChange={(e) => touched(setAllowsBooking)(e.target.checked)}
            label={copy.allowsBooking}
            className="sm:col-span-2"
          />
        )}

        <FormField htmlFor="block-edit-note" label={copy.note} className="sm:col-span-2">
          <Input id="block-edit-note" maxLength={200} value={note} onChange={(e) => touched(setNote)(e.target.value)} />
        </FormField>

        <div className="border-t border-border-subtle pt-3 sm:col-span-2">
          <Button
            type="button"
            variant="destructive-ghost"
            disabled={submitting}
            onClick={() => onRemove(applyTo, fromDate)}
          >
            {series ? copy.removeSeries : copy.remove}
          </Button>
        </div>
      </div>
    </FormModal>
  );
}
