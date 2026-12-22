'use client';
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Camera, ImageOff } from 'lucide-react';
import { getPatientDocumentUrl } from '@/lib/patient-documents/patient-documents-api';
import { isSlotFilled, type PhotoSeriesSlot } from '@/lib/patient-photo-series/photo-series-api';
import { InlineError } from '@/components/errors/inline-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

/** Lo que admite una toma: una imagen (la HEIC del iPhone se pasa a JPG). */
const PHOTO_ACCEPT = 'image/jpeg,image/png,image/heic,image/heif,.jpg,.jpeg,.png,.heic,.heif';

const copy = {
  missing: 'Falta',
  voided: 'Foto anulada',
  noPreview: 'Sin vista previa',
  loading: (label: string) => `Cargando la foto de ${label}`,
  view: (label: string) => `Ver la foto de ${label}`,
  take: 'Tomar foto',
  choose: 'Elegir archivo',
  change: 'Cambiar',
  retry: 'Reintentar',
  forSlot: (label: string) => ` para ${label}`,
  converting: 'Convirtiendo…',
  waiting: 'En espera…',
  linking: 'Guardando…',
  uploading: (percent: number) => `Subiendo, ${percent} %`,
  progress: (label: string) => `Progreso de subida de ${label}`,
};

export type SlotUploadPhase = 'converting' | 'waiting' | 'uploading' | 'linking' | 'error';

/** Subida en curso (o fallida) de una toma; vive en la sección, no en la cuadrícula. */
export interface SlotUpload {
  file: File;
  phase: SlotUploadPhase;
  progress: number;
  error: string | null;
  /** Reintentar sirve (red, servidor); un duplicado o un tipo no admitido, no. */
  retryable: boolean;
  /** El fichero ya llegó al almacén con este id: se retoma desde ahí. */
  storedDocumentId: string | null;
  /** El documento ya está en la ficha: solo falta ponerlo en la toma. */
  documentId: string | null;
}

interface PhotoSlotTileProps {
  token: string;
  patientId: string;
  slot: PhotoSeriesSlot;
  upload: SlotUpload | null;
  editable: boolean;
  /** Turno para pedir la URL firmada (no 8 a la vez). */
  runLimited: <T>(task: () => Promise<T>) => Promise<T>;
  onFile: (file: File) => void;
  onRetry: () => void;
  onView: () => void;
}

/** Miniatura con su URL firmada; cada petición queda auditada como consulta. */
function Thumbnail({
  token,
  patientId,
  documentId,
  label,
  runLimited,
  onView,
}: Pick<PhotoSlotTileProps, 'token' | 'patientId' | 'runLimited' | 'onView'> & { documentId: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    runLimited(async () => {
      // Se cerró la serie mientras esperaba turno: no se pide (ni se audita).
      if (cancelled) return;
      const res = await getPatientDocumentUrl(token, patientId, documentId, 'inline');
      if (!cancelled) setUrl(res.url);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, documentId, runLimited]);

  return (
    <button
      type="button"
      aria-label={copy.view(label)}
      onClick={onView}
      className="block size-full rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text"
    >
      {failed ? (
        <span className="flex size-full flex-col items-center justify-center gap-1 text-xs text-muted">
          <ImageOff className="size-5" aria-hidden />
          {copy.noPreview}
        </span>
      ) : url ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL firmada de otro origen y de vida corta: next/image no aporta nada aquí.
        <img
          src={url}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full rounded-lg object-cover"
        />
      ) : (
        <span role="status" aria-label={copy.loading(label)} className="block size-full">
          <Skeleton className="size-full" />
        </span>
      )}
    </button>
  );
}

function phaseText(upload: SlotUpload): string {
  if (upload.phase === 'converting') return copy.converting;
  if (upload.phase === 'waiting') return copy.waiting;
  if (upload.phase === 'linking') return copy.linking;
  return copy.uploading(Math.round(upload.progress * 100));
}

/**
 * Una toma de la serie (DX-444): su nombre, la miniatura o «Falta», y cómo
 * poner la foto. En pantallas táctiles «Tomar foto» abre la cámara trasera
 * (`capture`) y «Elegir archivo», la galería.
 */
export function PhotoSlotTile({
  token,
  patientId,
  slot,
  upload,
  editable,
  runLimited,
  onFile,
  onRetry,
  onView,
}: PhotoSlotTileProps) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const filled = isSlotFilled(slot);
  const busy = upload !== null && upload.phase !== 'error';
  const suffix = <span className="sr-only">{copy.forSlot(slot.label)}</span>;

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onFile(file);
  }

  let frame: React.ReactNode;
  if (upload && busy) {
    const percent = upload.phase === 'linking' ? 100 : Math.round(upload.progress * 100);
    frame = (
      <div className="flex size-full flex-col items-center justify-center gap-2 px-3">
        <span className="text-center text-xs text-muted tabular-nums">{phaseText(upload)}</span>
        <div
          role="progressbar"
          aria-label={copy.progress(slot.label)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 w-full overflow-hidden rounded-full bg-border-subtle"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    );
  } else if (filled && slot.photo) {
    frame = slot.photo.inlineViewable ? (
      <Thumbnail
        key={slot.photo.documentId}
        token={token}
        patientId={patientId}
        documentId={slot.photo.documentId}
        label={slot.label}
        runLimited={runLimited}
        onView={onView}
      />
    ) : (
      <span className="flex size-full items-center justify-center text-xs text-muted">{copy.noPreview}</span>
    );
  } else {
    frame = (
      <div className="flex size-full items-center justify-center">
        <Badge variant={slot.photo ? 'warning' : 'neutral'}>{slot.photo ? copy.voided : copy.missing}</Badge>
      </div>
    );
  }

  return (
    <li
      aria-label={slot.label}
      data-slot-status={busy ? 'busy' : filled ? 'filled' : 'missing'}
      className="flex min-w-0 flex-col gap-2"
    >
      <div className="aspect-[4/3] w-full rounded-lg border border-border bg-surface-sunken">{frame}</div>
      <p className="text-sm font-medium text-ink">
        <span className="text-muted tabular-nums">{slot.position}. </span>
        {slot.label}
      </p>
      {upload?.phase === 'error' && upload.error ? <InlineError>{upload.error}</InlineError> : null}
      {editable && !busy ? (
        <div className="mt-auto flex flex-col gap-2">
          {upload?.phase === 'error' && upload.retryable ? (
            <Button type="button" size="sm" onClick={onRetry}>
              {copy.retry}
              {suffix}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="hidden pointer-coarse:inline-flex"
            onClick={() => cameraRef.current?.click()}
          >
            <Camera aria-hidden />
            {copy.take}
            {suffix}
          </Button>
          <Button
            type="button"
            variant={filled ? 'ghost' : 'secondary'}
            size="sm"
            onClick={() => fileRef.current?.click()}
          >
            {filled ? copy.change : copy.choose}
            {suffix}
          </Button>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={`${copy.take}${copy.forSlot(slot.label)}`}
            tabIndex={-1}
            className="hidden"
            onChange={pick}
          />
          <input
            ref={fileRef}
            type="file"
            accept={PHOTO_ACCEPT}
            aria-label={`Archivo${copy.forSlot(slot.label)}`}
            tabIndex={-1}
            className="hidden"
            onChange={pick}
          />
        </div>
      ) : null}
    </li>
  );
}
