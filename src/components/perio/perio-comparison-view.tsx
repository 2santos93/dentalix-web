'use client';
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, GitCompareArrows } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  comparePerioExams,
  perioErrorMessage,
  type PerioComparison,
  type PerioComparisonSite,
  type PerioExamSummary,
} from '@/lib/perio/perio-api';
import {
  MAX_COMPARE,
  comparisonSiteLabel,
  countSites,
  defaultSelection,
  deltaTone,
  evolutionPoints,
  filterSites,
  finalExams,
  formatDelta,
  selectionIsValid,
  toggleSelection,
  type SiteFilter,
} from '@/lib/perio/perio-comparison';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import { readyFormat, type SedeFormatState } from '@/lib/locations/use-sede-format';
import { perioPercent } from '@/lib/perio/perio-percent';
import { AsyncSection } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollFrame } from '@/components/ui/scroll-frame';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Skeleton } from '@/components/ui/skeleton';
import { PerioEvolutionChart } from './perio-evolution-chart';

export const comparisonCopy = {
  back: 'Volver al histórico',
  heading: 'Comparar exámenes',
  support: 'Sondaje (PD) y nivel de inserción (NIC) por sitio entre 2 y 4 exámenes finalizados.',
  pickLegend: `Exámenes a comparar (de 2 a ${MAX_COMPARE})`,
  pickMore: 'Elige al menos dos exámenes finalizados.',
  pickMax: `Como mucho ${MAX_COMPARE}: quita uno para elegir otro.`,
  examOption: (date: string, provider: string) => `${date} · ${provider}`,
  loading: 'Cargando la comparación',
  loadError: 'No pudimos cargar la comparación.',
  summary: (worse: number, better: number, mm: number) =>
    `${worse} ${worse === 1 ? 'sitio empeora' : 'sitios empeoran'} y ${better} ${better === 1 ? 'mejora' : 'mejoran'} ${mm} mm o más entre el primero y el último.`,
  indicesLabel: 'Índices de cada examen',
  colIndex: 'Índice',
  bop: 'Sangrado (BOP)',
  alert: (mm: number) => `Sitios ≥ ${mm} mm`,
  severe: (mm: number) => `Sitios ≥ ${mm} mm`,
  sitesLabel: 'Sondaje y NIC por sitio',
  filterLabel: 'Sitios a mostrar',
  filterAll: 'Todos',
  filterWorse: 'Empeoran',
  filterBetter: 'Mejoran',
  colSite: 'Sitio',
  pd: 'PD',
  nic: 'NIC',
  deltaPd: 'Δ PD',
  deltaNic: 'Δ NIC',
  colChange: 'Cambio',
  worse: 'Empeora',
  better: 'Mejora',
  skipped: 'Omitido',
  noneWorse: (mm: number) => `Ningún sitio empeora ${mm} mm o más.`,
  noneBetter: (mm: number) => `Ningún sitio mejora ${mm} mm o más.`,
  noSites: 'Los exámenes elegidos no tienen medidas.',
  deltaHint: 'Δ = último − primero. Positivo: empeora. Se resalta un cambio de 2 mm o más en PD o NIC.',
};
const copy = comparisonCopy;

interface PerioComparisonViewProps {
  token: string;
  patientId: string;
  /** El histórico tal como llega (más reciente primero). */
  exams: readonly PerioExamSummary[];
  stamp: SedePainters;
  sedeFormat: SedeFormatState;
  onBack: () => void;
}

/**
 * Comparación de 2 a 4 exámenes FINAL (DX-066): selector, evolución de los
 * índices (gráfico + tabla) y PD/NIC por sitio con su Δ, con los
 * empeoramientos de ≥ 2 mm resaltados (también con texto, no solo color).
 */
