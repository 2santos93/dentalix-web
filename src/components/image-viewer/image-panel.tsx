'use client';
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getPatientDocumentUrl } from '@/lib/patient-documents/patient-documents-api';
import { cssFilter, panBy, viewForKey, zoomBy, type ImageView } from '@/lib/image-viewer/image-view';
import { SectionError } from '@/components/errors/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const copy = {
  loading: 'Cargando la imagen',
  loadError: 'No pudimos abrir la imagen.',
  panel: (name: string) => `${name}. Flechas para mover, más y menos para el zoom, 0 para verla entera.`,
};

/** Imagen de la ficha que el visor sabe enseñar. */
export interface ViewerImage {
  documentId: string;
  /** Lo que la identifica en pantalla: el archivo o la toma de una serie. */
  title: string;
  /** Fecha y tipo; es lo único que sale en el PNG. */
  caption: string;
}

interface ImagePanelProps {
  token: string;
  patientId: string;
  image: ViewerImage;
  view: ImageView;
  active: boolean;
  /** Con tres o cuatro imágenes, paneles más bajos: caben dos filas. */
  compact: boolean;
  onActivate: () => void;
  onViewChange: (update: (view: ImageView) => ImageView) => void;
}

/**
 * Un panel del visor (DX-008-bis): arrastrar mueve, la rueda y el pellizco
 * hacen zoom y, con el foco puesto, también el teclado.
 */
export function ImagePanel({ token, patientId, image, view, active, compact, onActivate, onViewChange }: ImagePanelProps) {
  const { documentId } = image;
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const change = useRef(onViewChange);
  useEffect(() => {
    change.current = onViewChange;
  });

  useEffect(() => {
    let cancelled = false;
    getPatientDocumentUrl(token, patientId, documentId, 'inline')
      .then((res) => {
        if (!cancelled) setUrl(res.url);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, documentId, reloadKey]);

  // React registra `wheel` como pasivo: sin esto la rueda también movería el diálogo.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      change.current((v) => zoomBy(v, Math.exp(-event.deltaY / 400)));
    }
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, now);
    if (other) {
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      if (was > 0 && is > 0) onViewChange((v) => zoomBy(v, is / was));
      return;
    }
    const { width, height } = event.currentTarget.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    onViewChange((v) => panBy(v, (now.x - before.x) / width, (now.y - before.y) / height));
  }

  function release(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  const turned = view.rotation === 90 || view.rotation === 270;
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div
        ref={ref}
        role="group"
        tabIndex={0}
        aria-label={copy.panel(image.title)}
        data-image-panel={documentId}
        data-active={active}
        onFocus={onActivate}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (viewForKey(view, event.key) === null) return;
          event.preventDefault();
          // El foco pudo quedarse aquí al añadir otra imagen, que pasa a ser la activa.
          onActivate();
          onViewChange((v) => viewForKey(v, event.key) ?? v);
        }}
        onPointerDown={(event) => {
          onActivate();
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        className={cn(
          // Fondo negro en los dos temas: una radiografía se lee sobre negro.
          'relative h-[34dvh] touch-none overflow-hidden rounded-lg border bg-black [container-type:size] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text',
          compact ? 'sm:h-[27dvh]' : 'sm:h-[44dvh]',
          view.zoom > 1 && 'cursor-grab active:cursor-grabbing',
          active ? 'border-primary' : 'border-border',
        )}
      >
        {error ? (
          <div className="absolute inset-0 overflow-auto bg-surface p-3">
            <SectionError
              description={error}
              onRetry={() => {
                setError(null);
                setUrl(null);
                setReloadKey((k) => k + 1);
              }}
            />
          </div>
        ) : !url ? (
          <div role="status" aria-label={copy.loading} className="size-full">
            <Skeleton className="size-full" />
          </div>
        ) : (
          <div
            className="size-full"
            style={{ transform: `translate(${view.panX * 100}%, ${view.panY * 100}%) scale(${view.zoom})` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de otro origen y de vida corta: next/image no aporta nada aquí. */}
            <img
              src={url}
              alt={image.title}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setError(copy.loadError)}
              className="absolute top-1/2 left-1/2 max-w-none object-contain select-none"
              style={{
                // Girada un cuarto de vuelta, su caja es el panel tumbado.
                width: turned ? '100cqh' : '100cqw',
                height: turned ? '100cqw' : '100cqh',
                transform: `translate(-50%, -50%) rotate(${view.rotation}deg)`,
                filter: cssFilter(view),
              }}
            />
          </div>
        )}
      </div>
      <figcaption className="min-w-0 text-sm text-ink">
        <span className="font-medium [overflow-wrap:anywhere]">{image.title}</span>
        <span className="block text-xs text-muted tabular-nums">{image.caption}</span>
      </figcaption>
    </figure>
  );
}
