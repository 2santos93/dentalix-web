'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Building2, Download, Lock } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { useSessionLocations } from '@/lib/session/session-store';
import { listStaff, type StaffMember } from '@/lib/appointments/staff-api';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { saveCsv } from '@/lib/files/save-csv';
import { listRecallTypes, type RecallType } from '@/lib/recall/recall-api';
import {
  downloadRecallFunnelCsv,
  getRecallFunnel,
  type RecallFunnelFilters,
  type RecallFunnelMetrics,
  type RecallFunnelProviderRow,
  type RecallFunnelReport,
  type RecallFunnelTypeRow,
} from '@/lib/recall/recall-funnel-api';
import { isMonth, monthOf, monthOptions, monthPeriod } from '@/lib/reports/recovered-slots-api';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { notifyError } from '@/components/errors/notify';
import { RecallFunnelStages, funnelRate } from '@/components/recall/recall-funnel-stages';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Card } from '@/components/ui/card';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { Stat, StatGroup } from './stat-group';

export const recallFunnelViewCopy = {
  scope:
    'Los controles que vencieron en el mes y qué pasó con ellos · los que aún no vencen no cuentan, y los porcentajes son sobre los vencidos',
  month: 'Mes del vencimiento',
  location: 'Sede',
  locationAll: 'Todas tus sedes',
  type: 'Tipo de recall',
  typeAll: 'Todos los tipos',
  inactiveType: '(desactivado)',
  provider: 'Profesional',
  providerAll: 'Todo el equipo',
  inactive: '(desactivada)',
  export: 'Descargar CSV',
  exporting: 'Descargando…',
  exported: 'Informe descargado.',
  exportError: 'No pudimos descargar el informe.',
  restricted: 'Solo incluye tus sedes.',
  periodLine: (from: string, to: string) => `Vencimientos del ${from} al ${to}`,
  detail: 'Cómo llegaron las reservas',
  prebooking: 'Tasa de prerreserva',
  prebookingHint: (n: string) => `${n} con la cita hecha antes de vencer`,
  withoutContact: 'Reservaron sin contacto',
  withoutContactHint: 'No consta llamada ni aviso: pidieron la cita solos o la dejaron agendada',
  byTypeTitle: 'Por tipo de recall',
  byTypeLabel: 'Embudo por tipo de recall',
  byProviderTitle: 'Por profesional de la última visita',
  byProviderLabel: 'Embudo por profesional',
  noProvider: 'Sin visita anterior',
  columns: {
    type: 'Tipo',
    provider: 'Profesional',
    due: 'Vencidos',
    contacted: 'Contactados',
    booked: 'Reservados',
    attended: 'Atendidos',
    bookingRate: '% reservados',
    prebookingRate: 'Prerreserva',
  },
  mobileDue: (n: string) => `Vencidos ${n}`,
  mobileContacted: (n: string) => `Contactados ${n}`,
  mobileBooked: (n: string) => `Reservados ${n}`,
  mobileAttended: (n: string) => `Atendidos ${n}`,
  mobilePrebooking: (rate: string) => `Prerreserva ${rate}`,
  loadError: 'No pudimos cargar el embudo de recall.',
  badRequest: 'El período no es válido. Elige otro mes.',
  forbiddenTitle: 'Tu rol no tiene acceso al embudo de recall.',
  forbiddenHint: 'Es para la administración de la clínica.',
  empty: 'Ningún control venció en este mes',
  emptyHint: 'Con estos filtros no hay controles vencidos. Prueba con otro mes, sede, tipo o profesional.',
  loading: 'Cargando el embudo de recall',
};
const copy = recallFunnelViewCopy;

function FunnelSummary({
  data,
  hasLocation,
  fmt,
}: {
  data: RecallFunnelReport;
  hasLocation: boolean;
  fmt: RegionalFormat;
}) {
  const { totals } = data;
  return (
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2">
        <RecallFunnelStages
          metrics={totals}
          goalPercent={data.bookingGoalPercent}
          hasLocation={hasLocation}
          fmt={fmt}
        />
      </div>
      <StatGroup as="h2" title={copy.detail} className="grid-cols-1 sm:grid-cols-2 lg:grid-cols-1">
        <Stat
          testId="recall-funnel-prebooking"
          label={copy.prebooking}
          value={funnelRate(totals.prebookingRate, fmt)}
          hint={copy.prebookingHint(fmt.number(totals.prebooked))}
        />
        <Stat
          testId="recall-funnel-without-contact"
          label={copy.withoutContact}
          value={fmt.number(totals.bookedWithoutContact)}
          hint={copy.withoutContactHint}
        />
      </StatGroup>
    </div>
  );
}

