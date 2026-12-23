'use client';
import * as React from 'react';
import { useEffect, useId, useState } from 'react';
import { HandCoins, Pencil } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import type { AcquisitionFilters } from '@/lib/reports/acquisition-api';
import {
  getAcquisitionReturn,
  type AcquisitionReturn,
  type AcquisitionReturnRow,
} from '@/lib/reports/acquisition-return-api';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { CurrencySelect } from '@/components/shared/currency-select';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { AcquisitionSpendModal } from './acquisition-spend-modal';
import { HowCalculated } from './how-calculated';
import { Stat, StatGroup } from './stat-group';

export const acquisitionReturnCopy = {
  title: 'Inversión y retorno',
  formula:
    'Coste por paciente = invertido ÷ pacientes nuevos. Retorno = cobrado a esos pacientes en el período ÷ invertido.',
  currency: 'Ver en',
  edit: 'Anotar inversión',
  saved: 'Inversión guardada.',
  summaryTitle: 'Total de las fuentes con inversión',
  tableLabel: 'Inversión y retorno por fuente',
  invested: 'Invertido',
  cost: 'Coste por paciente nuevo',
  ratio: 'Retorno',
  ratioHint: (value: string) => `${value} cobrado por cada 1 invertido`,
  none: '—',
  withoutRate: 'Falta una tasa',
  columns: {
    source: 'Fuente',
    invested: 'Invertido',
    leads: 'Prospectos',
    newPatients: 'Pacientes nuevos',
    cost: 'Coste por paciente',
    collected: 'Cobrado',
    ratio: 'Retorno',
  },
  how: {
    invested:
      'La inversión anotada de cada mes que toca el período, entera. En otra moneda se convierte con la última tasa guardada de ese mes.',
    leads:
      'Prospectos registrados en el período cuyo canal corresponde a la fuente. Los de WhatsApp, teléfono y web no dicen de dónde vienen: cuentan en «Sin dato».',
    collected:
      'Abonos no anulados del período de los pacientes nuevos de la fuente. En otra moneda se convierten con la tasa del abono o la guardada de su día.',
    ratio: 'Cobrado ÷ invertido. Con 1 se recupera lo invertido; por debajo de 1 todavía no.',
  },
  partialMonths:
    'El período no son meses completos: la inversión cuenta entera la de cada mes, así que cubre más días que los pacientes y los cobros.',
  clinicWide:
    'También hay inversión anotada para toda la clínica en estos meses. No se reparte entre sedes: la ves con «Todas tus sedes».',
  missingRate:
    'Falta la tasa de algún importe en otra moneda: no está sumado, y donde falta no se calcula el coste o el retorno.',
  empty: 'Sin inversión anotada en estos meses',
  emptyHint: 'Anota lo que gastas en cada fuente y verás cuánto te cuesta cada paciente nuevo y cuánto recuperas.',
  loadError: 'No pudimos cargar la inversión y su retorno.',
};

interface AcquisitionReturnSectionProps {
  token: string;
  /** El período y la sede del informe. */
  filters: AcquisitionFilters;
  locations: readonly { id: string; name: string; isActive: boolean }[];
  /** Hoy en la sede (AAAA-MM-DD). */
  today: string;
  fmt: RegionalFormat;
}

/**
 * Lo invertido en cada fuente y lo que trajo (DX-557): debajo de «Captación»,
 * solo para ADMIN. Su propia carga: si falla, el resto del informe sigue ahí.
 */