export function PerioComparisonView({ token, patientId, exams, stamp, sedeFormat, onBack }: PerioComparisonViewProps) {
  const finals = useMemo(() => finalExams(exams), [exams]);
  const [selected, setSelected] = useState<string[]>(() => defaultSelection(exams));
  const [data, setData] = useState<PerioComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState<SiteFilter>('all');
  const fmt = readyFormat(sedeFormat);
  const pct = (n: number) => perioPercent(n, fmt);
  const valid = selectionIsValid(selected);
  const selectionKey = [...selected].sort().join(',');

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await comparePerioExams(token, patientId, selectionKey.split(','));
        if (cancelled) return;
        setData(res);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(perioErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, patientId, selectionKey, valid, reloadKey]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft aria-hidden />
          {copy.back}
        </Button>
      </div>
      <div>
        <h2 className="text-lg font-semibold text-ink">{copy.heading}</h2>
        <p className="max-w-[68ch] text-sm text-muted">{copy.support}</p>
      </div>

      <fieldset className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
        <legend className="px-1 text-sm font-semibold text-ink">{copy.pickLegend}</legend>
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {finals.map((exam) => {
            const checked = selected.includes(exam.id);
            return (
              <Checkbox
                key={exam.id}
                label={copy.examOption(stamp.civilDate(exam.examDate), exam.providerName)}
                checked={checked}
                disabled={!checked && selected.length >= MAX_COMPARE}
                onChange={() => setSelected((s) => toggleSelection(s, exam.id))}
              />
            );
          })}
        </div>
        <p className="text-xs text-muted" aria-live="polite">
          {selected.length < 2 ? copy.pickMore : selected.length >= MAX_COMPARE ? copy.pickMax : ''}
        </p>
      </fieldset>

      {valid ? (
        <AsyncSection
          loading={loading && data === null}
          error={error}
          onRetry={() => {
            setError(null);
            setReloadKey((k) => k + 1);
          }}
          skeleton={
            <div role="status" aria-label={copy.loading} className="flex flex-col gap-3">
              <Skeleton className="h-48 w-full" />
              <Skeleton className="h-72 w-full" />
            </div>
          }
        >
          {data ? (
            <div className={cn('flex flex-col gap-4 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
              <ComparisonBody data={data} stamp={stamp} pct={pct} filter={filter} onFilter={setFilter} />
            </div>
          ) : null}
        </AsyncSection>
      ) : null}
    </div>
  );
}

function ComparisonBody({
  data,
  stamp,
  pct,
  filter,
  onFilter,
}: {
  data: PerioComparison;
  stamp: SedePainters;
  pct: (n: number) => string;
  filter: SiteFilter;
  onFilter: (f: SiteFilter) => void;
}) {
  const { pdAlertMm, pdSevereMm } = data.thresholds;
  const counts = countSites(data.sites);
  const rows = filterSites(data.sites, filter);
  const date = (iso: string) => stamp.civilDate(iso);

  return (
    <>
      <p role="status" className="text-sm font-medium text-ink">
        {copy.summary(counts.worsened, counts.improved, data.worseningMm)}
      </p>

      <PerioEvolutionChart
        points={evolutionPoints(data)}
        alertMm={pdAlertMm}
        severeMm={pdSevereMm}
        formatDate={date}
        formatPercent={pct}
      />

      <ScrollFrame label={copy.indicesLabel} className="rounded-lg border border-border bg-surface">
        <table aria-label={copy.indicesLabel} className="w-full border-collapse text-sm text-ink">
          <thead>
            <tr className="border-b border-border bg-surface-sunken">
              <th scope="col" className="sticky left-0 bg-surface-sunken px-3 py-2 text-left font-medium text-muted">
                {copy.colIndex}
              </th>
              {data.exams.map((e) => (
                <th key={e.id} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap text-muted tabular-nums">
                  {date(e.examDate)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              { key: 'bop', label: copy.bop, value: (i: (typeof data.exams)[number]['indices']) => pct(i.bopPercent) },
              { key: 'alert', label: `${copy.alert(pdAlertMm)} (alerta)`, value: (i: (typeof data.exams)[number]['indices']) => String(i.sitesAlertOrMore) },
              { key: 'severe', label: `${copy.severe(pdSevereMm)} (severo)`, value: (i: (typeof data.exams)[number]['indices']) => String(i.sitesSevereOrMore) },
            ].map((row) => (
              <tr key={row.key} className="border-b border-border-subtle last:border-0">
                <th scope="row" className="sticky left-0 bg-surface px-3 py-2 text-left font-normal whitespace-nowrap">
                  {row.label}
                </th>
                {data.exams.map((e) => (
                  <td key={e.id} className="px-3 py-2 text-right tabular-nums">
                    {row.value(e.indices)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollFrame>

      <section aria-label={copy.sitesLabel} className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-sm font-semibold text-ink">{copy.sitesLabel}</h3>
          <SegmentedControl
            aria-label={copy.filterLabel}
            value={filter}
            onValueChange={onFilter}
            size="sm"
            options={[
              { value: 'all', label: `${copy.filterAll} (${data.sites.length})` },
              { value: 'worsened', label: `${copy.filterWorse} (${counts.worsened})` },
              { value: 'improved', label: `${copy.filterBetter} (${counts.improved})` },
            ]}
          />
        </div>
        <p className="text-xs text-muted">{copy.deltaHint}</p>
        {rows.length === 0 ? (
          <EmptyState
            role="status"
            icon={<GitCompareArrows aria-hidden />}
            title={
              data.sites.length === 0
                ? copy.noSites
                : filter === 'worsened'
                  ? copy.noneWorse(data.worseningMm)
                  : copy.noneBetter(data.worseningMm)
            }
          />
        ) : (
          <SitesTable data={data} rows={rows} date={date} />
        )}
      </section>
    </>
  );
}

function SitesTable({
  data,
  rows,
  date,
}: {
  data: PerioComparison;
  rows: readonly PerioComparisonSite[];
  date: (iso: string) => string;
}) {
  const cell = 'px-2 py-2 text-right tabular-nums';
  return (
    <ScrollFrame label={comparisonCopy.sitesLabel} className="rounded-lg border border-border bg-surface">
      <table aria-label={comparisonCopy.sitesLabel} className="w-full border-collapse text-sm text-ink">
        <thead>
          <tr className="bg-surface-sunken">
            <th scope="col" rowSpan={2} className="sticky left-0 bg-surface-sunken px-3 py-2 text-left font-medium text-muted">
              {copy.colSite}
            </th>
            {data.exams.map((e) => (
              <th key={e.id} scope="colgroup" colSpan={2} className="border-l border-border-subtle px-2 pt-2 text-center font-medium whitespace-nowrap text-muted tabular-nums">
                {date(e.examDate)}
              </th>
            ))}
            <th scope="col" rowSpan={2} className="border-l border-border-subtle px-2 py-2 text-right font-medium text-muted">
              {copy.deltaPd}
            </th>
            <th scope="col" rowSpan={2} className="px-2 py-2 text-right font-medium text-muted">
              {copy.deltaNic}
            </th>
            <th scope="col" rowSpan={2} className="px-3 py-2 text-left font-medium text-muted">
              {copy.colChange}
            </th>
          </tr>
          <tr className="border-b border-border bg-surface-sunken">
            {data.exams.map((e) => (
              <React.Fragment key={e.id}>
                <th scope="col" className="border-l border-border-subtle px-2 pb-2 text-right text-xs font-medium text-muted">
                  {copy.pd}
                </th>
                <th scope="col" className="px-2 pb-2 text-right text-xs font-medium text-muted">
                  {copy.nic}
                </th>
              </React.Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((site) => {
            const label = comparisonSiteLabel(site);
            const pdTone = deltaTone(site.deltaProbingMm, data.worseningMm);
            const nicTone = deltaTone(site.deltaCalMm, data.worseningMm);
            return (
              <tr
                key={`${site.toothFdi}-${site.site}`}
                data-worsened={site.worsened || undefined}
                data-improved={site.improved || undefined}
                className={cn(
                  'border-b border-border-subtle last:border-0',
                  site.worsened && 'bg-danger-subtle',
                  !site.worsened && site.improved && 'bg-success-subtle',
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    'sticky left-0 px-3 py-2 text-left font-medium whitespace-nowrap tabular-nums',
                    site.worsened ? 'bg-danger-subtle' : site.improved ? 'bg-success-subtle' : 'bg-surface',
                  )}
                >
                  {label}
                </th>
                {site.values.map((v, i) =>
                  v.skipped ? (
                    <td key={data.exams[i].id} colSpan={2} className="border-l border-border-subtle px-2 py-2 text-center text-xs text-muted">
                      {copy.skipped}
                    </td>
                  ) : (
                    <React.Fragment key={data.exams[i].id}>
                      <td className={cn(cell, 'border-l border-border-subtle')}>
                        {v.probingMm ?? ''}
                        {v.deltaProbingMm ? (
                          <span className="ml-1 text-[11px] text-muted">({formatDelta(v.deltaProbingMm)})</span>
                        ) : null}
                      </td>
                      <td className={cell}>{v.calMm ?? ''}</td>
                    </React.Fragment>
                  ),
                )}
                <td
                  className={cn(
                    cell,
                    'border-l border-border-subtle',
                    pdTone === 'worse' && 'font-semibold text-danger-text',
                    pdTone === 'better' && 'font-semibold text-success-text',
                  )}
                >
                  {formatDelta(site.deltaProbingMm)}
                </td>
                <td
                  className={cn(
                    cell,
                    nicTone === 'worse' && 'font-semibold text-danger-text',
                    nicTone === 'better' && 'font-semibold text-success-text',
                  )}
                >
                  {formatDelta(site.deltaCalMm)}
                </td>
                <td className="px-3 py-2 text-left text-xs font-medium whitespace-nowrap">
                  {site.worsened ? (
                    <span className="text-danger-text">{copy.worse}</span>
                  ) : site.improved ? (
                    <span className="text-success-text">{copy.better}</span>
                  ) : null}
                  {site.worsened && site.improved ? <span className="text-success-text"> / {copy.better}</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollFrame>
  );
}