/** Columnas comunes a las dos tablas; la primera (tipo o profesional) la pone cada una. */
function metricColumns<T extends RecallFunnelMetrics>(fmt: RegionalFormat): DataListColumn<T>[] {
  const c = copy.columns;
  const count = (
    id: 'due' | 'contacted' | 'booked' | 'attended',
    header: string,
    mobile: (n: string) => string,
  ): DataListColumn<T> => ({
    id,
    header,
    numeric: true,
    cell: (r) => fmt.number(r[id]),
    mobileCell: (r) => mobile(fmt.number(r[id])),
  });
  return [
    count('due', c.due, copy.mobileDue),
    count('contacted', c.contacted, copy.mobileContacted),
    count('booked', c.booked, copy.mobileBooked),
    count('attended', c.attended, copy.mobileAttended),
    {
      id: 'bookingRate',
      header: c.bookingRate,
      numeric: true,
      mobile: 'trailing',
      cell: (r) => funnelRate(r.bookingRate, fmt),
    },
    {
      id: 'prebookingRate',
      header: c.prebookingRate,
      numeric: true,
      cell: (r) => funnelRate(r.prebookingRate, fmt),
      mobileCell: (r) => copy.mobilePrebooking(funnelRate(r.prebookingRate, fmt)),
    },
  ];
}

function TypeTable({ rows, fmt }: { rows: RecallFunnelTypeRow[]; fmt: RegionalFormat }) {
  const columns: DataListColumn<RecallFunnelTypeRow>[] = [
    { id: 'type', header: copy.columns.type, mobile: 'primary', cell: (r) => r.recallTypeName },
    ...metricColumns<RecallFunnelTypeRow>(fmt),
  ];
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={copy.byTypeTitle}>
      <h2 className="t-label text-ink">{copy.byTypeTitle}</h2>
      <DataList label={copy.byTypeLabel} rows={rows} columns={columns} getRowKey={(r) => r.recallTypeId} />
    </section>
  );
}

function ProviderTable({ rows, fmt }: { rows: RecallFunnelProviderRow[]; fmt: RegionalFormat }) {
  const columns: DataListColumn<RecallFunnelProviderRow>[] = [
    {
      id: 'provider',
      header: copy.columns.provider,
      mobile: 'primary',
      cell: (r) => r.providerName ?? copy.noProvider,
    },
    ...metricColumns<RecallFunnelProviderRow>(fmt),
  ];
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={copy.byProviderTitle}>
      <h2 className="t-label text-ink">{copy.byProviderTitle}</h2>
      <DataList label={copy.byProviderLabel} rows={rows} columns={columns} getRowKey={(r) => r.providerId ?? 'none'} />
    </section>
  );
}

function FunnelSkeleton() {
  return (
    <div role="status" aria-label={copy.loading} className="flex flex-col gap-4">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 p-4 lg:col-span-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-8 w-full" />
        </Card>
      </div>
      <TableSkeleton rows={3} />
    </div>
  );
}

/**
 * «Recall» (DX-391), pestaña de Reportes solo para ADMIN: de los controles que
 * vencieron en el mes, cuántos se contactaron, reservaron y se atendieron, la
 * tasa de prerreserva y la meta de la sede. Mes, sede, tipo y profesional viven
 * en la URL (`?mes=`, `?sede=`, `?tipo=`, `?profesional=`) junto a la pestaña.
 * Debajo, por tipo y por profesional de la última visita. El CSV, igual.
 */
