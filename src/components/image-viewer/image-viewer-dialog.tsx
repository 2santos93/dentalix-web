'use client';
import * as React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { Contrast, Download, RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { saveBlob } from '@/lib/files/save-blob';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { sedeCivilDate } from '@/lib/format/sede-number';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { exportPanelsPng } from '@/lib/image-viewer/export-png';
import {
  clampView,
  DEFAULT_VIEW,
  rotate,
  ZOOM_STEP,
  zoomBy,
  type ImageView,
} from '@/lib/image-viewer/image-view';
import {
  getPatientDocumentUrl,
  isImageDocument,
  listPatientDocuments,
  PATIENT_DOCUMENT_CATEGORY_LABELS,
  type PatientDocument,
} from '@/lib/patient-documents/patient-documents-api';
import { InlineError } from '@/components/errors/inline-error';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { RangeField } from '@/components/ui/range-field';
import { cn } from '@/lib/utils';
import { ImagePanel, type ViewerImage } from './image-panel';

export type { ViewerImage } from './image-panel';

const copy = {
  description: 'Los ajustes solo cambian cómo se ve: la imagen original no se modifica.',
  toolbar: 'Ajustes de la imagen',
  zoomIn: 'Acercar',
  zoomOut: 'Alejar',
  rotate: 'Girar',
  invert: 'Invertir',
  brightness: 'Brillo',
  contrast: 'Contraste',
  reset: 'Restablecer',
  linked: 'Zoom enlazado',
  adjusting: (name: string) => `Ajustando: ${name}`,
  compare: 'Comparar con otra imagen',
  choose: 'Elige una imagen',
  loadingOptions: 'Cargando imágenes…',
  noOptions: 'No hay más radiografías ni fotos',
  optionsError: 'No pudimos cargar las otras imágenes.',
  retry: 'Reintentar',
  previous: 'Comparar con la toma anterior',
  remove: (name: string) => `Quitar ${name} de la comparación`,
  removeShort: 'Quitar',
  exportPng: 'Descargar PNG',
  exportHint: 'Lleva la fecha y el tipo de cada imagen, sin el nombre del paciente.',
  exportError: 'No pudimos preparar el PNG. Intenta de nuevo.',
  noDate: 'Sin fecha',
};

/** Fecha y tipo de un documento, para el pie del panel y el PNG. */
export function documentCaption(doc: PatientDocument, fmt: RegionalFormat | null): string {
  const date = doc.clinicalDate ? sedeCivilDate(doc.clinicalDate, fmt) : copy.noDate;
  return `${date} · ${PATIENT_DOCUMENT_CATEGORY_LABELS[doc.category]}`;
}

function comparable(doc: PatientDocument): boolean {
  return doc.voidedAt === null && isImageDocument(doc) && (doc.category === 'XRAY' || doc.category === 'PHOTO');
}

interface Panel {
  image: ViewerImage;
  view: ImageView;
}

export interface ImageViewerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  patientId: string;
  image: ViewerImage;
  /** La misma toma de la serie anterior (DX-444): se ofrece como comparación directa. */
  previous?: ViewerImage | null;
  fmt: RegionalFormat | null;
}

/**
 * Visor de radiografías y fotos (DX-008-bis): zoom, giro, brillo, contraste e
 * inversión, y hasta cuatro imágenes del paciente a la vez (dos en pantallas
 * estrechas). Nada se guarda. El PNG se compone en el navegador con los
 * originales pedidos por la ruta de descarga, así que la API lo audita como
 * exportación. El padre lo monta con `key`.
 */
