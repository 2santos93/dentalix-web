'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Building2, Download, Lock } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { saveCsv } from '@/lib/files/save-csv';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import {
  isWithinMonths,
  PERIOD_PRESETS,
  periodFor,
  PRODUCTION_MAX_PERIOD_MONTHS,
  type PeriodPresetKey,
} from '@/lib/reports/period-presets';
import {
  downloadRedosCsv,
  getRedos,
  type RedoFigures,
  type RedoProcedureRow,
  type RedoProfessionalRow,
  type RedosFilters,
  type RedosReport,
} from '@/lib/reports/redos-api';
import { InlineError } from '@/components/errors/inline-error';
import { notifyError } from '@/components/errors/notify';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { AsyncSection } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { DatePicker } from '@/components/ui/date-picker';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { NativeSelect } from '@/components/ui/native-select';
import { SectionHeader } from '@/components/ui/section-header';

export const redosCopy = {
  scope: 'Por fecha y sede del tratamiento original · importes por moneda, sin convertir',
  period: 'Período',
  from: 'Desde',
  to: 'Hasta',
  location: 'Sede',
  locationAll: 'Todas tus sedes',
  professional: 'Profesional del original',
  professionalAll: 'Todo el equipo',
  inactive: '(desactivada)',
  export: 'Exportar CSV',
  exporting: 'Exportando…',
  exported: 'Reporte exportado.',
  exportError: 'No pudimos exportar el reporte.',
  periodLine: (from: string, to: string) => `Tratamientos realizados del ${from} al ${to}`,
  totals: 'Totales del período',
  done: 'Realizados',
  redone: 'Rehechos',
  rate: 'Tasa',
  waived: 'Valor no cobrado',
  byProfessional: 'Por profesional',
  byProfessionalHint: 'Quien realizó el tratamiento original, no quien lo repitió.',
  byProcedure: 'Por tratamiento',
  professionalColumn: 'Profesional',
  procedureColumn: 'Tratamiento',
  unattributed: 'Sin atribuir',
  how: 'Tasa = rehechos ÷ realizados en el período. Un tratamiento cuenta como rehecho aunque el retratamiento se registre después. El valor no cobrado es el importe del original en los retratamientos sin cobro.',
  phoneCounts: (done: string, redone: string) => `${redone} de ${done} rehechos`,
  phoneWaived: (text: string) => `No cobrado: ${text}`,
  loadError: 'No pudimos cargar los retratamientos.',
  badRequest: 'El período no es válido: «Desde» no puede ser posterior a «Hasta» y caben como mucho 24 meses.',
  forbiddenTitle: 'Tu rol no tiene acceso a los retratamientos.',
  forbiddenHint: 'Los ve la administración.',
  empty: 'Sin retratamientos en el periodo',
  emptyHint: 'Prueba con otro período o quita algún filtro.',
  noValue: '—',
};

function waivedText(figures: RedoFigures, fmt: RegionalFormat): string | null {
  return figures.waived.length > 0
    ? figures.waived.map((w) => moneyWithCode(w.amount, w.currency, fmt)).join(' · ')
    : null;
}

const rateText = (figures: RedoFigures, fmt: RegionalFormat) =>
  figures.ratePercent === null ? redosCopy.noValue : fmt.percent(figures.ratePercent, 1);

/** Las cifras de una fila, iguales en las dos tablas. En el teléfono, dos líneas sin desplazar de lado. */
function figureColumns<T extends RedoFigures>(fmt: RegionalFormat): DataListColumn<T>[] {
  return [
    {
      id: 'done',
      header: redosCopy.done,
      numeric: true,
      cell: (row) => fmt.number(row.done),
      mobileCell: (row) => redosCopy.phoneCounts(fmt.number(row.done), fmt.number(row.redone)),
    },
    { id: 'redone', header: redosCopy.redone, numeric: true, cell: (row) => fmt.number(row.redone), mobile: 'hidden' },
    { id: 'rate', header: redosCopy.rate, numeric: true, cell: (row) => rateText(row, fmt), mobile: 'trailing' },
    {
      id: 'waived',
      header: redosCopy.waived,
      numeric: true,
      cell: (row) => waivedText(row, fmt) ?? redosCopy.noValue,
      mobileCell: (row) => {
        const text = waivedText(row, fmt);
        return text ? redosCopy.phoneWaived(text) : null;
      },
    },
  ];
}

