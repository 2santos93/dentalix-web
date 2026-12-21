'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileDown, FileSpreadsheet, Plus, Settings2, ShieldCheck } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getTokenRole } from '@/lib/auth/token-role';
import { saveBlob } from '@/lib/files/save-blob';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import {
  STERILIZATION_SETTINGS_HREF,
  canManageSterilization,
  exportLoads,
  listLoads,
  listSterilizers,
  type BiWarning,
  type ExportFormat,
  type SterilizationLoad,
  type SterilizationLoadPage,
  type SterilizationLoadStatus,
  type Sterilizer,
} from '@/lib/sterilization/sterilization-api';
import { statusLabel } from '@/lib/status/tones';
import { addCivilDays } from '@/lib/time/wall-clock';
import { FieldError } from '@/components/errors/field-error';
import { notifyError, notifySuccess } from '@/components/errors/notify';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { Disclosure } from '@/components/shared/disclosure';
import { ResultCount } from '@/components/shared/list-toolbar';
import { PageHeader } from '@/components/shared/page-header';
import { Pagination } from '@/components/shared/pagination';
import { Button, buttonVariants } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { DataList, DATA_LIST_PHONE_QUERY, type DataListColumn } from '@/components/ui/data-list';
import { DateRangePicker } from '@/components/ui/date-picker';
import { NativeSelect } from '@/components/ui/native-select';
import { StatusBadge } from '@/components/ui/status-badge';
import { LoadDetailDialog } from './load-detail-dialog';
import { LoadFormModal } from './load-form-modal';

export const sterilizationViewCopy = {
  title: 'Esterilización',
  description:
    'El libro de cada autoclave de la sede: cargas, controles, indicador biológico y liberación. Exportable para una inspección.',
  back: { href: '/inventory', label: 'Inventario' },
  filters: 'Filtros',
  activeFilters: (n: number) => (n === 1 ? '1 activo' : `${n} activos`),
  location: 'Sede',
  locationsError: 'Sedes sin cargar',
  period: 'Período',
  from: 'Desde',
  to: 'Hasta',
  sterilizer: 'Autoclave',
  sterilizerAll: 'Todos los autoclaves',
  sterilizersError: 'Autoclaves sin cargar',
  status: 'Estado',
  statusAll: 'Todos los estados',
  newLoad: 'Nueva carga',
  exportCsv: 'Exportar CSV',
  exportPdf: 'Exportar PDF',
  exporting: 'Exportando…',
  exported: (name: string) => `Descargado: ${name}`,
  exportError: 'No pudimos exportar el libro.',
  exportName: (from: string, to: string, format: ExportFormat) => `libro-esterilizacion-${from}-${to}.${format}`,
  manage: 'Autoclaves y frecuencia',
  loadError: 'No pudimos cargar el libro de esterilización.',
  empty: 'Aún no hay cargas registradas',
  emptyFiltered: 'Ninguna carga con estos filtros',
  emptyHint: 'Cada ciclo del autoclave se anota aquí, con sus controles y su liberación.',
  registerFirst: 'Registrar la primera',
  noLocations: 'La clínica no tiene sedes activas.',
  tableLabel: 'Libro de esterilización de la sede, lo más reciente primero',
  colCode: 'Etiqueta',
  colStarted: 'Ciclo',
  colSterilizer: 'Autoclave',
  colPackages: 'Paquetes',
  colBi: 'Biológico',
  colStatus: 'Estado',
  implants: 'Implantables',
  packagesMeta: (n: number) => (n === 1 ? '1 paquete' : `${n} paquetes`),
  openLoad: 'Abrir la carga ',
  countNoun: 'carga',
  countNounPlural: 'cargas',
  biOverdue: (w: BiWarning) =>
    w.daysWithoutNegative === null
      ? `${w.locationName}: sin indicador biológico negativo registrado (la clínica pide uno cada ${w.maxDays} días como mínimo).`
      : `${w.locationName}: ${w.daysWithoutNegative} días sin un indicador biológico negativo (la clínica pide uno cada ${w.maxDays} días como mínimo).`,
  biOverdueTitle: 'Toca un indicador biológico',
};
const copy = sterilizationViewCopy;
const PAGE_SIZE = 25;
const STATUSES: readonly SterilizationLoadStatus[] = ['QUARANTINE', 'RELEASED', 'REJECTED'];
/** Período por defecto: los últimos 30 días de la sede. */
const DEFAULT_DAYS = 30;

