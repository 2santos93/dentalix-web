'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Building2, Lock } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { TRIAGE_LABELS } from '@/lib/appointments/walk-in';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { useSessionLocations } from '@/lib/session/session-store';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { isMonth, monthOf, monthOptions, monthPeriod } from '@/lib/reports/recovered-slots-api';
import {
  getUrgencies,
  type LocationUrgencies,
  type UrgenciesFilters,
  type UrgenciesReport,
  type UrgencyFigures,
} from '@/lib/reports/urgencies-api';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { Callout } from '@/components/ui/callout';
import { Card } from '@/components/ui/card';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { RankedBars } from './ranked-bars';
import { Stat, StatGroup } from './stat-group';

const plural = (n: number, text: string, one: string, many: string) => `${text} ${n === 1 ? one : many}`;

export const urgenciesCopy = {
  scope:
    'Las urgencias atendidas en el mes, con o sin cita, y qué pasó con los huecos que la agenda reserva para ellas',
  month: 'Mes',
  location: 'Sede',
  locationAll: 'Todas tus sedes',
  inactive: '(desactivada)',
  restricted: 'Solo incluye tus sedes.',
  periodLine: (from: string, to: string) => `Urgencias y huecos del ${from} al ${to}`,
  noValue: '—',
  sections: {
    attended: 'Urgencias atendidas',
    plan: 'Plan de tratamiento en 30 días',
    slots: 'Huecos reservados para urgencias',
  },
  attended: 'Atendidas',
  withoutAppointment: 'Sin cita',
  withoutAppointmentHint: 'Registradas con «Atender sin cita»',
  withAppointment: 'Con cita',
  withAppointmentHint: 'De un tipo de cita de urgencia',
  planRate: 'Con plan presentado',
  planRateHint: (presented: string, closed: string) => `${presented} de ${closed} con los 30 días cumplidos`,
  planNoneClosed: 'Ninguna ha cumplido los 30 días',
  planOpen: 'Aún en plazo',
  planOpenHint: (presented: number, text: string) => `${plural(presented, text, 'ya tiene', 'ya tienen')} plan`,
  used: 'Usados',
  released: 'Liberados',
  lost: 'Perdidos',
  usedHint: (n: number, text: string) =>
    n === 0 ? 'Los ocupó una cita' : `${plural(n, text, 'con una cita', 'con citas')} de otro tipo`,
  releasedHint: (n: number, text: string) =>
    n === 0 ? 'Ninguno lo ocupó otra cita' : `${plural(n, text, 'lo ocupó', 'los ocupó')} otra cita`,
  lostHint: 'Pasaron vacíos sin liberarse',
  slotsNone: 'Ningún hueco reservado ha terminado en este período.',
  pending: (n: number, text: string) => `${plural(n, text, 'hueco aún no ha terminado y no cuenta', 'huecos aún no han terminado y no cuentan')}.`,
  signalsTitle: 'Señales más frecuentes',
  signalsCaption: (n: number, text: string) =>
    `Sobre ${plural(n, text, 'urgencia', 'urgencias')} con señales anotadas; una puede tener varias`,
  signalsNone: 'Ninguna urgencia tiene señales anotadas. Se anotan en «Atender sin cita».',
  byLocationTitle: 'Por sede',
  byLocationLabel: 'Urgencias por sede',
  columns: {
    location: 'Sede',
    attended: 'Atendidas',
    withoutAppointment: 'Sin cita',
    planRate: 'Con plan en 30 días',
    used: 'Huecos usados',
    released: 'Liberados',
    lost: 'Perdidos',
  },
  // Espacio duro: la cifra no se separa de su nombre al partir la línea.
  mobileAttended: (n: number, text: string) => plural(n, text, 'atendida', 'atendidas'),
  mobileWithout: (n: string) => `${n}\u00a0sin cita`,
  mobilePlan: (rate: string) => `Con plan\u00a0${rate}`,
  mobileUsed: (n: string) => `Huecos usados\u00a0${n}`,
  mobileReleased: (n: string) => `Liberados\u00a0${n}`,
  mobileLost: (n: string) => `Perdidos\u00a0${n}`,
  loadError: 'No pudimos cargar el informe de urgencias.',
  badRequest: 'El período no es válido. Elige otro mes.',
  forbiddenTitle: 'Tu rol no tiene acceso al informe de urgencias.',
  forbiddenHint: 'Es para la administración de la clínica.',
  empty: 'Sin urgencias ni huecos reservados en este mes',
  emptyHint: 'Prueba con otro mes o sede. Las urgencias se registran en la agenda, con «Atender sin cita» o con un tipo de cita de urgencia.',
  loading: 'Cargando el informe de urgencias',
};
const copy = urgenciesCopy;

