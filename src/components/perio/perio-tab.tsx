'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Activity, GitCompareArrows, Plus } from 'lucide-react';
import {
  canManagePerioSettings,
  getPerioSettings,
  listPerioExams,
  type PerioExamDetail,
  type PerioExamSummary,
  type PerioThresholds,
  perioErrorMessage,
} from '@/lib/perio/perio-api';
import { finalExams, MIN_COMPARE } from '@/lib/perio/perio-comparison';
import { getTokenRole } from '@/lib/auth/token-role';
import { PERIO_SETTINGS_HREF } from '@/lib/perio/perio-roles';
import { notifyError } from '@/components/errors/notify';
import { SectionSkeleton } from '@/components/shared/async-section';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { perioPercent } from '@/lib/perio/perio-percent';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { AsyncSection } from '@/components/shared/async-section';
import { StatusBadge } from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { NewPerioExamModal } from './new-perio-exam-modal';
import { PerioExamEditor } from './perio-exam-editor';

// DX-066: la comparación (con su gráfico) llega en su propio trozo, al abrirla.
const PerioComparisonView = dynamic(
  () => import('./perio-comparison-view').then((m) => m.PerioComparisonView),
  { ssr: false, loading: () => <SectionSkeleton /> },
);

const copy = {
  heading: 'Periodontograma',
  support:
    'Sondaje, sangrado, placa, recesión y NIC por sitio. Cada examen queda en el histórico para seguir la evolución.',
  newExam: 'Nuevo examen',
  empty: 'Este paciente no tiene exámenes periodontales.',
  emptyHint: 'Crea el primero para registrar el sondaje de los seis sitios de cada diente.',
  loadError: 'No pudimos cargar los exámenes periodontales.',
  loading: 'Cargando exámenes periodontales',
  tableLabel: 'Histórico de exámenes periodontales',
  colDate: 'Fecha',
  colProvider: 'Profesional',
  colStatus: 'Estado',
  colBop: 'Sangrado',
  colPlaque: 'Placa',
  colDeep: (t: PerioThresholds | null) =>
    t ? `Sitios ≥${t.pdAlertMm} / ≥${t.pdSevereMm} mm` : 'Sitios en alerta / severos',
  compare: 'Comparar exámenes',
  compareHint: 'Para comparar hacen falta al menos dos exámenes finalizados.',
  thresholds: (t: PerioThresholds) => `Umbrales de la clínica: alerta ≥ ${t.pdAlertMm} mm · severo ≥ ${t.pdSevereMm} mm.`,
  changeThresholds: 'Cambiar umbrales',
  settingsError: 'No pudimos leer los umbrales de la clínica: se muestran los de fábrica.',
  open: (date: string) => `Abrir examen del ${date}`,
  openBare: 'Abrir examen',
  openShort: 'Abrir',
  deep: (d4: number, d6: number) => `${d4} / ${d6}`,
};

