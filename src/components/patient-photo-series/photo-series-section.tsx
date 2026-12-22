'use client';
import * as React from 'react';
import dynamic from 'next/dynamic';
import { useEffect, useId, useRef, useState } from 'react';
import { Camera, ChevronDown, Plus } from 'lucide-react';
import { ApiError } from '@/lib/api/api-error';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getTokenRole, getTokenUserId } from '@/lib/auth/token-role';
import { NO_SEDE_FORMAT, sedeCivilDate } from '@/lib/format/sede-number';
import type { SedeClock } from '@/lib/locations/sede-clock';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import { convertHeicToJpeg, HEIC_CONVERSION_ERROR, HeicConversionError, isHeicFile } from '@/lib/patient-documents/heic';
import { createLimiter } from '@/lib/patient-documents/limit';
import {
  isImageDocument,
  uploadPatientDocument,
  validatePatientDocumentFile,
  type PatientDocument,
} from '@/lib/patient-documents/patient-documents-api';
import {
  canVoidPhotoSeries,
  canWritePhotoSeries,
  linkSeriesPhoto,
  listPhotoSeries,
  mergeSlot,
  PHOTO_SERIES_TEMPLATE_LABELS,
  previousSlotPhoto,
  type PhotoSeries,
  type PhotoSeriesSlot,
} from '@/lib/patient-photo-series/photo-series-api';
import { AsyncSection } from '@/components/shared/async-section';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { cn } from '@/lib/utils';
import { NewPhotoSeriesModal, VoidPhotoSeriesModal } from './photo-series-modals';
import { PhotoSlotTile, type SlotUpload } from './photo-slot-tile';

// DX-008-bis: el visor de imágenes, solo al abrir una foto.
const ImageViewerDialog = dynamic(
  () => import('@/components/image-viewer/image-viewer-dialog').then((m) => m.ImageViewerDialog),
  { ssr: false },
);

const copy = {
  heading: 'Series fotográficas',
  support: 'Fotos del paciente ordenadas por toma, para comparar cómo empezó y cómo va.',
  create: 'Nueva serie',
  empty: 'Aún no hay series fotográficas',
  emptyHint: 'Crea una con la plantilla de ortodoncia o la de antes y después.',
  emptyReadOnly: 'Las crea el personal clínico.',
  loadError: 'No pudimos cargar las series fotográficas.',
  uploadError: 'No pudimos subir la foto.',
  linkError: 'La foto está en los documentos, pero no pudimos ponerla en la toma.',
  onlyImages: 'Sube una foto en JPG, PNG o HEIC.',
  progress: (done: number, total: number) => `${done} de ${total}`,
  progressLabel: (done: number, total: number) => `${done} de ${total} tomas`,
  void: 'Anular serie',
  created: (who: string, when: string) => `Creada por ${who} · ${when}`,
  voided: (when: string, who: string, reason: string) => `Anulada el ${when} por ${who}. Motivo: ${reason}`,
  announceDone: (label: string) => `Foto de ${label} guardada`,
  announceError: (label: string) => `Foto de ${label}: error`,
  unknownUser: 'un usuario',
};

/** Peticiones de fotos a la vez (subidas por un lado, miniaturas por otro). */
const MAX_PARALLEL = 3;

const uploadKey = (seriesId: string, position: number) => `${seriesId}:${position}`;

/** Un duplicado, un tipo no admitido o un fichero enorme no se arreglan reintentando. */
function isDefinitive(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 409 || err.status === 413 || err.code === 'DOCUMENT_CONTENT_REJECTED')
  );
}

interface PhotoSeriesSectionProps {
  token: string;
  patientId: string;
  /** Reloj y formato de la sede de la pantalla; `null` mientras no se sabe. */
  clock: SedeClock | null;
  /** Cambia cuando un documento se anula: una toma puede volver a faltar. */
  refreshKey: number;
  /** Una foto subida desde una toma también es un documento de la lista. */
  onDocumentUploaded: (doc: PatientDocument) => void;
  /** Hay fotos subiendo o pendientes de reintentar. */
  onPendingChange: (pending: boolean) => void;
}

/**
 * Series fotográficas de la ficha (DX-444), dentro de «Documentos». Cada serie
 * se pliega; las miniaturas se piden al abrirla, no antes: cada URL firmada
 * queda auditada como consulta de esa foto. El estado de las subidas vive aquí
 * para que plegar una serie no pierda una foto a medias.
 */