const rateText = (rate: number | null, fmt: RegionalFormat) =>
  rate === null ? copy.noValue : fmt.percent(rate * 100, 0);

/** Una cantidad con su porcentaje al lado: «6 · 60 %». */
const withRate = (n: number, rate: number | null, fmt: RegionalFormat) =>
  rate === null ? fmt.number(n) : `${fmt.number(n)} · ${rateText(rate, fmt)}`;

function UrgenciesSummary({ totals, fmt }: { totals: UrgencyFigures; fmt: RegionalFormat }) {
  const { plan, slots } = totals;
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <StatGroup as="h2" title={copy.sections.attended} className="grid-cols-1 sm:grid-cols-3">
        <Stat testId="urgencies-attended" label={copy.attended} value={fmt.number(totals.attended)} />
        <Stat
          testId="urgencies-without-appointment"
          label={copy.withoutAppointment}
          value={fmt.number(totals.withoutAppointment)}
          hint={copy.withoutAppointmentHint}
        />
        <Stat
          testId="urgencies-with-appointment"
          label={copy.withAppointment}
          value={fmt.number(totals.withAppointment)}
          hint={copy.withAppointmentHint}
        />
      </StatGroup>
      <StatGroup as="h2" title={copy.sections.plan} className="grid-cols-1 sm:grid-cols-2">
        <Stat
          testId="urgencies-plan-rate"
          label={copy.planRate}
          value={rateText(plan.rate, fmt)}
          hint={
            plan.closed === 0
              ? copy.planNoneClosed
              : copy.planRateHint(fmt.number(plan.presented), fmt.number(plan.closed))
          }
        />
        <Stat
          testId="urgencies-plan-open"
          label={copy.planOpen}
          value={fmt.number(plan.open)}
          hint={plan.open === 0 ? undefined : copy.planOpenHint(plan.openPresented, fmt.number(plan.openPresented))}
        />
      </StatGroup>
      <div className="flex min-w-0 flex-col gap-2 lg:col-span-2">
        {slots.total > 0 ? (
          <StatGroup as="h2" title={copy.sections.slots} className="grid-cols-1 sm:grid-cols-3">
            <Stat
              testId="urgencies-slots-used"
              label={copy.used}
              value={withRate(slots.used, slots.usedRate, fmt)}
              hint={slots.used === 0 ? undefined : copy.usedHint(slots.usedByOtherType, fmt.number(slots.usedByOtherType))}
            />
            <Stat
              testId="urgencies-slots-released"
              label={copy.released}
              value={withRate(slots.released, slots.releasedRate, fmt)}
              hint={
                slots.released === 0
                  ? undefined
                  : copy.releasedHint(slots.releasedFilled, fmt.number(slots.releasedFilled))
              }
            />
            <Stat
              testId="urgencies-slots-lost"
              label={copy.lost}
              value={withRate(slots.lost, slots.lostRate, fmt)}
              hint={slots.lost === 0 ? undefined : copy.lostHint}
            />
          </StatGroup>
        ) : (
          <>
            <h2 className="t-label text-ink">{copy.sections.slots}</h2>
            <p className="text-sm text-muted">{copy.slotsNone}</p>
          </>
        )}
        {slots.pending > 0 ? (
          <p data-testid="urgencies-slots-pending" className="text-sm text-muted tabular-nums">
            {copy.pending(slots.pending, fmt.number(slots.pending))}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Signals({ data, fmt }: { data: UrgenciesReport; fmt: RegionalFormat }) {
  if (data.totals.attended === 0) return null;
  if (data.signals.length === 0) {
    return (
      <section className="flex min-w-0 flex-col gap-2" aria-label={copy.signalsTitle}>
        <h2 className="t-label text-ink">{copy.signalsTitle}</h2>
        <p className="text-sm text-muted">{copy.signalsNone}</p>
      </section>
    );
  }
  return (
    <Card className="min-w-0 p-4">
      <RankedBars
        title={copy.signalsTitle}
        caption={copy.signalsCaption(data.totals.withSignals, fmt.number(data.totals.withSignals))}
        sort={false}
        bars={data.signals.map((s) => ({
          key: s.signal,
          name: TRIAGE_LABELS[s.signal],
          value: s.count,
          display: withRate(s.count, s.rate, fmt),
        }))}
      />
    </Card>
  );
}

function LocationTable({ rows, fmt }: { rows: LocationUrgencies[]; fmt: RegionalFormat }) {
  const c = copy.columns;
  const columns: DataListColumn<LocationUrgencies>[] = [
    { id: 'location', header: c.location, mobile: 'primary', cell: (r) => r.locationName },
    {
      id: 'attended',
      header: c.attended,
      numeric: true,
      mobile: 'trailing',
      cell: (r) => fmt.number(r.attended),
      mobileCell: (r) => copy.mobileAttended(r.attended, fmt.number(r.attended)),
    },
    {
      id: 'withoutAppointment',
      header: c.withoutAppointment,
      numeric: true,
      cell: (r) => fmt.number(r.withoutAppointment),
      mobileCell: (r) => copy.mobileWithout(fmt.number(r.withoutAppointment)),
    },
    {
      id: 'planRate',
      header: c.planRate,
      numeric: true,
      cell: (r) => rateText(r.plan.rate, fmt),
      mobileCell: (r) => (r.plan.rate === null ? null : copy.mobilePlan(rateText(r.plan.rate, fmt))),
    },
    {
      id: 'used',
      header: c.used,
      numeric: true,
      cell: (r) => withRate(r.slots.used, r.slots.usedRate, fmt),
      mobileCell: (r) => copy.mobileUsed(fmt.number(r.slots.used)),
    },
    {
      id: 'released',
      header: c.released,
      numeric: true,
      cell: (r) => withRate(r.slots.released, r.slots.releasedRate, fmt),
      mobileCell: (r) => copy.mobileReleased(fmt.number(r.slots.released)),
    },
    {
      id: 'lost',
      header: c.lost,
      numeric: true,
      cell: (r) => withRate(r.slots.lost, r.slots.lostRate, fmt),
      mobileCell: (r) => copy.mobileLost(fmt.number(r.slots.lost)),
    },
  ];
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={copy.byLocationTitle}>
      <h2 className="t-label text-ink">{copy.byLocationTitle}</h2>
      <DataList label={copy.byLocationLabel} rows={rows} columns={columns} getRowKey={(r) => r.locationId} />
    </section>
  );
}

function UrgenciesSkeleton() {
  return (
    <div role="status" aria-label={copy.loading} className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <Card key={i} className="flex flex-col gap-3 p-4">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-8 w-full" />
          </Card>
        ))}
      </div>
      <TableSkeleton rows={3} />
    </div>
  );
}