/**
 * Inventario › Esterilización (DX-192): el libro de la sede (la activa o, con
 * «Todas las sedes», la elegida aquí), con filtros de período, autoclave y
 * estado; «Nueva carga» (pensada para el móvil junto al autoclave), la carga
 * con sus acciones, el aviso de frecuencia del biológico y la exportación del
 * período en CSV y PDF. Recepción no llega aquí (la API le da 403).
 */
export function SterilizationView({ token }: { token: string }) {
  const role = getTokenRole(token);
  const isAdmin = canManageSterilization(role);
  const isPhone = useMediaQuery(DATA_LIST_PHONE_QUERY);
  const locationsState = useLocationsState(token);
  const [chosenLocationId, setChosenLocationId] = useState<string | null>(null);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [sterilizerId, setSterilizerId] = useState('');
  const [status, setStatus] = useState<SterilizationLoadStatus | ''>('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SterilizationLoadPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sterilizers, setSterilizers] = useState<Sterilizer[] | null>(null);
  const [sterilizersFailed, setSterilizersFailed] = useState(false);
  const [sterilizersReload, setSterilizersReload] = useState(0);
  const [creating, setCreating] = useState(false);
  const [openLoad, setOpenLoad] = useState<SterilizationLoad | null>(null);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const ready = locationsState.status === 'ready' ? locationsState : null;
  const activeLocations = (ready?.locations ?? []).filter((l) => l.isActive);
  const activeLocationId = ready?.activeLocationId ?? null;
  const locationId = activeLocationId ?? chosenLocationId ?? activeLocations[0]?.id ?? null;
  const rows = data?.items ?? [];
  const stamp = useSedeStamp(token, [locationId, ...rows.map((r) => r.locationId)]);
  const timeZoneOf = (id: string) => stamp.clock?.of(id)?.timeZone ?? null;
  const zone = locationId ? timeZoneOf(locationId) : null;
  const today = zone ? sedeToday(zone) : null;
  const period = range ?? (today ? { from: addCivilDays(today, -(DEFAULT_DAYS - 1)), to: today } : null);

  useEffect(() => {
    if (!locationId) return;
    let cancelled = false;
    listSterilizers(token, { locationId, includeInactive: true })
      .then((list) => {
        if (cancelled) return;
        setSterilizers(list);
        setSterilizersFailed(false);
      })
      .catch(() => {
        if (!cancelled) setSterilizersFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, locationId, sterilizersReload]);

  const from = period?.from ?? null;
  const to = period?.to ?? null;
  useEffect(() => {
    if (!locationId || !from || !to) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await listLoads(token, {
          locationId,
          sterilizerId: sterilizerId || null,
          status: status || null,
          from,
          to,
          page,
          pageSize: PAGE_SIZE,
        });
        if (cancelled) return;
        const lastPage = Math.max(1, Math.ceil(res.total / res.pageSize));
        if (res.items.length === 0 && page > lastPage) {
          setPage(lastPage);
          return;
        }
        setData(res);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(apiErrorMessage(err, copy.loadError));
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, locationId, sterilizerId, status, from, to, page, reloadKey]);

  async function runExport(format: ExportFormat) {
    if (!from || !to) return;
    setExporting(format);
    try {
      const { blob, fileName } = await exportLoads(token, format, {
        from,
        to,
        locationId,
        sterilizerId: sterilizerId || null,
      });
      const name = fileName ?? copy.exportName(from, to, format);
      saveBlob(blob, name);
      notifySuccess(copy.exported(name));
    } catch (err) {
      notifyError(apiErrorMessage(err, copy.exportError), { onRetry: () => void runExport(format) });
    } finally {
      setExporting(null);
    }
  }

  function changed(next: SterilizationLoad, message: string) {
    setOpenLoad(next);
    setNotice(message);
    setReloadKey((k) => k + 1);
    setSterilizersReload((k) => k + 1);
  }

  const activeSterilizers = (sterilizers ?? []).filter((s) => s.active);
  const noLocations = ready !== null && activeLocations.length === 0;
  const filtered = Boolean(sterilizerId || status || range);
  const activeFilterCount = (sterilizerId ? 1 : 0) + (status ? 1 : 0) + (range ? 1 : 0);
  const overdue = (data?.biWarnings ?? []).filter((w) => w.overdue);

  const columns: DataListColumn<SterilizationLoad>[] = [
    {
      id: 'code',
      header: copy.colCode,
      mobile: 'primary',
      cell: (l) => (
        <>
          <span className="sr-only">{copy.openLoad}</span>
          <span className="t-id">{l.code}</span>
        </>
      ),
    },
    {
      id: 'started',
      header: copy.colStarted,
      cellClassName: 'tabular-nums',
      cell: (l) => stamp.dateTime(l.startedAt, l.locationId),
      mobileCell: (l) => stamp.maybe.dateTime(l.startedAt, l.locationId),
    },
    {
      id: 'sterilizer',
      header: copy.colSterilizer,
      showFrom: 'md',
      cell: (l) => (
        <span className="flex min-w-0 flex-col">
          <span className="break-words">{l.sterilizerName}</span>
          <span className="t-caption text-muted break-words">{l.program}</span>
        </span>
      ),
      mobileCell: (l) => l.program,
    },
    {
      id: 'packages',
      header: copy.colPackages,
      numeric: true,
      cell: (l) => l.packageCount,
      mobileCell: (l) =>
        l.containsImplants
          ? `${copy.packagesMeta(l.packageCount)} · ${copy.implants}`
          : copy.packagesMeta(l.packageCount),
    },
    {
      id: 'bi',
      header: copy.colBi,
      cell: (l) => <StatusBadge kind="sterilizationBi" status={l.biologicalResult} />,
      mobileCell: (l) =>
        l.biologicalResult === 'NOT_RUN' ? null : <StatusBadge kind="sterilizationBi" status={l.biologicalResult} />,
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (l) => <StatusBadge kind="sterilizationLoad" status={l.status} />,
    },
  ];

  const filters = (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      {activeLocationId === null ? (
        locationsState.status === 'error' ? (
          <FieldError label={copy.locationsError} onRetry={locationsState.retry} className="h-10 sm:w-56" />
        ) : activeLocations.length > 1 ? (
          <NativeSelect
            aria-label={copy.location}
            value={locationId ?? ''}
            onChange={(e) => {
              setChosenLocationId(e.target.value);
              setSterilizerId('');
              setPage(1);
            }}
            className="sm:w-56"
          >
            {activeLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </NativeSelect>
        ) : null
      ) : null}
      <DateRangePicker
        aria-label={copy.period}
        value={period}
        max={today ?? undefined}
        onChange={(next) => {
          if (!next) return;
          setRange(next);
          setPage(1);
        }}
        presets
        startLabel={copy.from}
        endLabel={copy.to}
        className="sm:w-64"
      />
      {sterilizersFailed ? (
        <FieldError
          label={copy.sterilizersError}
          onRetry={() => {
            setSterilizersFailed(false);
            setSterilizersReload((k) => k + 1);
          }}
          className="h-10 sm:w-56"
        />
      ) : (
        <NativeSelect
          aria-label={copy.sterilizer}
          value={sterilizerId}
          disabled={sterilizers === null}
          onChange={(e) => {
            setSterilizerId(e.target.value);
            setPage(1);
          }}
          className="sm:w-56"
        >
          <option value="">{copy.sterilizerAll}</option>
          {(sterilizers ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {`${s.code} · ${s.name}`}
            </option>
          ))}
        </NativeSelect>
      )}
      <NativeSelect
        aria-label={copy.status}
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as SterilizationLoadStatus | '');
          setPage(1);
        }}
        className="sm:w-48"
      >
        <option value="">{copy.statusAll}</option>
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {statusLabel('sterilizationLoad', s)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );

  const canCreate = sterilizers !== null && !noLocations;

  return (
    <div className="flex flex-col">
      {/* «← Inventario» solo a quien ve el Inventario (el odontólogo llega por la paleta). */}
      <PageHeader
        title={copy.title}
        description={copy.description}
        back={role === 'ADMIN' || role === 'ASSISTANT' ? copy.back : undefined}
      />
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            {isPhone ? (
              <Disclosure
                summary={copy.filters}
                meta={activeFilterCount > 0 ? copy.activeFilters(activeFilterCount) : undefined}
                className="rounded-lg border border-border bg-surface"
              >
                <div className="px-2 pb-3">{filters}</div>
              </Disclosure>
            ) : (
              filters
            )}
          </div>
          <div data-page-primary-action className="mt-1 flex shrink-0 flex-col sm:mt-0 sm:flex-row sm:items-center">
            <Button type="button" disabled={!canCreate} onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {copy.newLoad}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!from || exporting !== null}
            onClick={() => void runExport('csv')}
          >
            <FileSpreadsheet aria-hidden />
            {exporting === 'csv' ? copy.exporting : copy.exportCsv}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!from || exporting !== null}
            onClick={() => void runExport('pdf')}
          >
            <FileDown aria-hidden />
            {exporting === 'pdf' ? copy.exporting : copy.exportPdf}
          </Button>
          {isAdmin ? (
            <Link href={STERILIZATION_SETTINGS_HREF} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <Settings2 aria-hidden />
              {copy.manage}
            </Link>
          ) : null}
        </div>

        {overdue.map((w) => (
          <Callout key={w.locationId} tone="warning" title={copy.biOverdueTitle}>
            {copy.biOverdue(w)}
          </Callout>
        ))}

        <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
          {notice}
        </p>

        <SedeStampNote stamp={stamp} />

        <AsyncSection
          loading={!noLocations && (loading || locationId === null || period === null)}
          error={error}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={noLocations || rows.length === 0}
          emptyTitle={noLocations ? copy.noLocations : filtered ? copy.emptyFiltered : copy.empty}
          emptyDescription={noLocations ? undefined : copy.emptyHint}
          emptyIcon={<ShieldCheck aria-hidden />}
          emptyAction={
            !noLocations && !filtered && canCreate ? (
              <Button type="button" variant="secondary" onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                {copy.registerFirst}
              </Button>
            ) : null
          }
          skeleton={<TableSkeleton rows={4} />}
        >
          <ResultCount total={data?.total ?? 0} noun={copy.countNoun} nounPlural={copy.countNounPlural} />
          <DataList
            label={copy.tableLabel}
            rows={rows}
            columns={columns}
            getRowKey={(l) => l.id}
            onRowClick={(l) => {
              setNotice(null);
              setOpenLoad(l);
            }}
            getRowLabel={(l) => l.code}
          />
        </AsyncSection>
        {!error ? (
          <Pagination
            page={page}
            pageSize={data?.pageSize ?? 0}
            total={data?.total ?? 0}
            onPageChange={setPage}
            disabled={loading}
          />
        ) : null}
      </div>

      <LoadFormModal
        open={creating}
        onOpenChange={setCreating}
        token={token}
        sterilizers={activeSterilizers}
        timeZoneOf={timeZoneOf}
        isAdmin={isAdmin}
        onSaved={(load) => {
          setNotice(null);
          setOpenLoad(load);
          setReloadKey((k) => k + 1);
          setSterilizersReload((k) => k + 1);
        }}
      />
      <LoadDetailDialog
        token={token}
        load={openLoad}
        stamp={stamp}
        isAdmin={isAdmin}
        onOpenChange={(open) => {
          if (!open) setOpenLoad(null);
        }}
        onChanged={changed}
      />
    </div>
  );
}
