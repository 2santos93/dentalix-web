'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Building2, Download, Lock, MessageSquareText } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { saveCsv } from '@/lib/files/save-csv';
import { isValidPeriod, PERIOD_PRESETS, periodFor, type PeriodPresetKey } from '@/lib/reports/period-presets';
import { isCivilDate } from '@/lib/reports/chair-occupancy-api';
import { monthLabel } from '@/lib/whatsapp/whatsapp-api';
import {
  downloadSatisfactionCsv,
  getSatisfactionReport,
  npsText,
  type SatisfactionFilters,
  type SatisfactionReport,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { notifyError } from '@/components/errors/notify';
import { InlineError } from '@/components/errors/inline-error';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { DateRangePicker } from '@/components/ui/date-picker';
import { NativeSelect } from '@/components/ui/native-select';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { HowCalculated } from './how-calculated';
import { Stat, StatGroup } from './stat-group';

const DEFAULT_PRESET: PeriodPresetKey = 'this_year';

type Figures = SatisfactionReport['total'];
type MonthRow = SatisfactionReport['byMonth'][number];
type LocationRow = SatisfactionReport['byLocation'][number];
type ProviderRow = SatisfactionReport['byProvider'][number];
type Comment = SatisfactionReport['comments'][number];

export const satisfactionCopy = {
  scopeClinic: 'Encuestas de tus sedes',
  scopeLocation: (name: string) => `Encuestas de la sede ${name}`,
  scopeProfessional: (name: string) => `con ${name}`,
  period: 'Período',
  dates: 'Fechas',
  from: 'Desde',
  to: 'Hasta',
  location: 'Sede',
  locationAll: 'Todas tus sedes',
  professional: 'Profesional',
  professionalAll: 'Todo el equipo',
  export: 'Descargar CSV',
  exporting: 'Descargando…',
  exported: 'Informe descargado.',
  exportError: 'No pudimos descargar el informe.',
  periodLine: (from: string, to: string) => `Encuestas enviadas del ${from} al ${to}`,
  summaryTitle: 'En el período',
  nps: 'NPS',
  responseRate: 'Tasa de respuesta',
  sent: 'Enviadas',
  answered: 'Respondidas',
  split: 'Promotores · pasivos · detractores',
  splitValue: (p: string, n: string, d: string) => `${p} · ${n} · ${d}`,
  splitLabel: (p: string, n: string, d: string) => `${p} promotores, ${n} pasivos y ${d} detractores`,
  noValue: '—',
  monthsTitle: 'Por mes',
  monthsLabel: 'Satisfacción por mes',
  locationsTitle: 'Por sede',
  locationsLabel: 'Satisfacción por sede',
  providersTitle: 'Por profesional',
  providersCaption: 'Cada encuesta cuenta para el profesional de la visita.',
  providersLabel: 'Satisfacción por profesional',
  columns: {
    month: 'Mes',
    location: 'Sede',
    professional: 'Profesional',
    sent: 'Enviadas',
    answered: 'Respondidas',
    rate: 'Respuesta',
    promoters: 'Promotores',
    passives: 'Pasivos',
    detractors: 'Detractores',
    nps: 'NPS',
  },
  commentsTitle: 'Comentarios',
  commentsCaption: (shown: number, total: number) =>
    shown < total
      ? `Los ${shown} más recientes de ${total}, sin el nombre del paciente.`
      : 'Sin el nombre del paciente. Una nota de 6 o menos abre una tarea para llamarle.',
  commentsEmpty: 'Nadie dejó comentario en el período.',
  commentMeta: (date: string, location: string, professional: string) => `${date} · ${location} · ${professional}`,
  score: (n: number) => `${n}/10`,
  scoreLabel: (n: number) => `Nota ${n} de 10`,
  loadError: 'No pudimos cargar la satisfacción de los pacientes.',
  badRequest: 'El período no es válido: «Desde» no puede ser posterior a «Hasta» y caben como mucho 366 días.',
  forbiddenTitle: 'Solo administración ve la satisfacción de los pacientes.',
  forbiddenHint: 'Los comentarios son de los pacientes: los lee la administración de la clínica.',
  empty: 'Aún no hay respuestas',
  emptyHint:
    'Cuando los pacientes respondan la encuesta tras su visita, aquí verás el NPS, la tasa de respuesta y sus comentarios. Se activa en Ajustes › Encuesta de satisfacción.',
  loading: 'Cargando la satisfacción de los pacientes',
};

type Param = 'periodo' | 'desde' | 'hasta' | 'sede' | 'profesional';

const isPreset = (value: string | null): value is PeriodPresetKey => PERIOD_PRESETS.some((p) => p.key === value);

function rateText(rate: number | null, fmt: RegionalFormat): string {
  return rate === null ? satisfactionCopy.noValue : fmt.percent(rate, 1);
}

/** Tono del NPS: el número va siempre escrito; el color solo acompaña. */
function npsClass(nps: number | null): string {
  if (nps === null) return 'text-ink';
  if (nps >= 50) return 'text-success-text';
  if (nps < 0) return 'text-danger-text';
  return 'text-ink';
}

function figureColumns<T extends Figures>(fmt: RegionalFormat): DataListColumn<T>[] {
  const c = satisfactionCopy.columns;
  return [
    {
      id: 'sent',
      header: c.sent,
      numeric: true,
      mobile: 'meta',
      cell: (r) => fmt.number(r.sent),
      mobileCell: (r) => `${c.sent} ${fmt.number(r.sent)}`,
    },
    {
      id: 'answered',
      header: c.answered,
      numeric: true,
      mobile: 'meta',
      cell: (r) => fmt.number(r.answered),
      mobileCell: (r) => `${c.answered} ${fmt.number(r.answered)}`,
    },
    {
      id: 'rate',
      header: c.rate,
      numeric: true,
      mobile: 'meta',
      cell: (r) => rateText(r.responseRate, fmt),
      mobileCell: (r) => `${c.rate} ${rateText(r.responseRate, fmt)}`,
    },
    {
      id: 'promoters',
      header: c.promoters,
      numeric: true,
      mobile: 'meta',
      cell: (r) => fmt.number(r.promoters),
      mobileCell: (r) => `${c.promoters} ${fmt.number(r.promoters)}`,
    },
    {
      id: 'passives',
      header: c.passives,
      numeric: true,
      mobile: 'meta',
      cell: (r) => fmt.number(r.passives),
      mobileCell: (r) => `${c.passives} ${fmt.number(r.passives)}`,
    },
    {
      id: 'detractors',
      header: c.detractors,
      numeric: true,
      mobile: 'meta',
      cell: (r) => fmt.number(r.detractors),
      mobileCell: (r) => `${c.detractors} ${fmt.number(r.detractors)}`,
    },
    {
      id: 'nps',
      header: c.nps,
      numeric: true,
      mobile: 'trailing',
      cell: (r) => <span className={`font-semibold ${npsClass(r.nps)}`}>{npsText(r.nps)}</span>,
      mobileCell: (r) => `${c.nps} ${npsText(r.nps)}`,
    },
  ];
}

function Summary({ report, fmt }: { report: SatisfactionReport; fmt: RegionalFormat }) {
  const c = satisfactionCopy;
  const t = report.total;
  const how = (label: string) => report.definitions.find((d) => d.label === label)?.howItIsCalculated;
  const withHow = (label: string, value: React.ReactNode) => {
    const text = how(label);
    return (
      <span className="inline-flex items-center gap-1">
        {value}
        {text ? <HowCalculated column={label} text={text} /> : null}
      </span>
    );
  };
  const p = fmt.number(t.promoters);
  const n = fmt.number(t.passives);
  const d = fmt.number(t.detractors);
  return (
    <StatGroup as="h2" title={c.summaryTitle} className="grid-cols-2 lg:grid-cols-5">
      <Stat
        testId="satisfaction-nps"
        label={c.nps}
        value={withHow(c.nps, <span className={npsClass(t.nps)}>{npsText(t.nps)}</span>)}
      />
      <Stat
        testId="satisfaction-rate"
        label={c.responseRate}
        value={withHow(c.responseRate, rateText(t.responseRate, fmt))}
      />
      <Stat testId="satisfaction-sent" label={c.sent} value={fmt.number(t.sent)} />
      <Stat testId="satisfaction-answered" label={c.answered} value={fmt.number(t.answered)} />
      <Stat
        testId="satisfaction-split"
        className="col-span-2 lg:col-span-1"
        label={c.split}
        value={<span aria-label={c.splitLabel(p, n, d)}>{c.splitValue(p, n, d)}</span>}
      />
    </StatGroup>
  );
}

function Table<T extends Figures>({
  title,
  caption,
  label,
  rows,
  first,
  fmt,
  rowKey,
}: {
  title: string;
  caption?: string;
  label: string;
  rows: readonly T[];
  first: DataListColumn<T>;
  fmt: RegionalFormat;
  rowKey: (row: T) => string;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={title}>
      <div className="flex flex-col gap-0.5">
        <h2 className="t-label text-ink">{title}</h2>
        {caption ? <p className="t-caption max-w-[80ch]">{caption}</p> : null}
      </div>
      <DataList label={label} rows={rows} columns={[first, ...figureColumns<T>(fmt)]} getRowKey={rowKey} />
    </section>
  );
}

function Comments({ report, fmt }: { report: SatisfactionReport; fmt: RegionalFormat }) {
  const c = satisfactionCopy;
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-labelledby="satisfaction-comments">
      <div className="flex flex-col gap-0.5">
        <h2 id="satisfaction-comments" className="t-label text-ink">
          {c.commentsTitle}
        </h2>
        <p className="t-caption max-w-[80ch]">{c.commentsCaption(report.comments.length, report.commentsTotal)}</p>
      </div>
      {report.comments.length === 0 ? (
        <p className="text-sm text-muted">{c.commentsEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="satisfaction-comments">
          {report.comments.map((comment: Comment, i) => (
            <li
              key={`${comment.respondedOn}-${i}`}
              className="flex min-w-0 gap-3 rounded-xl border border-border bg-surface px-4 py-3"
            >
              <span
                aria-label={c.scoreLabel(comment.score)}
                className={`shrink-0 text-sm font-semibold tabular-nums ${comment.score <= 6 ? 'text-danger-text' : comment.score >= 9 ? 'text-success-text' : 'text-ink'}`}
              >
                {c.score(comment.score)}
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="whitespace-pre-line break-words text-sm text-ink">{comment.comment}</p>
                <p className="text-xs text-muted tabular-nums">
                  {c.commentMeta(fmt.civilDate(comment.respondedOn), comment.locationName, comment.providerName)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * «Satisfacción» (DX-171), pestaña de Reportes, solo ADMIN: NPS, tasa de
 * respuesta y promotores/pasivos/detractores del período (por el día del
 * envío en la zona de cada sede), por mes, por sede y por profesional, y los
 * comentarios sin el nombre del paciente. Período (hasta 366 días), sede y
 * profesional en la URL (`?periodo=`, `?desde=`, `?hasta=`, `?sede=`,
 * `?profesional=`). CSV con los mismos filtros.
 */
export function SatisfactionView({ token }: { token: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const zone = useSedeTimeZone(token);
  const timeZone = readyTimeZone(zone);
  const sedeFormat = useSedeFormat(token);
  const fmt = readyFormat(sedeFormat);
  const today = timeZone ? sedeToday(timeZone) : null;
  const ids = React.useId();
  const periodErrorId = `${ids}-period-error`;
  const c = satisfactionCopy;

  const presetParam = searchParams.get('periodo');
  const preset: PeriodPresetKey = isPreset(presetParam) ? presetParam : DEFAULT_PRESET;
  const fromParam = searchParams.get('desde');
  const toParam = searchParams.get('hasta');
  const locationId = searchParams.get('sede') ?? '';
  const providerId = searchParams.get('profesional') ?? '';
  const customPeriod =
    isCivilDate(fromParam) && isCivilDate(toParam)
      ? { from: fromParam, to: toParam }
      : today
        ? periodFor(DEFAULT_PRESET, today)
        : null;
  const period = preset === 'custom' ? customPeriod : today ? periodFor(preset, today) : null;
  const invalidPeriod = preset === 'custom' && period !== null && !isValidPeriod(period);

  const [data, setData] = useState<SatisfactionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const filters: SatisfactionFilters | null =
    period && !invalidPeriod
      ? { ...period, ...(locationId ? { locationId } : {}), ...(providerId ? { providerId } : {}) }
      : null;
  const filterKey = filters ? JSON.stringify(filters) : null;

  useEffect(() => {
    if (!token || !filterKey) return;
    const query = JSON.parse(filterKey) as SatisfactionFilters;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getSatisfactionReport(token, query);
        if (cancelled) return;
        setData(res);
        setLoadError(null);
        setForbidden(false);
      } catch (err) {
        if (cancelled) return;
        setForbidden(err instanceof ApiError && err.status === 403 && !query.locationId);
        setLoadError(apiErrorMessage(err, { fallback: c.loadError, byStatus: { 400: c.badRequest } }));
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, filterKey, reloadKey, c.loadError, c.badRequest]);

  /** Reescribe filtros en la URL sin navegar (conserva `?tab=`). */
  function setParams(values: Partial<Record<Param, string>>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(values)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function choosePreset(next: PeriodPresetKey) {
    if (next === 'custom' && period) setParams({ periodo: next, desde: period.from, hasta: period.to });
    else setParams({ periodo: next === DEFAULT_PRESET ? '' : next, desde: '', hasta: '' });
  }

  async function exportCsv() {
    if (!filterKey) return;
    setExporting(true);
    setNotice(null);
    try {
      const query = JSON.parse(filterKey) as SatisfactionFilters;
      const text = await downloadSatisfactionCsv(token, query);
      saveCsv(text, `satisfaccion-${query.from}-${query.to}.csv`, { bom: true });
      setNotice(c.exported);
    } catch (err) {
      notifyError(apiErrorMessage(err, { fallback: c.exportError }), { onRetry: () => void exportCsv() });
    } finally {
      setExporting(false);
    }
  }

  if (forbidden) {
    return (
      <EmptyState role="status" icon={<Lock aria-hidden />} title={c.forbiddenTitle} description={c.forbiddenHint} />
    );
  }

  const showLoading = !invalidPeriod && (loading || !filters) && !data;
  const refreshing = loading && Boolean(data);
  const ready = Boolean(data && fmt && !invalidPeriod && !showLoading && !loadError);
  const options = data?.options;
  const locationName = locationId ? options?.locations.find((l) => l.id === locationId)?.name : null;
  const providerName = providerId ? options?.providers.find((p) => p.id === providerId)?.name : null;
  const scopeText = [
    locationName ? c.scopeLocation(locationName) : c.scopeClinic,
    providerName ? c.scopeProfessional(providerName) : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p data-testid="satisfaction-scope" className="t-caption inline-flex items-center gap-1.5 text-muted">
        <Building2 aria-hidden className="size-4 shrink-0" />
        <span>{scopeText}</span>
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <FormField htmlFor={`${ids}-period`} label={c.period} className="sm:w-44">
            <NativeSelect
              id={`${ids}-period`}
              value={preset}
              onChange={(e) => choosePreset(e.target.value as PeriodPresetKey)}
            >
              {PERIOD_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {preset === 'custom' && period ? (
            <FormField htmlFor={`${ids}-dates`} label={c.dates} className="sm:w-72">
              <DateRangePicker
                id={`${ids}-dates`}
                value={period}
                onChange={(range) => {
                  if (range) setParams({ periodo: 'custom', desde: range.from, hasta: range.to });
                }}
                startLabel={c.from}
                endLabel={c.to}
                isInvalid={invalidPeriod}
                aria-describedby={invalidPeriod ? periodErrorId : undefined}
              />
            </FormField>
          ) : null}
          <FormField htmlFor={`${ids}-location`} label={c.location} className="min-w-0 sm:w-52">
            <NativeSelect
              id={`${ids}-location`}
              value={locationId}
              onChange={(e) => setParams({ sede: e.target.value })}
              disabled={!options}
            >
              <option value="">{c.locationAll}</option>
              {options?.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField htmlFor={`${ids}-professional`} label={c.professional} className="min-w-0 sm:w-52">
            <NativeSelect
              id={`${ids}-professional`}
              value={providerId}
              onChange={(e) => setParams({ profesional: e.target.value })}
              disabled={!options}
            >
              <option value="">{c.professionalAll}</option>
              {options?.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void exportCsv()}
          disabled={exporting || showLoading || invalidPeriod || Boolean(loadError) || !data || data.total.sent === 0}
          className="shrink-0 self-start max-sm:min-h-11 lg:self-auto"
          data-testid="satisfaction-export"
        >
          <Download aria-hidden />
          {exporting ? c.exporting : c.export}
        </Button>
      </div>

      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>

      {invalidPeriod ? <InlineError id={periodErrorId}>{c.badRequest}</InlineError> : null}

      {ready && data && fmt ? (
        <p className="text-sm text-muted tabular-nums">
          {c.periodLine(fmt.civilDate(data.period.from), fmt.civilDate(data.period.to))}
        </p>
      ) : null}

      {invalidPeriod ? null : (
        <AsyncSection
          loading={showLoading || sedeFormat.status === 'loading'}
          error={loadError ?? (sedeFormat.status === 'error' ? sedeFormat.message : null)}
          onRetry={() => (sedeFormat.status === 'error' ? sedeFormat.retry() : setReloadKey((k) => k + 1))}
          isEmpty={!data || data.total.answered === 0}
          emptyTitle={c.empty}
          emptyDescription={c.emptyHint}
          emptyIcon={<MessageSquareText aria-hidden />}
          skeleton={<TableSkeleton rows={4} />}
        >
          {data && fmt ? (
            <div className="flex min-w-0 flex-col gap-6" aria-busy={refreshing}>
              <Summary report={data} fmt={fmt} />
              <Table<MonthRow>
                title={c.monthsTitle}
                label={c.monthsLabel}
                rows={data.byMonth}
                fmt={fmt}
                rowKey={(r) => r.month}
                first={{
                  id: 'month',
                  header: c.columns.month,
                  mobile: 'primary',
                  cell: (r) => <span className="whitespace-nowrap first-letter:uppercase">{monthLabel(r.month)}</span>,
                  mobileCell: (r) => monthLabel(r.month),
                }}
              />
              {data.byLocation.length > 1 ? (
                <Table<LocationRow>
                  title={c.locationsTitle}
                  label={c.locationsLabel}
                  rows={data.byLocation}
                  fmt={fmt}
                  rowKey={(r) => r.locationId}
                  first={{ id: 'location', header: c.columns.location, mobile: 'primary', cell: (r) => r.locationName }}
                />
              ) : null}
              <Table<ProviderRow>
                title={c.providersTitle}
                caption={c.providersCaption}
                label={c.providersLabel}
                rows={data.byProvider}
                fmt={fmt}
                rowKey={(r) => r.providerId}
                first={{
                  id: 'professional',
                  header: c.columns.professional,
                  mobile: 'primary',
                  cell: (r) => r.providerName,
                }}
              />
              <Comments report={data} fmt={fmt} />
            </div>
          ) : null}
        </AsyncSection>
      )}
    </div>
  );
}