function RedosResult({ data, fmt }: { data: RedosReport; fmt: RegionalFormat }) {
  const professionals: DataListColumn<RedoProfessionalRow>[] = [
    {
      id: 'professional',
      header: redosCopy.professionalColumn,
      mobile: 'primary',
      cell: (row) => row.professionalName ?? redosCopy.unattributed,
    },
    ...figureColumns<RedoProfessionalRow>(fmt),
  ];
  const procedures: DataListColumn<RedoProcedureRow>[] = [
    {
      id: 'procedure',
      header: redosCopy.procedureColumn,
      mobile: 'primary',
      cell: (row) => (
        <>
          {row.label} <span className="text-xs font-normal tabular-nums text-muted">{row.code}</span>
        </>
      ),
    },
    ...figureColumns<RedoProcedureRow>(fmt),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <DescriptionList layout="inline" aria-label={redosCopy.totals} className="max-w-md">
        <DescriptionItem label={redosCopy.done} numeric>
          {fmt.number(data.total.done)}
        </DescriptionItem>
        <DescriptionItem label={redosCopy.redone} numeric>
          {fmt.number(data.total.redone)}
        </DescriptionItem>
        <DescriptionItem label={redosCopy.rate} numeric>
          {rateText(data.total, fmt)}
        </DescriptionItem>
        <DescriptionItem label={redosCopy.waived} numeric>
          {waivedText(data.total, fmt) ?? redosCopy.noValue}
        </DescriptionItem>
      </DescriptionList>
      <section className="flex min-w-0 flex-col gap-3">
        <SectionHeader title={redosCopy.byProfessional} description={redosCopy.byProfessionalHint} />
        <DataList
          label={redosCopy.byProfessional}
          rows={data.byProfessional}
          columns={professionals}
          getRowKey={(row) => row.professionalId ?? 'unattributed'}
        />
      </section>
      <section className="flex min-w-0 flex-col gap-3">
        <SectionHeader title={redosCopy.byProcedure} />
        <DataList
          label={redosCopy.byProcedure}
          rows={data.byProcedure}
          columns={procedures}
          getRowKey={(row) => row.catalogItemId}
        />
      </section>
      <p className="max-w-[80ch] text-sm text-muted">{redosCopy.how}</p>
    </div>
  );
}

/**
 * «Retratamientos» (DX-217): de lo realizado en el período, cuánto hubo que
 * rehacer, por quien hizo el original y por tratamiento, con el valor que no se
 * cobró por moneda. Solo ADMIN; filtros de sede y profesional, y CSV.
 */