export function RecallFunnelView({ token }: { token: string }) {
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
  const typeId = searchParams.get('tipo') ?? '';
  const providerId = searchParams.get('profesional') ?? '';

  const [locations, setLocations] = useState<{ id: string; name: string; isActive: boolean }[] | null>(null);
  const [types, setTypes] = useState<RecallType[] | null>(null);
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [data, setData] = useState<RecallFunnelReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const filters: RecallFunnelFilters | null = month
    ? {
        ...monthPeriod(month),
        ...(locationId ? { locationId } : {}),
        ...(typeId ? { typeId } : {}),
        ...(providerId ? { providerId } : {}),
      }
    : null;
  const filterKey = filters ? JSON.stringify(filters) : null;

  // Opciones de los filtros: si fallan, el filtro sigue con «Todas/Todo el equipo».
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
    listRecallTypes(token)
      .then((list) => {
        if (!cancelled) setTypes(list);
      })
      .catch(() => {
        if (!cancelled) setTypes([]);
      });
    listStaff(token)
      .then((members) => {
        if (!cancelled) setStaff(members);
      })
      .catch(() => {
        if (!cancelled) setStaff([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token, requestLocations]);

  useEffect(() => {
    if (!token || !filterKey) return;
    const query = JSON.parse(filterKey) as RecallFunnelFilters;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getRecallFunnel(token, query);
        if (cancelled) return;
        setData(res);
        setLoadError(null);
        setForbidden(false);
      } catch (err) {
        if (cancelled) return;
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
  function setParam(key: 'mes' | 'sede' | 'tipo' | 'profesional', value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  async function exportCsv() {
    if (!filterKey) return;
    setExporting(true);
    setNotice(null);
    try {
      const query = JSON.parse(filterKey) as RecallFunnelFilters;
      const text = await downloadRecallFunnelCsv(token, query);
      saveCsv(text, `recall-${query.from}-${query.to}.csv`, { bom: true });
      setNotice(copy.exported);
    } catch (err) {
      notifyError(apiErrorMessage(err, { fallback: copy.exportError }), {
        onRetry: () => void exportCsv(),
      });
    } finally {
      setExporting(false);
    }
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
  const providers = (staff ?? [])
    .filter((s) => s.role !== 'RECEPTION')
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
  const showLoading = loading || !filters;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="t-caption inline-flex items-center gap-1.5 text-muted">
        <Building2 aria-hidden className="size-4 shrink-0" />
        <span>{copy.scope}</span>
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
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
          <FormField htmlFor={`${baseId}-location`} label={copy.location} className="min-w-0 sm:w-48">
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
          <FormField htmlFor={`${baseId}-type`} label={copy.type} className="min-w-0 sm:w-48">
            <NativeSelect
              id={`${baseId}-type`}
              value={typeId}
              onChange={(e) => setParam('tipo', e.target.value)}
              disabled={!types}
            >
              <option value="">{copy.typeAll}</option>
              {types?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.active ? t.name : `${t.name} ${copy.inactiveType}`}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField
            htmlFor={`${baseId}-provider`}
            label={copy.provider}
            className="col-span-2 min-w-0 sm:col-span-1 sm:w-48"
          >
            <NativeSelect
              id={`${baseId}-provider`}
              value={providerId}
              onChange={(e) => setParam('profesional', e.target.value)}
              disabled={!staff}
            >
              <option value="">{copy.providerAll}</option>
              {providers.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.fullName}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void exportCsv()}
          disabled={exporting || showLoading || Boolean(loadError)}
          className="shrink-0 self-start lg:self-auto"
        >
          <Download aria-hidden />
          {exporting ? copy.exporting : copy.export}
        </Button>
      </div>

      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>

      {data && fmt && !showLoading && !loadError ? (
        <p className="text-sm text-muted tabular-nums">
          {copy.periodLine(fmt.civilDate(data.from.slice(0, 10)), fmt.civilDate(data.to.slice(0, 10)))}
        </p>
      ) : null}

      {data?.restrictedToLocations && !showLoading && !loadError ? (
        <Callout
          tone="info"
          role="note"
          data-testid="recall-funnel-restricted"
          className="max-w-[80ch] self-start py-2"
        >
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
          isEmpty={!data || data.totals.due === 0}
          emptyTitle={copy.empty}
          emptyDescription={copy.emptyHint}
          skeleton={<FunnelSkeleton />}
        >
          {data && fmt ? (
            <div className="flex min-w-0 flex-col gap-6">
              <FunnelSummary data={data} hasLocation={Boolean(locationId)} fmt={fmt} />
              {data.byType.length > 0 ? <TypeTable rows={data.byType} fmt={fmt} /> : null}
              {data.byProvider.length > 0 ? <ProviderTable rows={data.byProvider} fmt={fmt} /> : null}
            </div>
          ) : null}
        </AsyncSection>
      )}
    </div>
  );
}