export function PhotoSeriesSection({
  token,
  patientId,
  clock,
  refreshKey,
  onDocumentUploaded,
  onPendingChange,
}: PhotoSeriesSectionProps) {
  const role = getTokenRole(token);
  const userId = getTokenUserId(token);
  const canWrite = canWritePhotoSeries(role);
  const headingId = useId();
  const [series, setSeries] = useState<PhotoSeries[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [uploads, setUploads] = useState<Record<string, SlotUpload>>({});
  const [creating, setCreating] = useState(false);
  const [voiding, setVoiding] = useState<PhotoSeries | null>(null);
  const [viewing, setViewing] = useState<{ series: PhotoSeries; slot: PhotoSeriesSlot } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [runUpload] = useState(() => createLimiter(MAX_PARALLEL));
  const [runThumbnail] = useState(() => createLimiter(MAX_PARALLEL));
  const controllers = useRef(new Set<AbortController>());

  const today = clock ? sedeToday(clock.timeZone) : null;
  const stamp = (iso: string) => (clock ? clock.fmt.dateTime(new Date(iso), clock.timeZone) : NO_SEDE_FORMAT);

  useEffect(() => {
    let cancelled = false;
    listPhotoSeries(token, patientId)
      .then((items) => {
        if (cancelled) return;
        setSeries(items);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, reloadKey, refreshKey]);

  const pending = Object.values(uploads).some((u) => u.phase !== 'error' || u.retryable);
  useEffect(() => {
    onPendingChange(pending);
  }, [pending, onPendingChange]);

  // Al salir de la ficha se cortan las subidas y se suelta el panel.
  useEffect(() => {
    const running = controllers.current;
    return () => {
      running.forEach((c) => c.abort());
      onPendingChange(false);
    };
  }, [onPendingChange]);

  function patchUpload(key: string, patch: Partial<SlotUpload>) {
    setUploads((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], ...patch } } : prev));
  }

  async function run(target: PhotoSeries, slot: PhotoSeriesSlot, start: SlotUpload) {
    const key = uploadKey(target.id, slot.position);
    const controller = new AbortController();
    controllers.current.add(controller);
    let documentId = start.documentId;
    setUploads((prev) => ({ ...prev, [key]: start }));
    try {
      let { file } = start;
      if (isHeicFile(file)) {
        patchUpload(key, { phase: 'converting' });
        file = await convertHeicToJpeg(file);
        patchUpload(key, { file });
      }
      patchUpload(key, { phase: 'waiting' });
      const fresh = await runUpload(async () => {
        controller.signal.throwIfAborted();
        if (!documentId) {
          patchUpload(key, { phase: 'uploading' });
          const doc = await uploadPatientDocument(
            token,
            patientId,
            { file, category: 'PHOTO', clinicalDate: target.takenOn },
            {
              onProgress: (progress) => patchUpload(key, { progress }),
              signal: controller.signal,
              resumeDocumentId: start.storedDocumentId,
              onStored: (storedDocumentId) => patchUpload(key, { storedDocumentId }),
            },
          );
          documentId = doc.id;
          patchUpload(key, { documentId });
          onDocumentUploaded(doc);
        }
        patchUpload(key, { phase: 'linking' });
        return linkSeriesPhoto(token, patientId, target.id, slot.position, documentId);
      });
      setSeries((prev) => prev?.map((s) => (s.id === target.id ? mergeSlot(s, fresh, slot.position) : s)) ?? prev);
      setUploads((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setAnnouncement(copy.announceDone(slot.label));
    } catch (err) {
      if (controller.signal.aborted) return;
      const badHeic = err instanceof HeicConversionError;
      patchUpload(key, {
        phase: 'error',
        progress: 0,
        error: badHeic ? HEIC_CONVERSION_ERROR : apiErrorMessage(err, documentId ? copy.linkError : copy.uploadError),
        retryable: !badHeic && !isDefinitive(err),
      });
      setAnnouncement(copy.announceError(slot.label));
    } finally {
      controllers.current.delete(controller);
    }
  }

  function addFile(target: PhotoSeries, slot: PhotoSeriesSlot, file: File) {
    const fresh: SlotUpload = {
      file,
      phase: 'waiting',
      progress: 0,
      error: null,
      retryable: false,
      storedDocumentId: null,
      documentId: null,
    };
    // Un PDF o un DICOM son documentos admitidos, pero no una foto de la serie.
    const problem =
      validatePatientDocumentFile(file) ??
      (isImageDocument({ mimeType: file.type }) || isHeicFile(file) ? null : copy.onlyImages);
    if (problem) {
      setUploads((prev) => ({
        ...prev,
        [uploadKey(target.id, slot.position)]: { ...fresh, phase: 'error', error: problem },
      }));
      return;
    }
    void run(target, slot, fresh);
  }

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const viewingDocumentId = viewing?.slot.photo?.documentId ?? null;
  const previous = viewing ? previousSlotPhoto(series ?? [], viewing.series, viewing.slot.position) : null;
  const slotCaption = (s: PhotoSeries) =>
    `${sedeCivilDate(s.takenOn, clock?.fmt ?? null)} · ${PHOTO_SERIES_TEMPLATE_LABELS[s.template]}`;

  const createButton = canWrite ? (
    <Button type="button" variant="secondary" disabled={!today} onClick={() => setCreating(true)}>
      <Plus aria-hidden />
      {copy.create}
    </Button>
  ) : null;
  const isEmpty = series !== null && series.length === 0;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <SectionHeader
        as="h3"
        titleId={headingId}
        title={copy.heading}
        description={<span className="block max-w-[68ch]">{copy.support}</span>}
        // Sin series, la acción va dentro del vacío: una sola vez en pantalla.
        actions={series !== null && !isEmpty ? createButton : null}
      />
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <AsyncSection
        loading={series === null && !error}
        error={error}
        onRetry={() => {
          setError(null);
          setReloadKey((k) => k + 1);
        }}
        isEmpty={isEmpty}
        emptyTitle={copy.empty}
        emptyDescription={canWrite ? copy.emptyHint : copy.emptyReadOnly}
        emptyIcon={<Camera aria-hidden />}
        emptyAction={createButton}
      >
        <ul
          aria-labelledby={headingId}
          className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border bg-surface"
        >
          {(series ?? []).map((s) => {
            const expanded = open.has(s.id);
            const voided = s.voidedAt !== null;
            const panelId = `${headingId}-${s.id}`;
            const total = s.slots.length;
            return (
              <li key={s.id} data-series-status={voided ? 'VOIDED' : 'ACTIVE'} className="flex min-w-0 flex-col">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => toggle(s.id)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-lg px-4 py-3 text-left hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={cn('text-sm font-medium', voided ? 'text-muted line-through' : 'text-ink')}>
                      {PHOTO_SERIES_TEMPLATE_LABELS[s.template]}
                      {' · '}
                      <span className="tabular-nums">{sedeCivilDate(s.takenOn, clock?.fmt ?? null)}</span>
                    </span>
                    {s.label ? <span className="text-sm text-muted [overflow-wrap:anywhere]">{s.label}</span> : null}
                  </span>
                  {voided ? <StatusBadge kind="clinicalRecord" status="VOIDED" /> : null}
                  <Badge variant={!voided && s.completed === total ? 'success' : 'neutral'}>
                    <span aria-hidden className="tabular-nums">
                      {copy.progress(s.completed, total)}
                    </span>
                    <span className="sr-only">{copy.progressLabel(s.completed, total)}</span>
                  </Badge>
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      'size-5 shrink-0 text-muted transition-transform motion-reduce:transition-none',
                      expanded && 'rotate-180',
                    )}
                  />
                </button>
                <div id={panelId} hidden={!expanded}>
                  {expanded ? (
                    <div className="flex flex-col gap-4 px-4 pt-1 pb-4">
                      <ul
                        aria-label={`${PHOTO_SERIES_TEMPLATE_LABELS[s.template]}: tomas`}
                        className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4"
                      >
                        {s.slots.map((slot) => (
                          <PhotoSlotTile
                            key={slot.position}
                            token={token}
                            patientId={patientId}
                            slot={slot}
                            upload={uploads[uploadKey(s.id, slot.position)] ?? null}
                            editable={canWrite && !voided}
                            runLimited={runThumbnail}
                            onFile={(file) => addFile(s, slot, file)}
                            onRetry={() => {
                              const failed = uploads[uploadKey(s.id, slot.position)];
                              if (failed) void run(s, slot, { ...failed, phase: 'waiting', error: null });
                            }}
                            onView={() => setViewing({ series: s, slot })}
                          />
                        ))}
                      </ul>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-muted [overflow-wrap:anywhere]">
                          {s.voidedAt
                            ? copy.voided(stamp(s.voidedAt), s.voidedByName ?? copy.unknownUser, s.voidReason ?? '')
                            : copy.created(s.createdByName, stamp(s.createdAt))}
                        </p>
                        {canVoidPhotoSeries(role, s, userId) ? (
                          <Button type="button" variant="ghost" size="sm" onClick={() => setVoiding(s)}>
                            {copy.void}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </AsyncSection>

      {creating && today ? (
        <NewPhotoSeriesModal
          open
          onOpenChange={setCreating}
          token={token}
          patientId={patientId}
          today={today}
          onCreated={(created) => {
            // Mismo orden que la API: la fecha más reciente primero.
            setSeries((prev) =>
              [created, ...(prev ?? [])].sort((x, y) => y.takenOn.localeCompare(x.takenOn)),
            );
            setOpen((prev) => new Set(prev).add(created.id));
          }}
        />
      ) : null}
      {voiding ? (
        <VoidPhotoSeriesModal
          key={voiding.id}
          open
          onOpenChange={(next) => {
            if (!next) setVoiding(null);
          }}
          token={token}
          series={voiding}
          onVoided={(updated) => setSeries((prev) => prev?.map((s) => (s.id === updated.id ? updated : s)) ?? prev)}
        />
      ) : null}
      {viewing && viewingDocumentId ? (
        <ImageViewerDialog
          key={viewingDocumentId}
          open
          onOpenChange={(next) => {
            if (!next) setViewing(null);
          }}
          token={token}
          patientId={patientId}
          image={{ documentId: viewingDocumentId, title: viewing.slot.label, caption: slotCaption(viewing.series) }}
          previous={
            previous
              ? { documentId: previous.documentId, title: viewing.slot.label, caption: slotCaption(previous.series) }
              : null
          }
          fmt={clock?.fmt ?? null}
        />
      ) : null}
    </section>
  );
}