export function AcquisitionReturnSection({ token, filters, locations, today, fmt }: AcquisitionReturnSectionProps) {
  const c = acquisitionReturnCopy;
  const id = useId();
  const [currency, setCurrency] = useState('');
  const [data, setData] = useState<AcquisitionReturn | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getAcquisitionReturn(
          token,
          JSON.parse(filterKey) as AcquisitionFilters,
          currency || undefined,
        );
        if (cancelled) return;
        setData(res);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) setLoadError(apiErrorMessage(err, c.loadError));
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, filterKey, currency, reloadKey, c.loadError]);

  const totals = data?.totals;
  const money = (amount: number | null) =>
    amount === null || !data ? c.none : moneyWithCode(amount, data.currency, fmt);
  const ratio = (value: number | null) => (value === null ? c.none : fmt.number(value, { min: 2, max: 2 }));
  const missing = <span className="block text-xs font-normal text-warning-text">{c.withoutRate}</span>;
  const header = (label: string, text: string) => (
    <span className="inline-flex items-center justify-end gap-0.5">
      {label}
      <HowCalculated column={label} text={text} />
    </span>
  );

  const columns: DataListColumn<AcquisitionReturnRow>[] = [
    {
      id: 'source',
      header: c.columns.source,
      mobile: 'primary',
      cell: (r) => <span className={r.sourceId === null ? 'text-muted' : 'text-ink'}>{r.name}</span>,
    },
    {
      id: 'invested',
      header: header(c.columns.invested, c.how.invested),
      numeric: true,
      mobile: 'trailing',
      cell: (r) =>
        r.invested === null && !r.spendWithoutRate ? (
          c.none
        ) : (
          <span className="whitespace-nowrap">
            {money(r.invested)}
            {r.spendWithoutRate ? missing : null}
          </span>
        ),
    },
    {
      id: 'leads',
      header: header(c.columns.leads, c.how.leads),
      numeric: true,
      cell: (r) => fmt.number(r.leads),
      mobileCell: (r) => `${c.columns.leads}: ${fmt.number(r.leads)}`,
    },
    {
      id: 'newPatients',
      header: c.columns.newPatients,
      numeric: true,
      cell: (r) => fmt.number(r.newPatients),
      mobileCell: (r) => `${c.columns.newPatients}: ${fmt.number(r.newPatients)}`,
    },
    {
      id: 'cost',
      header: c.columns.cost,
      numeric: true,
      cell: (r) =>
        r.costPerNewPatient === null ? c.none : <span className="whitespace-nowrap">{money(r.costPerNewPatient)}</span>,
      mobileCell: (r) => `${c.columns.cost}: ${money(r.costPerNewPatient)}`,
    },
    {
      id: 'collected',
      header: header(c.columns.collected, c.how.collected),
      numeric: true,
      cell: (r) => (
        <span className="whitespace-nowrap">
          {money(r.collected)}
          {r.collectedWithoutRate ? missing : null}
        </span>
      ),
      mobileCell: (r) => (
        <>
          {`${c.columns.collected}: ${money(r.collected)}`}
          {r.collectedWithoutRate ? missing : null}
        </>
      ),
    },
    {
      id: 'ratio',
      header: header(c.columns.ratio, c.how.ratio),
      numeric: true,
      cell: (r) => ratio(r.returnRatio),
      mobileCell: (r) => `${c.columns.ratio}: ${ratio(r.returnRatio)}`,
    },
  ];

  const editButton = (
    <Button type="button" variant="secondary" className="shrink-0 max-sm:min-h-11" onClick={() => setEditing(true)}>
      <Pencil aria-hidden />
      {c.edit}
    </Button>
  );
  const isEmpty = Boolean(totals && totals.invested === null && !totals.spendWithoutRate);

  return (
    <section className="mt-3 flex min-w-0 flex-col gap-3" aria-labelledby={`${id}-title`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={`${id}-title`} className="t-label text-ink">
            {c.title}
          </h2>
          <p className="t-caption max-w-[80ch]">{c.formula}</p>
        </div>
        {!totals || isEmpty ? null : (
          <div className="flex flex-wrap items-end gap-3">
            <FormField htmlFor={`${id}-currency`} label={c.currency} className="w-56">
              <CurrencySelect
                id={`${id}-currency`}
                token={token}
                value={currency || (data?.currency ?? '')}
                onChange={setCurrency}
              />
            </FormField>
            {editButton}
          </div>
        )}
      </div>

      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>

      {data && !loading && !loadError ? (
        <>
          {data.clinicWideExcluded ? <Callout>{c.clinicWide}</Callout> : null}
          {!isEmpty && !data.wholeMonths ? <Callout>{c.partialMonths}</Callout> : null}
          {data.totals.spendWithoutRate || data.totals.collectedWithoutRate ? (
            <Callout tone="warning">{c.missingRate}</Callout>
          ) : null}
        </>
      ) : null}

      <AsyncSection
        loading={loading}
        error={loadError}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={isEmpty}
        emptyTitle={c.empty}
        emptyDescription={c.emptyHint}
        emptyIcon={<HandCoins aria-hidden />}
        emptyAction={editButton}
        skeleton={<TableSkeleton rows={4} />}
      >
        {data && totals ? (
          <div className="flex min-w-0 flex-col gap-4">
            <StatGroup as="h3" title={c.summaryTitle} className="grid-cols-1 sm:grid-cols-3">
              <Stat testId="acquisition-invested" label={c.invested} value={money(totals.invested)} />
              <Stat testId="acquisition-cost" label={c.cost} value={money(totals.costPerNewPatient)} />
              <Stat
                testId="acquisition-ratio"
                label={c.ratio}
                value={ratio(totals.returnRatio)}
                hint={totals.returnRatio === null ? undefined : c.ratioHint(money(totals.returnRatio))}
              />
            </StatGroup>
            <DataList label={c.tableLabel} rows={data.rows} columns={columns} getRowKey={(r) => r.sourceId ?? 'none'} />
          </div>
        ) : null}
      </AsyncSection>

      {editing ? (
        <AcquisitionSpendModal
          open
          onOpenChange={setEditing}
          token={token}
          initialMonth={filters.to.slice(0, 7)}
          initialLocationId={filters.locationId}
          locations={locations}
          today={today}
          fmt={fmt}
          onSaved={() => {
            setEditing(false);
            setNotice(c.saved);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : null}
    </section>
  );
}
