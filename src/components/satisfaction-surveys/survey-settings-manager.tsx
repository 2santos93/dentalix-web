'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Lock, ThumbsUp } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { regionalFormat, type RegionalFormat } from '@/lib/format/regional-format';
import { windowHourLabel } from '@/lib/format/window-hour';
import { locationFormat } from '@/lib/locations/location-settings';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import {
  listSurveySettings,
  SURVEY_LINK_DAYS,
  type LocationSurveySettings,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { SurveySettingsModal } from './survey-settings-modal';

export const surveyManagerCopy = {
  count: (n: number) => (n === 1 ? '1 sede' : `${n} sedes`),
  active: (n: number) => (n === 0 ? 'ninguna con encuesta' : n === 1 ? '1 con encuesta' : `${n} con encuesta`),
  empty: 'Todavía no hay sedes.',
  emptyHint: 'Crea una sede para configurar su encuesta.',
  loadError: 'No pudimos cargar la encuesta de satisfacción de las sedes.',
  forbiddenTitle: 'Solo administración configura la encuesta de satisfacción.',
  forbiddenHint: 'Desde cada cita atendida ves si la encuesta salió y puedes enviarla por WhatsApp.',
  tableLabel: 'Encuesta de satisfacción por sede',
  colLocation: 'Sede',
  colStatus: 'Estado',
  colChannels: 'Canales',
  colWhen: 'Cuándo sale',
  colReview: 'Reseña',
  on: 'Activa',
  off: 'Desactivada',
  configurePrefix: 'Configurar la encuesta de ',
  channels: (email: boolean, whatsapp: boolean) =>
    [email ? 'Email' : null, whatsapp ? 'WhatsApp' : null].filter(Boolean).join(' y ') || 'Ninguno',
  when: (hours: number, from: string, until: string) =>
    `${hours === 1 ? '1 hora' : `${hours} horas`} después · de ${from} a ${until}`,
  reviewYes: 'Con enlace',
  reviewNo: 'Sin enlace',
  saved: (name: string, enabled: boolean) =>
    enabled ? `Encuesta de satisfacción activada en ${name}.` : `Encuesta de satisfacción desactivada en ${name}.`,
  aboutTitle: 'Cómo funciona',
  about: [
    'Tras una visita atendida, el paciente recibe una sola pregunta («¿nos recomendarías?», del 0 al 10) y un comentario opcional. Sin datos clínicos: solo el nombre de la clínica y la fecha de la visita.',
    `El enlace es de un solo uso y vale ${SURVEY_LINK_DAYS} días. El texto se edita en Ajustes › Mensajes, en español y en inglés.`,
    'Solo sale por el canal preferido del paciente, nunca a quien se dio de baja de los avisos, y como mucho una vez por paciente en el intervalo elegido.',
    'Una nota de 6 o menos crea una tarea para administración, para llamar al paciente. El comentario solo lo ve administración.',
    'El enlace de reseña se ofrece a todos después de responder, con cualquier nota. Los resultados están en Reportes › Satisfacción.',
  ],
};

const copy = surveyManagerCopy;

/**
 * Ajustes › Encuesta de satisfacción (DX-171): una fila por sede con su
 * estado, canales, espera, franja y si tiene enlace de reseña; la fila abre el
 * modal. Patrón del seguimiento de presupuestos. Solo ADMIN.
 */
export function SurveySettingsManager({ token, allowed }: { token: string; allowed: boolean }) {
  const [rows, setRows] = useState<LocationSurveySettings[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState<LocationSurveySettings | null>(null);
  const [modalKey, setModalKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const locations = useLocationsState(token);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listSurveySettings(token);
        if (cancelled) return;
        setRows(data);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(apiErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, allowed, reloadKey]);

  if (!allowed) {
    return (
      <EmptyState
        role="status"
        icon={<Lock aria-hidden />}
        title={copy.forbiddenTitle}
        description={copy.forbiddenHint}
      />
    );
  }

  /** Las horas de una sede, con SU reloj (no el de la sede activa). */
  function fmtFor(locationId: string): RegionalFormat | null {
    if (locations.status !== 'ready') return null;
    const settings = locationFormat(locations.locations.find((l) => l.id === locationId));
    return settings ? regionalFormat(settings) : null;
  }

  function openModal(row: LocationSurveySettings) {
    setEditing(row);
    setModalKey((k) => k + 1);
  }

  function handleSaved(saved: LocationSurveySettings) {
    setRows((prev) => prev.map((r) => (r.locationId === saved.locationId ? saved : r)));
    setAnnouncement(copy.saved(saved.locationName, saved.enabled));
  }

  const activeCount = rows.filter((r) => r.enabled).length;

  const columns: DataListColumn<LocationSurveySettings>[] = [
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
      id: 'channels',
      header: copy.colChannels,
      mobile: 'meta',
      cell: (row) => copy.channels(row.emailEnabled, row.whatsappEnabled),
    },
    {
      id: 'when',
      header: copy.colWhen,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (row) => {
        const fmt = fmtFor(row.locationId);
        return copy.when(
          row.delayHours,
          windowHourLabel(row.sendFromHour, fmt),
          windowHourLabel(row.sendUntilHour, fmt),
        );
      },
    },
    {
      id: 'review',
      header: copy.colReview,
      mobile: 'meta',
      cell: (row) => (row.reviewUrl ? copy.reviewYes : copy.reviewNo),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <p className="min-h-5 text-sm text-muted tabular-nums">
          {loading || error ? '' : `${copy.count(rows.length)} · ${copy.active(activeCount)}`}
        </p>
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
          emptyIcon={<ThumbsUp aria-hidden />}
          skeleton={<TableSkeleton rows={2} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={rows}
            columns={columns}
            getRowKey={(row) => row.locationId}
            onRowClick={openModal}
          />
        </AsyncSection>
      </div>

      <section aria-labelledby="survey-settings-about" className="flex max-w-[68ch] flex-col gap-2">
        <h2 id="survey-settings-about" className="t-label text-ink">
          {copy.aboutTitle}
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
          {copy.about.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {editing ? (
        <SurveySettingsModal
          key={modalKey}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          token={token}
          settings={editing}
          fmt={fmtFor(editing.locationId)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