export function ImageViewerDialog({
  open,
  onOpenChange,
  token,
  patientId,
  image,
  previous = null,
  fmt,
}: ImageViewerDialogProps) {
  const ids = useId();
  const maxPanels = useMediaQuery('(min-width: 1024px)') ? 4 : 2;
  const [panels, setPanels] = useState<Panel[]>([{ image, view: DEFAULT_VIEW }]);
  const [activeId, setActiveId] = useState(image.documentId);
  const [linked, setLinked] = useState(true);
  const [docs, setDocs] = useState<PatientDocument[] | null>(null);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    listPatientDocuments(token, patientId)
      .then((items) => {
        if (!cancelled) setDocs(items.filter(comparable));
      })
      .catch((err: unknown) => {
        if (!cancelled) setDocsError(apiErrorMessage(err, copy.optionsError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, reloadKey]);

  const active = panels.find((p) => p.image.documentId === activeId) ?? panels[0];
  const shown = new Set(panels.map((p) => p.image.documentId));
  const options = (docs ?? []).filter((d) => !shown.has(d.id));
  const full = panels.length >= maxPanels;

  function update(documentId: string, change: (view: ImageView) => ImageView) {
    setPanels((prev) => {
      const source = prev.find((p) => p.image.documentId === documentId);
      if (!source) return prev;
      const next = change(source.view);
      return prev.map((p) => {
        if (p.image.documentId === documentId) return { ...p, view: next };
        if (!linked) return p;
        // Enlazados van el zoom y el encuadre; el brillo depende de cada toma.
        return { ...p, view: clampView({ ...p.view, zoom: next.zoom, panX: next.panX, panY: next.panY }) };
      });
    });
  }

  const adjust = (change: (view: ImageView) => ImageView) => update(active.image.documentId, change);

  function add(next: ViewerImage) {
    setPanels((prev) => {
      const { zoom, panX, panY } = prev[0].view;
      return [...prev, { image: next, view: linked ? { ...DEFAULT_VIEW, zoom, panX, panY } : DEFAULT_VIEW }];
    });
    setActiveId(next.documentId);
  }

  async function exportPng() {
    setExporting(true);
    setExportError(null);
    try {
      const box = gridRef.current?.querySelector('[data-image-panel]')?.getBoundingClientRect();
      const aspect = box && box.height > 0 ? box.width / box.height : 4 / 3;
      const sources = await Promise.all(
        panels.map(async ({ image: { documentId, caption }, view }) => {
          const { url } = await getPatientDocumentUrl(token, patientId, documentId, 'attachment');
          const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
          if (!res.ok) throw new Error(`almacén ${res.status}`);
          return { blob: await res.blob(), view, caption };
        }),
      );
      saveBlob(await exportPanelsPng(sources, aspect), panels.length > 1 ? 'comparacion.png' : 'imagen.png');
    } catch (err) {
      setExportError(apiErrorMessage(err, copy.exportError));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl sm:max-w-6xl" fullScreenOnMobile>
        <DialogHeader className="min-w-0 pr-8">
          <DialogTitle className="[overflow-wrap:anywhere]">{image.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        <div ref={gridRef} className={cn('grid min-w-0 gap-3', panels.length > 1 && 'sm:grid-cols-2')}>
          {panels.map(({ image: item, view }) => (
            <div key={item.documentId} className="flex min-w-0 flex-col gap-1">
              <ImagePanel
                token={token}
                patientId={patientId}
                image={item}
                view={view}
                active={panels.length > 1 && item.documentId === active.image.documentId}
                compact={panels.length > 2}
                onActivate={() => setActiveId(item.documentId)}
                onViewChange={(change) => update(item.documentId, change)}
              />
              {item.documentId !== image.documentId ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  aria-label={copy.remove(item.title)}
                  onClick={() => setPanels((prev) => prev.filter((p) => p.image.documentId !== item.documentId))}
                >
                  <X aria-hidden />
                  {copy.removeShort}
                </Button>
              ) : null}
            </div>
          ))}
        </div>

        <div role="group" aria-label={copy.toolbar} className="flex min-w-0 flex-col gap-3 border-t border-border-subtle pt-3">
          {panels.length > 1 ? (
            <p role="status" className="text-xs text-muted [overflow-wrap:anywhere]">
              {copy.adjusting(active.image.title)}
            </p>
          ) : null}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="icon" aria-label={copy.zoomOut} disabled={active.view.zoom <= 1} onClick={() => adjust((v) => zoomBy(v, 1 / ZOOM_STEP))}>
              <ZoomOut aria-hidden />
            </Button>
            <Button type="button" variant="secondary" size="icon" aria-label={copy.zoomIn} onClick={() => adjust((v) => zoomBy(v, ZOOM_STEP))}>
              <ZoomIn aria-hidden />
            </Button>
            <Button type="button" variant="secondary" size="icon" aria-label={copy.rotate} onClick={() => adjust(rotate)}>
              <RotateCw aria-hidden />
            </Button>
            <Button type="button" variant="secondary" aria-pressed={active.view.invert} className="aria-pressed:border-primary aria-pressed:bg-primary-subtle" onClick={() => adjust((v) => ({ ...v, invert: !v.invert }))}>
              <Contrast aria-hidden />
              {copy.invert}
            </Button>
            <Button type="button" variant="ghost" onClick={() => adjust(() => DEFAULT_VIEW)}>
              <RotateCcw aria-hidden />
              {copy.reset}
            </Button>
          </div>
          <div className="grid min-w-0 gap-x-6 gap-y-2 sm:grid-cols-2">
            <RangeField id={`${ids}-brightness`} label={copy.brightness} min={0.3} max={2.5} step={0.05} value={active.view.brightness} onValueChange={(brightness) => adjust((v) => ({ ...v, brightness }))} />
            <RangeField id={`${ids}-contrast`} label={copy.contrast} min={0.3} max={3} step={0.05} value={active.view.contrast} onValueChange={(contrast) => adjust((v) => ({ ...v, contrast }))} />
          </div>
          {panels.length > 1 ? (
            <Checkbox id={`${ids}-linked`} label={copy.linked} checked={linked} onChange={(e) => setLinked(e.target.checked)} />
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-3 border-t border-border-subtle pt-3 sm:flex-row sm:items-end sm:justify-between">
          {!full ? (
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-end">
              {previous && !shown.has(previous.documentId) ? (
                <Button type="button" variant="secondary" onClick={() => add(previous)}>
                  {copy.previous}
                </Button>
              ) : null}
              {docsError ? (
                <div className="flex flex-wrap items-center gap-2">
                  <InlineError>{docsError}</InlineError>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDocsError(null);
                      setReloadKey((k) => k + 1);
                    }}
                  >
                    {copy.retry}
                  </Button>
                </div>
              ) : (
                <FormField htmlFor={`${ids}-add`} label={copy.compare} className="min-w-0 flex-1 sm:max-w-sm">
                  <NativeSelect
                    id={`${ids}-add`}
                    value=""
                    disabled={options.length === 0}
                    onChange={(e) => {
                      const doc = options.find((d) => d.id === e.target.value);
                      if (doc) add({ documentId: doc.id, title: doc.originalName, caption: documentCaption(doc, fmt) });
                    }}
                  >
                    <option value="">
                      {docs === null ? copy.loadingOptions : options.length === 0 ? copy.noOptions : copy.choose}
                    </option>
                    {options.map((d) => (
                      <option key={d.id} value={d.id}>
                        {[documentCaption(d, fmt), d.toothNumbers.join(', '), d.originalName].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              )}
            </div>
          ) : null}
          <div className="flex flex-col gap-1 sm:ml-auto sm:items-end">
            <Button type="button" variant="secondary" loading={exporting} aria-describedby={`${ids}-export`} onClick={() => void exportPng()}>
              <Download aria-hidden />
              {copy.exportPng}
            </Button>
            <p id={`${ids}-export`} className="max-w-[40ch] text-xs text-muted sm:text-right">
              {copy.exportHint}
            </p>
          </div>
        </div>
        {exportError ? <InlineError variant="summary">{exportError}</InlineError> : null}
      </DialogContent>
    </Dialog>
  );
}
