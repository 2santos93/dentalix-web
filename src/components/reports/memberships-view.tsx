'use client';
import { useEffect, useId, useState } from 'react';
import { IdCard, Download } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { saveCsv } from '@/lib/files/save-csv';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import {
  downloadMembershipReportCsv,
  getMembershipReport,
  type MembershipReport,
  type MembershipReportRow,
} from '@/lib/memberships/memberships-api';
import { monthOf, monthOptions } from '@/lib/reports/recovered-slots-api';
import { notifyError } from '@/components/errors/notify';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { AsyncSection } from '@/components/shared/async-section';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { NativeSelect } from '@/components/ui/native-select';

export const membershipsReportCopy = {
  scope: 'Pacientes con un plan de la clínica, por la sede donde se dieron de alta',
  month: 'Mes',
  export: 'Exportar CSV',
  exporting: 'Exportando…',
  exported: 'Informe exportado.',
  exportError: 'No pudimos exportar el informe.',
  table: 'Socios por sede y moneda',
  location: 'Sede',
  active: 'Socios',
  pastDue: 'En mora',
  joined: 'Altas',
  left: 'Bajas',
  recurring: 'Ingreso al mes',
  how: 'Socios: al cierre del mes, o hoy si es el mes en curso. En mora: los que lo están ahora. Ingreso al mes: la suma de sus cuotas; de las anuales, la doceava parte. Es lo contratado, no lo cobrado.',
  phoneActive: (n: number, text: string) => (n === 1 ? '1 socio' : `${text} socios`),
  phonePastDue: (n: string) => `${n} en mora`,
  phoneMoves: (joined: string, left: string) => `Altas ${joined} · Bajas ${left}`,
  loadError: 'No pudimos cargar los socios.',
  empty: 'Sin socios en este mes',
  emptyHint: 'Los planes se crean en Ajustes › Planes de la clínica, y el alta se da en la ficha del paciente.',
};
const copy = membershipsReportCopy;

function columnsFor(fmt: RegionalFormat): DataListColumn<MembershipReportRow>[] {
  return [
    { id: 'location', header: copy.location, mobile: 'primary', cell: (r) => r.locationName },
    {
      id: 'active',
      header: copy.active,
      numeric: true,
      cell: (r) => fmt.number(r.active),
      mobileCell: (r) => copy.phoneActive(r.active, fmt.number(r.active)),
    },
    {
      id: 'pastDue',
      header: copy.pastDue,
      numeric: true,
      cell: (r) => fmt.number(r.pastDue),
      mobileCell: (r) => (r.pastDue > 0 ? copy.phonePastDue(fmt.number(r.pastDue)) : null),
    },
    {
      id: 'joined',
      header: copy.joined,
      numeric: true,
      cell: (r) => fmt.number(r.joined),
      mobileCell: (r) => copy.phoneMoves(fmt.number(r.joined), fmt.number(r.left)),
    },
    { id: 'left', header: copy.left, numeric: true, mobile: 'hidden', cell: (r) => fmt.number(r.left) },
    {
      id: 'recurring',
      header: copy.recurring,
      numeric: true,
      mobile: 'trailing',
      cell: (r) => moneyWithCode(r.monthlyRecurring, r.currency, fmt),
    },
  ];
}

/** «Socios» (DX-206): activos, en mora, altas, bajas e ingreso recurrente. Solo ADMIN. */
export function MembershipsView({ token }: { token: string }) {
  const id = useId();
  const zone = readyTimeZone(useSedeTimeZone(token));
  const sedeFormat = useSedeFormat(token);
  const fmt = readyFormat(sedeFormat);
  const today = zone ? sedeToday(zone) : null;
  const [chosen, setChosen] = useState<string | null>(null);
  const [result, setResult] = useState<{ month: string; data: MembershipReport | null; error: string | null } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const month = chosen ?? (today ? monthOf(today) : null);

  useEffect(() => {
    if (!month) return;
    let cancelled = false;
    getMembershipReport(token, month)
      .then((data) => {
        if (!cancelled) setResult({ month, data, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setResult({ month, data: null, error: apiErrorMessage(err, copy.loadError) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, month, reloadKey]);

  async function exportCsv() {
    if (!month) return;
    setExporting(true);
    setNotice('');
    try {
      saveCsv(await downloadMembershipReportCsv(token, month), `socios-${month}.csv`);
      setNotice(copy.exported);
    } catch {
      notifyError(copy.exportError, { onRetry: () => void exportCsv() });
    } finally {
      setExporting(false);
    }
  }

  if (sedeFormat.status === 'error') {
    return <SedeConfigError kind="locale" onRetry={sedeFormat.retry} />;
  }
  // Al cambiar de mes, la tabla anterior no se queda bajo el mes nuevo.
  const shown = result?.month === month ? result : null;
  const rows = shown?.data?.rows ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>
      <p className="t-caption">{copy.scope}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <FormField htmlFor={`${id}-month`} label={copy.month} className="sm:w-56">
          <NativeSelect id={`${id}-month`} value={month ?? ''} disabled={!today} onChange={(e) => setChosen(e.target.value)}>
            {(today ? monthOptions(today) : []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <Button type="button" variant="secondary" disabled={exporting || rows.length === 0} onClick={() => void exportCsv()}>
          <Download aria-hidden /> {exporting ? copy.exporting : copy.export}
        </Button>
      </div>
      <AsyncSection
        loading={shown === null || fmt === null}
        error={shown?.error ?? null}
        onRetry={() => {
          setResult(null);
          setReloadKey((k) => k + 1);
        }}
        isEmpty={rows.length === 0}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<IdCard aria-hidden />}
      >
        {fmt ? (
          <DataList
            label={copy.table}
            rows={rows}
            columns={columnsFor(fmt)}
            getRowKey={(r) => `${r.locationId}-${r.currency}`}
          />
        ) : null}
      </AsyncSection>
      <p className="max-w-[80ch] text-sm text-muted">{copy.how}</p>
    </div>
  );
}