/**
 * «Urgencias» (DX-471-bis), pestaña de Reportes solo para ADMIN: las
 * atendidas con y sin cita, sus señales, a cuántas se les presentó un plan en
 * 30 días y qué pasó con los huecos reservados para urgencias. Mes y sede
 * viven en la URL (`?mes=`, `?sede=`) junto a la pestaña.
 */
export function UrgenciesView({ token }: { token: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const zone = useSedeTimeZone(token);
  const timeZone = readyTimeZone(zone);
  const sedeFormat = useSedeFormat(token);
  const fmt = readyFormat(sedeFormat);
  const today = timeZone ? sedeToday(timeZone) : null;
  const baseId = React.useId();
  const requestLocations = useSessionLocations(token);

  const monthParam = searchParams.get('mes');
  const month = isMonth(monthParam) ? monthParam : today ? monthOf(today) : null;
  const locationId = searchParams.get('sede') ?? '';

  const [locations, setLocations] = useState<{ id: string; name: string; isActive: boolean }[] | null>(null);
  const [data, setData] = useState<UrgenciesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const filters: UrgenciesFilters | null = month
    ? { ...monthPeriod(month), ...(locationId ? { locationId } : {}) }
    : null;
  const filterKey = filters ? JSON.stringify(filters) : null;

  // Opciones del filtro: si fallan, sigue con «Todas tus sedes».
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    requestLocations()
      .then((list) => {
        if (!cancelled) setLocations(list.map((l) => ({ id: l.id, name: l.name, isActive: l.isActive })));
      })
      .catch(() => {
        if (!cancelled) setLocations([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token, requestLocations]);

  useEffect(() => {
    if (!token || !filterKey) return;
    const query = JSON.parse(filterKey) as UrgenciesFilters;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getUrgencies(token, query);
        if (cancelled) return;
        setData(res);
        setLoadError(null);
        setForbidden(false);
      } catch (err) {
        if (cancelled) return;
        // Con sede en el filtro, el 403 es de la sede, no del rol: se enseña su mensaje.
        setForbidden(err instanceof ApiError && err.status === 403 && !query.locationId);
        setLoadError(apiErrorMessage(err, { fallback: copy.loadError, byStatus: { 400: copy.badRequest } }));
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, filterKey, reloadKey]);

  /** Reescribe un filtro en la URL sin navegar (conserva `?tab=`). */
  function setParam(key: 'mes' | 'sede', value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  if (forbidden) {
    return (
      <EmptyState
        role="status"
        icon={<Lock aria-hidden />}
        title={copy.forbiddenTitle}
        description={copy.forbiddenHint}
      />
    );
  }

  const months = today ? monthOptions(today) : [];
  if (month && !months.some((m) => m.value === month)) months.push(...monthOptions(`${month}-01`, 1));
  const showLoading = loading || !filters;
  const isEmpty =
    !data || (data.totals.attended === 0 && data.totals.slots.total === 0 && data.totals.slots.pending === 0);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="t-caption inline-flex items-center gap-1.5 text-muted">
        <Building2 aria-hidden className="size-4 shrink-0" />
        <span>{copy.scope}</span>
      </p>

      <div className="grid min-w-0 grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
        <FormField htmlFor={`${baseId}-month`} label={copy.month} className="col-span-2 sm:col-span-1 sm:w-48">
          <NativeSelect
            id={`${baseId}-month`}
            value={month ?? ''}
            onChange={(e) => setParam('mes', e.target.value)}
            disabled={!month}
          >
            {months.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={`${baseId}-location`} label={copy.location} className="col-span-2 min-w-0 sm:col-span-1 sm:w-48">
          <NativeSelect
            id={`${baseId}-location`}
            value={locationId}
            onChange={(e) => setParam('sede', e.target.value)}
            disabled={!locations}
          >
            <option value="">{copy.locationAll}</option>
            {locations?.map((l) => (
              <option key={l.id} value={l.id}>
                {l.isActive ? l.name : `${l.name} ${copy.inactive}`}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      {data && fmt && !showLoading && !loadError ? (
        <p className="text-sm text-muted tabular-nums">
          {copy.periodLine(fmt.civilDate(data.from.slice(0, 10)), fmt.civilDate(data.to.slice(0, 10)))}
        </p>
      ) : null}

      {data?.restrictedToLocations && !showLoading && !loadError ? (
        <Callout tone="info" role="note" data-testid="urgencies-restricted" className="max-w-[80ch] self-start py-2">
          {copy.restricted}
        </Callout>
      ) : null}

      {zone.status === 'error' && !month ? (
        <SedeConfigError kind="timeZone" description={zone.message} onRetry={zone.retry} />
      ) : sedeFormat.status === 'error' ? (
        <SedeConfigError
          kind="locale"
          description={sedeFormat.message}
          onRetry={sedeFormat.retry}
          locationId={sedeFormat.locationId}
        />
      ) : (
        <AsyncSection
          loading={showLoading || sedeFormat.status === 'loading'}
          error={loadError}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={isEmpty}
          emptyTitle={copy.empty}
          emptyDescription={copy.emptyHint}
          skeleton={<UrgenciesSkeleton />}
        >
          {data && fmt ? (
            <div className="flex min-w-0 flex-col gap-6">
              <UrgenciesSummary totals={data.totals} fmt={fmt} />
              <Signals data={data} fmt={fmt} />
              {data.byLocation.length > 1 ? <LocationTable rows={data.byLocation} fmt={fmt} /> : null}
            </div>
          ) : null}
        </AsyncSection>
      )}
    </div>
  );
}