export function RedosView({ token }: { token: string }) {
  const id = React.useId();
  const zone = useSedeTimeZone(token);
  const timeZone = readyTimeZone(zone);
  const sedeFormat = useSedeFormat(token);
  const fmt = readyFormat(sedeFormat);
  const today = timeZone ? sedeToday(timeZone) : null;
  const [preset, setPreset] = useState<PeriodPresetKey>('this_month');
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [locationId, setLocationId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [data, setData] = useState<RedosReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const period = today
    ? preset === 'custom'
      ? (custom ?? periodFor('this_month', today))
      : periodFor(preset, today)
    : null;
  const invalidPeriod = preset === 'custom' && period !== null && !isWithinMonths(period, PRODUCTION_MAX_PERIOD_MONTHS);
  const filterKey =
    period && !invalidPeriod
      ? JSON.stringify({
          ...period,
          ...(locationId ? { locationId } : {}),
          ...(professionalId ? { professionalId } : {}),
        } satisfies RedosFilters)
      : null;

  useEffect(() => {
    if (!token || !filterKey) return;
    const query = JSON.parse(filterKey) as RedosFilters;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getRedos(token, query);
        if (cancelled) return;
        setData(res);
        setLoadError(null);
        setForbidden(false);
      } catch (err) {
        if (cancelled) return;
        setForbidden(err instanceof ApiError && err.status === 403 && !query.locationId && !query.professionalId);
        setLoadError(
          apiErrorMessage(err, { fallback: redosCopy.loadError, byStatus: { 400: redosCopy.badRequest } }),
        );
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, filterKey, reloadKey]);

  async function exportCsv() {
    if (!filterKey) return;
    setExporting(true);
    setNotice(null);
    try {
      const query = JSON.parse(filterKey) as RedosFilters;
      saveCsv(await downloadRedosCsv(token, query), `retratamientos-${query.from}-${query.to}.csv`, { bom: true });
      setNotice(redosCopy.exported);
    } catch (err) {
      notifyError(apiErrorMessage(err, { fallback: redosCopy.exportError }), { onRetry: () => void exportCsv() });
    } finally {
      setExporting(false);
    }
  }

  if (forbidden) {
    return (
      <EmptyState
        role="status"
        icon={<Lock aria-hidden />}
        title={redosCopy.forbiddenTitle}
        description={redosCopy.forbiddenHint}
      />
    );
  }

  const showLoading = !invalidPeriod && (loading || !filterKey);
  const options = data?.options;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="t-caption inline-flex items-center gap-1.5 text-muted">
        <Building2 aria-hidden className="size-4 shrink-0" />
        <span>{redosCopy.scope}</span>
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <FormField htmlFor={`${id}-period`} label={redosCopy.period} className="col-span-2 sm:col-span-1 sm:w-44">
            <NativeSelect
              id={`${id}-period`}
              value={preset}
              onChange={(e) => {
                const next = e.target.value as PeriodPresetKey;
                if (next === 'custom' && period) setCustom(period);
                setPreset(next);
              }}
            >
              {PERIOD_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {preset === 'custom' && period
            ? (['from', 'to'] as const).map((end) => (
                <div key={end} className="flex min-w-0 flex-col gap-1.5">
                  <span id={`${id}-${end}`} className="text-sm font-medium text-ink">
                    {redosCopy[end]}
                  </span>
                  <DatePicker
                    aria-labelledby={`${id}-${end}`}
                    value={period[end]}
                    {...(end === 'from' ? { max: period.to } : { min: period.from })}
                    onChange={(value) => {
                      if (value) setCustom({ ...period, [end]: value });
                    }}
                    className="sm:w-48"
                    isInvalid={invalidPeriod}
                    aria-describedby={invalidPeriod ? `${id}-error` : undefined}
                  />
                </div>
              ))
            : null}
          <FormField htmlFor={`${id}-location`} label={redosCopy.location} className="min-w-0 sm:w-48">
            <NativeSelect
              id={`${id}-location`}
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              disabled={!options}
            >
              <option value="">{redosCopy.locationAll}</option>
              {options?.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.isActive ? l.name : `${l.name} ${redosCopy.inactive}`}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField htmlFor={`${id}-professional`} label={redosCopy.professional} className="min-w-0 sm:w-52">
            <NativeSelect
              id={`${id}-professional`}
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              disabled={!options}
            >
              <option value="">{redosCopy.professionalAll}</option>
              {options?.professionals.map((p) => (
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
          disabled={exporting || showLoading || invalidPeriod || Boolean(loadError)}
          className="shrink-0 self-start lg:self-auto"
        >
          <Download aria-hidden />
          {exporting ? redosCopy.exporting : redosCopy.export}
        </Button>
      </div>

      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>
      {invalidPeriod ? <InlineError id={`${id}-error`}>{redosCopy.badRequest}</InlineError> : null}
      {data && fmt && !invalidPeriod && !showLoading && !loadError ? (
        <p className="text-sm text-muted tabular-nums">
          {redosCopy.periodLine(fmt.civilDate(data.from), fmt.civilDate(data.to))}
        </p>
      ) : null}

      {invalidPeriod ? null : zone.status === 'error' && !period ? (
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
          isEmpty={data?.total.redone === 0}
          emptyTitle={redosCopy.empty}
          emptyDescription={redosCopy.emptyHint}
        >
          {data && fmt ? <RedosResult data={data} fmt={fmt} /> : null}
        </AsyncSection>
      )}
    </div>
  );
}