function ListSkeleton() {
  return (
    <div role="status" aria-label={copy.loading} className="flex flex-col gap-3">
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

interface PerioTabProps {
  token: string;
  patientId: string;
}

/**
 * Pestaña «Periodontograma» de la ficha (DX-007): histórico de exámenes con
 * sus índices y, al abrir uno, el editor de la rejilla. El examen anterior
 * (el siguiente en la lista, que va de más reciente a más antiguo) se ofrece
 * para comparar.
 */
export function PerioTab({ token, patientId }: PerioTabProps) {
  const [exams, setExams] = useState<PerioExamSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [openExamId, setOpenExamId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [thresholds, setThresholds] = useState<PerioThresholds | null>(null);
  const [settingsKey, setSettingsKey] = useState(0);
  const isAdmin = canManagePerioSettings(getTokenRole(token));
  // G1-B: los porcentajes van con el formato de la sede de la pantalla; sin él, «—» y el aviso.
  const sedeFormat = useSedeFormat(token);
  const fmt = readyFormat(sedeFormat);
  const pct = (value: number) => perioPercent(value, fmt);
  // DX-354b: el día del examen con el formato de la sede; el aviso (una vez) es el de `sedeFormat`, abajo.
  const stamp = useSedeStamp(token);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listPerioExams(token, patientId);
        if (cancelled) return;
        setExams(data);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(perioErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, patientId, reloadKey]);

  // DX-066: los umbrales de la clínica (cabecera de la lista y aviso). Si
  // fallan, la lista sigue siendo correcta (sus conteos ya vienen con ellos).
  useEffect(() => {
    let cancelled = false;
    getPerioSettings(token)
      .then((s) => {
        if (!cancelled) setThresholds(s);
      })
      .catch(() => {
        if (!cancelled) notifyError(copy.settingsError, { onRetry: () => setSettingsKey((k) => k + 1) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, settingsKey]);

  function handleCreated(exam: PerioExamDetail) {
    setReloadKey((k) => k + 1);
    setOpenExamId(exam.id);
  }

  if (comparing) {
    return (
      <PerioComparisonView
        token={token}
        patientId={patientId}
        exams={exams}
        stamp={stamp}
        sedeFormat={sedeFormat}
        onBack={() => setComparing(false)}
      />
    );
  }

  const canCompare = finalExams(exams).length >= MIN_COMPARE;

  if (openExamId) {
    const index = exams.findIndex((e) => e.id === openExamId);
    // Se compara con el FINAL anterior (más antiguo): un borrador intermedio
    // no es una referencia clínica. Recién creado y aún no recargado (-1): el
    // primer FINAL de la lista.
    const previous = exams.slice(index + 1).find((e) => e.status === 'FINAL') ?? null;
    return (
      <PerioExamEditor
        key={openExamId}
        token={token}
        patientId={patientId}
        examId={openExamId}
        previous={previous ? { id: previous.id, examDate: previous.examDate } : null}
        sedeFormat={sedeFormat}
        stamp={stamp}
        onBack={() => setOpenExamId(null)}
        onChanged={() => setReloadKey((k) => k + 1)}
        onDeleted={() => {
          setOpenExamId(null);
          setReloadKey((k) => k + 1);
        }}
      />
    );
  }

  function statusBadge(exam: PerioExamSummary) {
    return (
      <StatusBadge kind="perioExam" status={exam.status} />
    );
  }

  function openButton(exam: PerioExamSummary) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => setOpenExamId(exam.id)}
        aria-label={(() => {
          // Una etiqueta que se anuncia nunca lleva «—» (DESIGN.md): sin formato, solo «Abrir examen».
          const day = stamp.maybe.civilDate(exam.examDate);
          return day ? copy.open(day) : copy.openBare;
        })()}
        className="w-full sm:w-auto"
      >
        {copy.openShort}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-ink">{copy.heading}</h2>
          <p className="max-w-[68ch] text-sm text-muted">{copy.support}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {exams.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setComparing(true)}
              disabled={!canCompare}
              title={canCompare ? undefined : copy.compareHint}
              className="w-full sm:w-auto"
            >
              <GitCompareArrows aria-hidden />
              {copy.compare}
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={() => {
              setModalKey((k) => k + 1);
              setModalOpen(true);
            }}
            className="w-full sm:w-auto"
          >
            <Plus aria-hidden />
            {copy.newExam}
          </Button>
        </div>
      </div>
      {thresholds ? (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
          <span>{copy.thresholds(thresholds)}</span>
          {isAdmin ? (
            <Link href={PERIO_SETTINGS_HREF} className="font-medium text-primary-text underline-offset-2 hover:underline">
              {copy.changeThresholds}
            </Link>
          ) : null}
        </p>
      ) : null}
      {exams.length > 0 && !canCompare ? <p className="text-xs text-muted">{copy.compareHint}</p> : null}

      {sedeFormat.status === 'error' ? (
        <SedeConfigError kind="locale" variant="note" onRetry={sedeFormat.retry} description={sedeFormat.message} locationId={sedeFormat.locationId} />
      ) : null}

      <AsyncSection
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={exams.length === 0}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<Activity aria-hidden />}
        skeleton={<ListSkeleton />}
      >
        <table
          aria-label={copy.tableLabel}
          className="hidden w-full border-collapse overflow-hidden rounded-lg border border-border bg-surface text-sm text-ink md:table"
        >
          <thead>
            <tr className="border-b border-border bg-surface-sunken text-left">
              <th scope="col" className="px-4 py-3 font-medium text-muted">
                {copy.colDate}
              </th>
              <th scope="col" className="px-4 py-3 font-medium text-muted">
                {copy.colProvider}
              </th>
              <th scope="col" className="px-4 py-3 font-medium text-muted">
                {copy.colStatus}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium text-muted">
                {copy.colBop}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium text-muted">
                {copy.colPlaque}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium text-muted">
                {copy.colDeep(thresholds)}
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">{copy.openShort}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {exams.map((exam) => (
              <tr key={exam.id} className="border-b border-border-subtle last:border-0">
                <td className="px-4 py-3 tabular-nums">{stamp.civilDate(exam.examDate)}</td>
                <td className="px-4 py-3">{exam.providerName}</td>
                <td className="px-4 py-3">{statusBadge(exam)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {pct(exam.indices.bopPercent)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {pct(exam.indices.plaquePercent)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {copy.deep(exam.indices.sitesAlertOrMore, exam.indices.sitesSevereOrMore)}
                </td>
                <td className="px-4 py-3 text-right">{openButton(exam)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <ul aria-label={copy.tableLabel} className="flex flex-col gap-3 md:hidden">
          {exams.map((exam) => (
            <li
              key={exam.id}
              className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 text-sm text-ink"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium tabular-nums">{stamp.civilDate(exam.examDate)}</p>
                {statusBadge(exam)}
              </div>
              <p className="text-muted">{exam.providerName}</p>
              <p className="tabular-nums">
                {copy.colBop}: {pct(exam.indices.bopPercent)} · {copy.colPlaque}:{' '}
                {pct(exam.indices.plaquePercent)} · {copy.colDeep(thresholds)}:{' '}
                {copy.deep(exam.indices.sitesAlertOrMore, exam.indices.sitesSevereOrMore)}
              </p>
              {openButton(exam)}
            </li>
          ))}
        </ul>
      </AsyncSection>

      <NewPerioExamModal
        key={modalKey}
        open={modalOpen}
        onOpenChange={setModalOpen}
        token={token}
        patientId={patientId}
        hasPrevious={exams.length > 0}
        onCreated={handleCreated}
      />
    </div>
  );
}
