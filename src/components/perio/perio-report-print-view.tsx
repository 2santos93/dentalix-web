'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, FileX, Printer } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import {
  getPerioExam,
  listPerioExams,
  perioErrorMessage,
  type PerioExamDetail,
} from '@/lib/perio/perio-api';
import { getPerioDiagnosis, type PerioDiagnosisVersion } from '@/lib/perio/perio-diagnosis-api';
import { getPatient } from '@/lib/patients/patients-api';
import { fetchClinicName } from '@/lib/clinic-branding';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { perioPercent } from '@/lib/perio/perio-percent';
import { usePrintDocumentTitle } from '@/lib/print/use-print-document-title';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { SectionError } from '@/components/errors/section-error';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { PerioReportDocument } from './perio-report-document';

export const perioReportViewCopy = {
  toolbar: 'Acciones del informe periodontal',
  print: 'Imprimir',
  back: 'Volver a la ficha',
  loading: 'Preparando el informe…',
  loadError: 'No pudimos cargar el informe periodontal.',
  notFoundTitle: 'No encontramos ese examen periodontal.',
  notFoundHint: 'Abre el informe desde la pestaña «Periodontograma» de la ficha.',
  draftTitle: 'El informe se imprime cuando el examen está finalizado.',
  draftHint: 'Finaliza el examen en el periodontograma y vuelve a abrir el informe.',
  documentTitle: (name: string) => `Informe periodontal · ${name}`,
};
const copy = perioReportViewCopy;

interface Loaded {
  exam: PerioExamDetail;
  previous: PerioExamDetail | null;
  diagnosis: PerioDiagnosisVersion | null;
  patientName: string;
  clinicName: string | null;
}

interface PerioReportPrintViewProps {
  token: string;
  patientId: string;
  examId: string;
}

/**
 * Vista imprimible del informe del periodontograma para el paciente (DX-066),
 * fuera del shell como la receta: una hoja A4 con el semáforo por sextante y
 * la comparación con el FINAL anterior. Solo de exámenes FINAL (un borrador
 * puede cambiar). La barra lleva `print:hidden`.
 */
export function PerioReportPrintView({ token, patientId, examId }: PerioReportPrintViewProps) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const stamp = useSedeStamp(token);
  const sedeFormat = useSedeFormat(token);
  const fmt = readyFormat(sedeFormat);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!examId) {
        setNotFound(true);
        return;
      }
      try {
        const [exam, list, patient, clinicName] = await Promise.all([
          getPerioExam(token, patientId, examId),
          listPerioExams(token, patientId),
          getPatient(token, patientId),
          fetchClinicName(),
        ]);
        // El FINAL anterior: la lista va de más reciente a más antiguo.
        const index = list.findIndex((e) => e.id === examId);
        const prevSummary = index >= 0 ? (list.slice(index + 1).find((e) => e.status === 'FINAL') ?? null) : null;
        const [previous, diagnosis] = await Promise.all([
          prevSummary ? getPerioExam(token, patientId, prevSummary.id) : null,
          // Un borrador no tiene diagnóstico (409).
          exam.status === 'FINAL' ? getPerioDiagnosis(token, patientId, examId) : null,
        ]);
        if (cancelled) return;
        setData({
          exam,
          previous,
          diagnosis: diagnosis?.current ?? null,
          patientName: `${patient.firstName} ${patient.lastName}`.trim(),
          clinicName,
        });
        setError(null);
        setNotFound(false);
      } catch (err) {
        if (cancelled) return;
        // 404/400: reintentar no lo arregla → aviso, no error con reintento.
        setNotFound(err instanceof ApiError && (err.status === 404 || err.status === 400));
        setError(perioErrorMessage(err, copy.loadError));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, patientId, examId, reloadKey]);

  usePrintDocumentTitle('Informe periodontal', data ? copy.documentTitle(data.patientName) : null);

  const draft = data !== null && data.exam.status !== 'FINAL';
  const ready = data !== null && !draft && fmt !== null;
  const backHref = `/patients/${encodeURIComponent(patientId)}?tab=perio`;

  return (
    <div className="perio-report-print-page flex min-h-full flex-1 flex-col bg-surface-sunken print:min-h-0 print:bg-white">
      <div
        role="toolbar"
        aria-label={copy.toolbar}
        className="sticky top-0 z-10 flex flex-col gap-2 border-b border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between print:hidden"
      >
        <Button asChild variant="ghost" className="justify-start">
          <Link href={backHref}>
            <ChevronLeft aria-hidden />
            {copy.back}
          </Link>
        </Button>
        <Button type="button" onClick={() => window.print()} disabled={!ready}>
          <Printer aria-hidden />
          {copy.print}
        </Button>
      </div>

      <main className="flex-1 px-0 py-0 sm:px-4 sm:py-8 print:p-0">
        {sedeFormat.status === 'error' ? (
          <div className="mx-auto mb-3 w-full max-w-[180mm] px-4 sm:px-0 print:hidden">
            <SedeConfigError
              kind="locale"
              variant="note"
              onRetry={sedeFormat.retry}
              description={sedeFormat.message}
              locationId={sedeFormat.locationId}
            />
          </div>
        ) : null}
        {data && !draft ? (
          <div className="mx-auto w-full max-w-[180mm] shadow-sm print:max-w-none print:shadow-none">
            <PerioReportDocument
              clinicName={data.clinicName}
              patientName={data.patientName}
              exam={data.exam}
              previous={data.previous}
              diagnosis={data.diagnosis}
              thresholds={data.exam.thresholds}
              civilDate={(day) => stamp.civilDate(day)}
              percent={(n) => perioPercent(n, fmt)}
            />
          </div>
        ) : draft ? (
          <div className="mx-auto max-w-xl px-4 py-8">
            <EmptyState role="status" icon={<FileX aria-hidden />} title={copy.draftTitle} description={copy.draftHint} />
          </div>
        ) : notFound ? (
          <div className="mx-auto max-w-xl px-4 py-8">
            <EmptyState
              role="status"
              icon={<FileX aria-hidden />}
              title={copy.notFoundTitle}
              description={copy.notFoundHint}
            />
          </div>
        ) : error ? (
          <div className="mx-auto max-w-xl px-4 py-8">
            <SectionError
              description={error}
              onRetry={() => {
                setError(null);
                setReloadKey((k) => k + 1);
              }}
            />
          </div>
        ) : (
          <p role="status" className="px-4 py-8 text-center text-sm text-muted">
            {copy.loading}
          </p>
        )}
      </main>
    </div>
  );
}
