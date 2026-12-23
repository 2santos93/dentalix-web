'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { regionalFormat, type RegionalFormat } from '@/lib/format/regional-format';
import { windowHourLabel } from '@/lib/format/window-hour';
import { locationFormat } from '@/lib/locations/location-settings';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import {
  listRecallNoticeSettings,
  type LocationRecallNoticeSettings,
} from '@/lib/recall/recall-notice-settings-api';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { SettingsSection } from '@/components/settings/settings-page';
import { Badge } from '@/components/ui/badge';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { RecallNoticeSettingsModal } from './recall-notice-settings-modal';

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export const recallNoticeManagerCopy = {
  title: 'Avisos automáticos',
  description:
    'Por sede: el email que recuerda a los pacientes que les toca volver. A quienes prefieren WhatsApp, recepción les escribe desde la lista de recall.',
  tableLabel: 'Avisos automáticos por sede',
  colLocation: 'Sede',
  colStatus: 'Estado',
  colWhen: 'Cuándo salen',
  colLimit: 'Hasta',
  on: 'Activos',
  off: 'Desactivados',
  configurePrefix: 'Configurar los avisos de ',
  when: (daysBefore: number, repeatEveryDays: number) =>
    daysBefore > 0
      ? `${plural(daysBefore, 'día', 'días')} antes, al vencer y cada ${repeatEveryDays} días`
      : `Al vencer y cada ${repeatEveryDays} días`,
  window: (from: string, until: string) => `De ${from} a ${until}`,
  limit: (maxNotices: number, months: number) =>
    `${plural(maxNotices, 'aviso', 'avisos')} o ${plural(months, 'mes', 'meses')}`,
  empty: 'Todavía no hay sedes.',
  emptyHint: 'Crea una sede para configurar sus avisos.',
  loadError: 'No pudimos cargar los avisos automáticos de las sedes.',
  saved: (name: string, enabled: boolean) =>
    enabled ? `Avisos automáticos activados en ${name}.` : `Avisos automáticos desactivados en ${name}.`,
};
const copy = recallNoticeManagerCopy;

/**
 * Ajustes › Recall › Avisos automáticos (DX-391): una fila por sede con su
 * estado, cada cuánto salen y hasta cuándo; la fila abre el modal. Mismo patrón
 * que los intentos de llamada. Solo ADMIN: la página ya lo comprueba.
 */
export function RecallNoticeSettingsManager({ token }: { token: string }) {
  const [rows, setRows] = useState<LocationRecallNoticeSettings[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState<LocationRecallNoticeSettings | null>(null);
  const [modalKey, setModalKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const locations = useLocationsState(token);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listRecallNoticeSettings(token);
        if (cancelled) return;
        setRows(data);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  /** Las horas de una sede, con SU reloj (no el de la sede activa). */
  function fmtFor(locationId: string): RegionalFormat | null {
    if (locations.status !== 'ready') return null;
    const settings = locationFormat(locations.locations.find((l) => l.id === locationId));
    return settings ? regionalFormat(settings) : null;
  }

  const columns: DataListColumn<LocationRecallNoticeSettings>[] = [
    {
      id: 'location',
      header: copy.colLocation,
      mobile: 'primary',
      cell: (row) => (
        <>
          <span className="sr-only">{copy.configurePrefix}</span>
          <span className="break-words font-medium">{row.locationName}</span>
        </>
      ),
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (row) => <Badge variant={row.enabled ? 'success' : 'neutral'}>{row.enabled ? copy.on : copy.off}</Badge>,
    },
    {
      id: 'when',
      header: copy.colWhen,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (row) => {
        const fmt = fmtFor(row.locationId);
        return (
          <span className="block">
            <span className="block">{copy.when(row.daysBefore, row.repeatEveryDays)}</span>
            <span className="block text-xs text-muted">
              {copy.window(windowHourLabel(row.sendFromHour, fmt), windowHourLabel(row.sendUntilHour, fmt))}
            </span>
          </span>
        );
      },
      mobileCell: (row) => copy.when(row.daysBefore, row.repeatEveryDays),
    },
    {
      id: 'limit',
      header: copy.colLimit,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (row) => copy.limit(row.maxNotices, row.maxMonthsOverdue),
      mobileCell: (row) => `${copy.colLimit} ${copy.limit(row.maxNotices, row.maxMonthsOverdue)}`,
    },
  ];

  return (
    <SettingsSection title={copy.title} description={copy.description}>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <AsyncSection
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={rows.length === 0}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<BellRing aria-hidden />}
        skeleton={<TableSkeleton rows={2} />}
      >
        <DataList
          label={copy.tableLabel}
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.locationId}
          onRowClick={(row) => {
            setEditing(row);
            setModalKey((k) => k + 1);
          }}
        />
      </AsyncSection>
      {editing ? (
        <RecallNoticeSettingsModal
          key={modalKey}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          token={token}
          settings={editing}
          fmt={fmtFor(editing.locationId)}
          onSaved={(saved) => {
            setRows((prev) => prev.map((r) => (r.locationId === saved.locationId ? saved : r)));
            setAnnouncement(copy.saved(saved.locationName, saved.enabled));
          }}
        />
      ) : null}
    </SettingsSection>
  );
}
