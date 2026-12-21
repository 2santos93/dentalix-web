'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import {
  STERILIZATION_HREF,
  listAffected,
  loadNumberLabel,
  type AffectedList,
  type AffectedUse,
} from '@/lib/sterilization/sterilization-api';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Callout } from '@/components/ui/callout';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { StatusBadge } from '@/components/ui/status-badge';

export const affectedViewCopy = {
  title: 'Pacientes afectados',
  description:
    'Citas en las que se usaron paquetes de la carga con biológico positivo y de las cargas del mismo autoclave desde el último biológico negativo.',
  back: { href: STERILIZATION_HREF, label: 'Esterilización' },
  loadError: 'No pudimos cargar la lista de afectados.',
  window: (code: string, after: number | null, before: number | null) => {
    const since = after === null ? 'desde la primera carga' : `después de la carga ${after}`;
    const until = before === null ? 'hasta hoy' : `antes de la carga ${before}`;
    return `Carga ${code}: cargas del autoclave ${since} y ${until} (los dos últimos biológicos negativos quedan fuera).`;
  },
  counts: (patients: number, appointments: number) =>
    `${patients === 1 ? '1 paciente' : `${patients} pacientes`} · ${appointments === 1 ? '1 cita' : `${appointments} citas`}`,
  audited: 'Cada consulta de esta lista queda en la auditoría con tu nombre.',
  empty: 'Ningún paquete de estas cargas se usó en una cita',
  emptyHint: 'No hay pacientes que avisar.',
  tableLabel: 'Pacientes y citas afectados, por la fecha de la cita',
  colPatient: 'Paciente',
  colPhone: 'Teléfono',
  colAppointment: 'Cita',
  colPackage: 'Paquete',
  colStatus: 'Carga',
  archived: 'Archivado',
  openPatient: 'Abrir la ficha de ',
  packageOf: (code: string, description: string | null) => (description ? `${code} · ${description}` : code),
};
const copy = affectedViewCopy;

/**
 * DX-192: quién recibió paquetes de una carga con biológico positivo (y de las
 * cargas del mismo autoclave en su ventana). Solo ADMIN; la API audita la
 * lectura por paciente. Cada fila abre la ficha del paciente.
 */
export function AffectedView({ token, loadId }: { token: string; loadId: string }) {
  const [data, setData] = useState<AffectedList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const stamp = useSedeStamp(token, [data?.load.locationId]);

  useEffect(() => {
    let cancelled = false;
    listAffected(token, loadId)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // 409 LOAD_BI_NOT_POSITIVE y 404 traen su mensaje en español.
        setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, loadId, reloadKey]);

  const locationId = data?.load.locationId;
  const columns: DataListColumn<AffectedUse>[] = [
    {
      id: 'patient',
      header: copy.colPatient,
      mobile: 'primary',
      cell: (u) => (
        <span className="flex flex-wrap items-center gap-2">
          <span>
            <span className="sr-only">{copy.openPatient}</span>
            {u.patientName}
          </span>
          {u.patientArchived ? <Badge variant="neutral">{copy.archived}</Badge> : null}
        </span>
      ),
    },
    {
      id: 'phone',
      header: copy.colPhone,
      cell: (u) => (u.patientPhone ? <span className="tabular-nums">{u.patientPhone}</span> : null),
      mobileCell: (u) => u.patientPhone,
    },
    {
      id: 'appointment',
      header: copy.colAppointment,
      cellClassName: 'tabular-nums',
      cell: (u) => stamp.dateTime(u.appointmentStart, locationId),
      mobileCell: (u) => stamp.maybe.dateTime(u.appointmentStart, locationId),
    },
    {
      id: 'package',
      header: copy.colPackage,
      cell: (u) => (
        <span className="flex min-w-0 flex-col">
          <span className="t-id">{copy.packageOf(u.code, u.packageDescription)}</span>
          <span className="t-caption text-muted">{loadNumberLabel(u.loadNumber)}</span>
        </span>
      ),
      mobileCell: (u) => copy.packageOf(u.code, u.packageDescription),
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (u) => <StatusBadge kind="sterilizationBi" status={u.loadBiologicalResult} />,
    },
  ];

  return (
    <div className="flex flex-col">
      <PageHeader title={copy.title} description={copy.description} back={copy.back} />
      <div className="flex flex-col gap-3">
        {data ? (
          <Callout
            tone="danger"
            title={copy.window(data.load.code, data.window.afterLoadNumber, data.window.beforeLoadNumber)}
          >
            {`${copy.counts(data.patientsCount, data.appointmentsCount)}. ${copy.audited}`}
          </Callout>
        ) : null}
        <SedeStampNote stamp={stamp} />
        <AsyncSection
          loading={data === null && !error}
          error={error}
          onRetry={() => {
            setError(null);
            setReloadKey((k) => k + 1);
          }}
          isEmpty={(data?.items ?? []).length === 0}
          emptyTitle={copy.empty}
          emptyDescription={copy.emptyHint}
          emptyIcon={<Users aria-hidden />}
          skeleton={<TableSkeleton rows={4} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={data?.items ?? []}
            columns={columns}
            getRowKey={(u) => u.id}
            getRowHref={(u) => `/patients/${encodeURIComponent(u.patientId)}?tab=clinical-history`}
            getRowLabel={(u) => u.patientName}
          />
        </AsyncSection>
      </div>
    </div>
  );
}
