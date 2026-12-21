'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { ChevronLeft, FileX, Lock, Printer } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { usePrintDocumentTitle } from '@/lib/print/use-print-document-title';
import {
  STERILIZATION_HREF,
  getLoad,
  loadNumberLabel,
  type SterilizationLoad,
} from '@/lib/sterilization/sterilization-api';
import { statusLabel } from '@/lib/status/tones';
import { SectionError } from '@/components/errors/section-error';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';

export const loadLabelCopy = {
  toolbar: 'Acciones de la etiqueta',
  print: 'Imprimir etiquetas',
  back: 'Volver al libro',
  loading: 'Preparando la etiqueta…',
  loadError: 'No pudimos cargar la carga.',
  notFoundTitle: 'No encontramos esta carga.',
  notFoundHint: 'Ábrela desde Inventario › Esterilización.',
  forbiddenTitle: 'Tu rol no usa el libro de esterilización.',
  forbiddenHint: 'Lo llevan odontología, asistentes y administración.',
  copies: (n: number) => (n === 1 ? '1 etiqueta: una por paquete.' : `${n} etiquetas: una por paquete.`),
  notReleased: (status: string) => `Carga ${status.toLowerCase()}: no se usa en pacientes hasta liberarla.`,
  sterilized: 'Esterilizado',
  expires: 'Vence',
  documentTitle: (code: string) => `Etiqueta ${code}`,
  qrLabel: (code: string) => `Código ${code}`,
};
const copy = loadLabelCopy;
/** Una hoja A4 a tres columnas: más de 60 copias no caben y no hacen falta. */
const MAX_COPIES = 60;

/**
 * La etiqueta de una carga (DX-192) para hoja normal: el código `S1-A1-125`
 * (en texto y en QR, para escribirlo o escanearlo en la cita), el autoclave,
 * el día del ciclo y el vencimiento con el formato de la sede. Una copia por
 * paquete. Sin formato de la sede no se imprime (las fechas serían «—»).
 */
export function LoadLabelPrintView({
  token,
  loadId,
  allowed = true,
}: {
  token: string;
  loadId: string;
  allowed?: boolean;
}) {
  const [load, setLoad] = useState<SterilizationLoad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deniedByApi, setDeniedByApi] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const stamp = useSedeStamp(token, [load?.locationId]);
  const forbidden = !allowed || deniedByApi;

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    getLoad(token, loadId)
      .then((res) => {
        if (cancelled) return;
        setLoad(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setDeniedByApi(err instanceof ApiError && err.status === 403);
        setNotFound(err instanceof ApiError && (err.status === 404 || err.status === 400));
        setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, loadId, reloadKey, allowed]);

  const formatReady = load !== null && stamp.ready && stamp.notice === null;
  usePrintDocumentTitle('Etiqueta de esterilización', load ? copy.documentTitle(load.code) : null);
  const count = load ? Math.min(load.packageCount, MAX_COPIES) : 0;

  return (
    <div className="flex min-h-full flex-1 flex-col bg-surface-sunken print:min-h-0 print:bg-white">
      <div
        role="toolbar"
        aria-label={copy.toolbar}
        className="sticky top-0 z-10 flex flex-col gap-2 border-b border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between print:hidden"
      >
        <Button asChild variant="ghost" className="justify-start">
          <Link href={STERILIZATION_HREF}>
            <ChevronLeft aria-hidden />
            {copy.back}
          </Link>
        </Button>
        <Button type="button" onClick={() => window.print()} disabled={!formatReady}>
          <Printer aria-hidden />
          {copy.print}
        </Button>
      </div>

      <main className="flex-1 px-4 py-6 sm:py-8 print:p-0">
        {load ? (
          <div className="mx-auto flex w-full max-w-[210mm] flex-col gap-3 print:max-w-none">
            <SedeStampNote stamp={stamp} />
            <p className="text-sm text-muted print:hidden">
              {copy.copies(count)}
              {load.status !== 'RELEASED' ? ` ${copy.notReleased(statusLabel('sterilizationLoad', load.status))}` : ''}
            </p>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3 print:gap-2">
              {Array.from({ length: count }, (_, i) => (
                <li
                  key={i}
                  className="flex break-inside-avoid items-center gap-3 rounded-md border border-dashed border-border-input bg-surface p-3 text-ink print:rounded-none print:bg-white"
                >
                  <QRCodeSVG
                    value={load.code}
                    size={64}
                    role="img"
                    aria-label={copy.qrLabel(load.code)}
                    className="shrink-0"
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="t-id text-lg font-semibold leading-tight">{load.code}</p>
                    <p className="text-xs break-words">{`${load.sterilizerName} · ${loadNumberLabel(load.loadNumber)}`}</p>
                    <p className="text-xs tabular-nums">{`${copy.sterilized}: ${stamp.date(load.startedAt, load.locationId)}`}</p>
                    <p className="text-xs font-semibold tabular-nums">
                      {`${copy.expires}: ${stamp.civilDate(load.expiresOn, load.locationId)}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : forbidden ? (
          <div className="mx-auto max-w-xl py-8">
            <EmptyState
              role="status"
              icon={<Lock aria-hidden />}
              title={copy.forbiddenTitle}
              description={copy.forbiddenHint}
            />
          </div>
        ) : notFound ? (
          <div className="mx-auto max-w-xl py-8">
            <EmptyState
              role="status"
              icon={<FileX aria-hidden />}
              title={copy.notFoundTitle}
              description={copy.notFoundHint}
            />
          </div>
        ) : error ? (
          <div className="mx-auto max-w-xl py-8">
            <SectionError
              description={error}
              onRetry={() => {
                setError(null);
                setReloadKey((k) => k + 1);
              }}
            />
          </div>
        ) : (
          <p role="status" className="py-8 text-center text-sm text-muted">
            {copy.loading}
          </p>
        )}
      </main>
    </div>
  );
}
