'use client';
import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowLeft, CheckCircle2, FileText, Save, Trash2 } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import {
  DEFAULT_PERIO_THRESHOLDS,
  PERIO_NOTES_MAX,
  deletePerioExam,
  finalizePerioExam,
  getPerioExam,
  perioReportPrintHref,
  savePerioMeasures,
  updatePerioNotes,
  type PerioExamDetail,
  type PerioSite,
  type PerioThresholds,
  perioErrorMessage,
} from '@/lib/perio/perio-api';
import {
  EMPTY_SITE,
  EMPTY_TOOTH,
  computeDraftIndices,
  draftFromExam,
  emptyDraft,
  legacyFurcationKeys,
  siteKey,
  toSavePayload,
  withAbsentTeeth,
  type DraftIndices,
  type PerioDraft,
  type SiteValues,
  type ToothValues,
} from '@/lib/perio/perio-grid';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import { AsyncSection, SectionSkeleton } from '@/components/shared/async-section';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { InlineError } from '@/components/errors/inline-error';
import { StatusBadge } from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/components/shared/form-field';
import { ExternalLink } from '@/components/shared/external-link';
import { PerioChart, createPerioKeyboard } from './perio-chart';
import { PerioKeyboardHelp } from './perio-keyboard-help';
import { loadAbsentTeeth } from '@/lib/perio/absent-teeth';
import { notifyError } from '@/components/errors/notify';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { readyFormat, type SedeFormatState } from '@/lib/locations/use-sede-format';
import { perioPercent } from '@/lib/perio/perio-percent';
import { SedeConfigError } from '@/components/locations/sede-config-error';

// DX-573: solo en un examen finalizado; llega en su propio trozo.
const PerioDiagnosisSection = dynamic(
  () => import('./perio-diagnosis-section').then((m) => m.PerioDiagnosisSection),
  { ssr: false, loading: () => <SectionSkeleton /> },
);

const copy = {
  back: 'Volver al histórico',
  loading: 'Cargando examen periodontal',
  loadError: 'No pudimos cargar el examen.',
  saveError: 'No pudimos guardar los cambios.',
  finalizeError: 'No pudimos finalizar el examen.',
  heading: (date: string) => `Examen del ${date}`,
  by: (name: string) => `Realizado por ${name}`,
  save: 'Guardar',
  saved: 'Cambios guardados',
  unsaved: 'Tienes cambios sin guardar.',
  finalize: 'Finalizar examen',
  finalizeTitle: '¿Finalizar el examen?',
  finalizeDescription:
    'Un examen finalizado no se puede modificar. Si luego hay que corregir algo, se registra un examen nuevo.',
  finalizeConfirm: 'Finalizar',
  finalizedElsewhere:
    'Este examen ya se finalizó en otra sesión: ahora se muestra en solo lectura.',
  deleteDraft: 'Eliminar borrador',
  deleteTitle: '¿Eliminar el borrador?',
  deleteDescription:
    'Se pierden las medidas cargadas en este borrador. Esta acción no se puede deshacer.',
  deleteConfirm: 'Eliminar',
  deleteError: 'No pudimos eliminar el borrador.',
  readOnly:
    'Examen finalizado: solo lectura. Para corregirlo, crea un examen nuevo desde el histórico.',
  leaveTitle: '¿Salir sin guardar?',
  leaveDescription: 'Los cambios que no guardaste se perderán.',
  leaveConfirm: 'Salir sin guardar',
  compare: (date: string) => `Comparar con el examen anterior (${date})`,
  noPrevious: 'No hay un examen anterior para comparar.',
  absentNote: (teeth: string) =>
    `Omitidos por estar ausentes en el odontograma: ${teeth}. Pulsa el número del diente para incluirlo.`,
  absentError:
    'No pudimos leer los dientes ausentes del odontograma: omítelos a mano o reintenta.',
  indicesHeading: 'Índices',
  indicesPrevious: 'Anterior',
  bop: 'Sangrado (BOP)',
  plaque: 'Placa',
  alert: (mm: number) => `Sitios ≥ ${mm} mm (alerta)`,
  severe: (mm: number) => `Sitios ≥ ${mm} mm (severo)`,
  notes: 'Notas del examen',
  notesHint: (max: number) => `Se guardan con «Guardar». Hasta ${max} caracteres.`,
  notesTooLong: (max: number) => `Las notas no pueden superar ${max} caracteres.`,
  notesHeading: 'Notas',
  report: 'Informe para el paciente',
  legend: (alert: number, severe: number) =>
    `Sondaje en ámbar: bolsa en alerta (≥ ${alert} mm). En rojo: bolsa severa (≥ ${severe} mm).`,
  examined: 'Sitios examinados',
  convention:
    'NIC = sondaje + recesión. Recesión positiva: margen gingival por debajo de la unión amelocementaria; negativa: por encima.',
};

interface PerioExamEditorProps {
  token: string;
  patientId: string;
  examId: string;
  /** El examen inmediatamente anterior (para comparar), si existe. */
  previous: { id: string; examDate: string } | null;
  onBack: () => void;
  /** El examen cambió (guardado o finalizado): el histórico se refresca. */
  onChanged: () => void;
  /** El borrador se eliminó: volver al histórico. */
  onDeleted: () => void;
  /** Formato de la sede de la pantalla (lo lee la pestaña): los porcentajes salen con él, o «—». */
  sedeFormat: SedeFormatState;
  /** El día del examen con el formato de la sede de la pantalla (DX-354b). */
  stamp: SedePainters;
}

function EditorSkeleton() {
  return (
    <div role="status" aria-label={copy.loading} className="flex flex-col gap-3">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-72 w-full" />
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

function cloneDraft(draft: PerioDraft): PerioDraft {
  return { sites: new Map(draft.sites), teeth: new Map(draft.teeth) };
}

function errorMessage(err: unknown, fallback: string): string {
  return perioErrorMessage(err, fallback);
}

/**
 * Editor de un examen periodontal (DX-007): las dos arcadas en rejilla con
 * captura rápida por teclado, NIC calculado, índices en vivo, comparación con
 * el examen anterior y «Guardar» / «Finalizar». Un examen FINAL se muestra en
 * solo lectura.
 */
export function PerioExamEditor({
  token,
  patientId,
  examId,
  previous,
  onBack,
  onChanged,
  onDeleted,
  sedeFormat,
  stamp,
}: PerioExamEditorProps) {
  const [exam, setExam] = useState<PerioExamDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [draft, setDraft] = useState<PerioDraft>(emptyDraft);
  const [dirtySites, setDirtySites] = useState<Set<string>>(new Set());
  const [dirtyTeeth, setDirtyTeeth] = useState<Set<number>>(new Set());
  // DX-066: notas editables del borrador (PATCH si es lo único que cambió).
  const [notes, setNotes] = useState('');
  const [notesDirty, setNotesDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [previousExam, setPreviousExam] = useState<PerioExamDetail | null>(null);
  const [previousError, setPreviousError] = useState<string | null>(null);
  const [absentTeeth, setAbsentTeeth] = useState<ReadonlySet<number>>(() => new Set());
  const [absentKey, setAbsentKey] = useState(0);
  // Las dos arcadas comparten el teclado: el recorrido en S pasa de una a otra.
  const keyboard = useRef(createPerioKeyboard());

  const readOnly = exam?.status === 'FINAL';
  // DX-403: en un borrador, los ausentes del odontograma salen omitidos por
  // defecto (sin fila propia en el examen); se guardan con el próximo guardado.
  const absentDefaults = useMemo(
    () => (readOnly ? { draft, implied: [] } : withAbsentTeeth(draft, absentTeeth)),
    [draft, absentTeeth, readOnly],
  );
  const shownDraft = absentDefaults.draft;
  const measuresDirty = dirtySites.size > 0 || dirtyTeeth.size > 0;
  const dirty = measuresDirty || notesDirty;
  const notesTooLong = notes.length > PERIO_NOTES_MAX;
  // Los umbrales de la clínica llegan con el detalle (se aplican al leer).
  const thresholds: PerioThresholds = exam?.thresholds ?? DEFAULT_PERIO_THRESHOLDS;
  // Mientras una escritura está en vuelo la rejilla no admite cambios: la
  // respuesta reemplaza el borrador y lo tecleado entretanto se perdería.
  const busy = saving || finalizing || deleting;

  const adopt = useCallback((detail: PerioExamDetail) => {
    setExam(detail);
    setDraft(draftFromExam(detail));
    setDirtySites(new Set());
    setDirtyTeeth(new Set());
    setNotes(detail.notes ?? '');
    setNotesDirty(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const detail = await getPerioExam(token, patientId, examId);
        if (cancelled) return;
        adopt(detail);
        setLoadError(null);
      } catch (err) {
        if (cancelled) return;
        setLoadError(errorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, patientId, examId, reloadKey, adopt]);

  // DX-403: los ausentes solo hacen falta para editar (un examen final es lo que se guardó).
  const draftExamId = exam?.id;
  const examIsDraft = exam?.status === 'DRAFT';
  useEffect(() => {
    if (!draftExamId || !examIsDraft) return;
    let cancelled = false;
    loadAbsentTeeth(token, patientId)
      .then((teeth) => {
        if (!cancelled) setAbsentTeeth(teeth);
      })
      .catch(() => {
        // Rung 3: la rejilla sigue siendo correcta; solo falta el atajo.
        if (!cancelled) {
          notifyError(copy.absentError, { onRetry: () => setAbsentKey((k) => k + 1) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, draftExamId, examIsDraft, absentKey]);

  // El examen anterior solo se pide al activar la comparación.
  useEffect(() => {
    if (!comparing || !previous || previousExam?.id === previous.id) return;
    let cancelled = false;
    getPerioExam(token, patientId, previous.id)
      .then((detail) => {
        if (!cancelled) {
          setPreviousExam(detail);
          setPreviousError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setPreviousError(errorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [comparing, previous, previousExam, token, patientId]);

  // Aviso del navegador al cerrar o recargar con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function changeSite(toothFdi: number, site: PerioSite, patch: Partial<SiteValues>) {
    const key = siteKey(toothFdi, site);
    setDraft((prev) => {
      const next = cloneDraft(prev);
      next.sites.set(key, { ...(prev.sites.get(key) ?? EMPTY_SITE), ...patch });
      return next;
    });
    setDirtySites((prev) => new Set(prev).add(key));
    setSavedNotice(false);
  }

  function changeTooth(toothFdi: number, patch: Partial<ToothValues>) {
    setDraft((prev) => {
      const next = cloneDraft(prev);
      next.teeth.set(toothFdi, {
        ...(prev.teeth.get(toothFdi) ?? EMPTY_TOOTH),
        ...patch,
      });
      return next;
    });
    setDirtyTeeth((prev) => new Set(prev).add(toothFdi));
    setSavedNotice(false);
  }

  /**
   * 409: otra sesión finalizó el examen. Se recarga y queda en solo lectura
   * con el aviso (lo no guardado ya no se puede guardar en este examen).
   */
  async function reloadAfterConflict(): Promise<void> {
    try {
      adopt(await getPerioExam(token, patientId, examId));
      setActionError(null);
      setNotice(copy.finalizedElsewhere);
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err, copy.loadError));
    }
  }

  function isConflict(err: unknown): boolean {
    return err instanceof ApiError && err.status === 409;
  }

  /** Guarda lo pendiente; `false` si falló (el error queda a la vista). */
  async function save(): Promise<boolean> {
    const implied = absentDefaults.implied;
    if (!dirty && implied.length === 0) return true;
    if (notesTooLong) {
      setActionError(copy.notesTooLong(PERIO_NOTES_MAX));
      return false;
    }
    setSaving(true);
    setActionError(null);
    try {
      const notesValue = notes.trim() === '' ? null : notes;
      const detail =
        !measuresDirty && implied.length === 0
          ? // Solo cambiaron las notas: PATCH (DX-066).
            await updatePerioNotes(token, patientId, examId, notesValue)
          : await savePerioMeasures(token, patientId, examId, {
              ...toSavePayload(
                shownDraft,
                // DX-066: una furca heredada en un sitio que ya no la admite
                // viaja con `null` (si no, la API daría 400).
                new Set([...dirtySites, ...legacyFurcationKeys(shownDraft)]),
                new Set([...dirtyTeeth, ...implied]),
              ),
              ...(notesDirty ? { notes: notesValue } : {}),
            });
      adopt(detail);
      setSavedNotice(true);
      onChanged();
      return true;
    } catch (err) {
      if (isConflict(err)) await reloadAfterConflict();
      else setActionError(errorMessage(err, copy.saveError));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function finalize() {
    setFinalizing(true);
    setActionError(null);
    try {
      // Lo pendiente se guarda antes: lo que se finaliza es lo que se ve.
      if (!(await save())) {
        setConfirmFinalize(false);
        return;
      }
      const detail = await finalizePerioExam(token, patientId, examId);
      adopt(detail);
      setConfirmFinalize(false);
      onChanged();
    } catch (err) {
      setConfirmFinalize(false);
      if (isConflict(err)) await reloadAfterConflict();
      else setActionError(errorMessage(err, copy.finalizeError));
    } finally {
      setFinalizing(false);
    }
  }

  async function removeDraft() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePerioExam(token, patientId, examId);
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      if (isConflict(err)) {
        setConfirmDelete(false);
        await reloadAfterConflict();
      } else {
        setDeleteError(errorMessage(err, copy.deleteError));
      }
    } finally {
      setDeleting(false);
    }
  }

  function requestBack() {
    if (dirty) setConfirmLeave(true);
    else onBack();
  }

  const indices = useMemo(() => computeDraftIndices(shownDraft, thresholds), [shownDraft, thresholds]);
  const absentSkipped = [...absentTeeth]
    .filter((fdi) => shownDraft.teeth.get(fdi)?.skipped)
    .sort((a, b) => a - b);

  const previousProbing = useMemo(() => {
    if (!comparing || !previousExam) return null;
    return new Map(
      previousExam.sites.map((s) => [siteKey(s.toothFdi, s.site), s.probingMm] as const),
    );
  }, [comparing, previousExam]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={requestBack}>
          <ArrowLeft aria-hidden />
          {copy.back}
        </Button>
      </div>

      <AsyncSection
        loading={loading}
        error={loadError}
        onRetry={() => setReloadKey((k) => k + 1)}
        skeleton={<EditorSkeleton />}
      >
        {exam ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-ink">
                    {copy.heading(stamp.civilDate(exam.examDate))}
                  </h2>
                  <StatusBadge kind="perioExam" status={exam.status} />
                </div>
                <p className="text-sm text-muted">{copy.by(exam.providerName)}</p>
                {readOnly && exam.notes ? (
                  <div className="mt-1 flex max-w-[68ch] flex-col gap-0.5">
                    <h3 className="text-xs font-semibold text-muted">{copy.notesHeading}</h3>
                    <p className="whitespace-pre-line text-sm text-ink">{exam.notes}</p>
                  </div>
                ) : null}
              </div>
              {readOnly ? (
                <Button asChild variant="secondary" className="w-full sm:w-auto">
                  <ExternalLink href={perioReportPrintHref(patientId, exam.id)}>
                    <FileText aria-hidden />
                    {copy.report}
                  </ExternalLink>
                </Button>
              ) : null}
              {!readOnly ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void save()}
                    loading={saving}
                    disabled={!dirty || finalizing || deleting}
                    className="w-full sm:w-auto"
                  >
                    <Save aria-hidden />
                    {copy.save}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setConfirmFinalize(true)}
                    disabled={busy}
                    className="w-full sm:w-auto"
                  >
                    <CheckCircle2 aria-hidden />
                    {copy.finalize}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDelete(true);
                    }}
                    disabled={busy}
                    className="w-full text-danger-text sm:w-auto"
                  >
                    <Trash2 aria-hidden />
                    {copy.deleteDraft}
                  </Button>
                </div>
              ) : null}
            </div>

            {readOnly ? (
              <p
                role="status"
                className="rounded-lg border border-border bg-surface-sunken px-4 py-3 text-sm text-ink"
              >
                {copy.readOnly}
              </p>
            ) : (
              <>
                <FormField
                  htmlFor={`perio-notes-${exam.id}`}
                  label={copy.notes}
                  hint={copy.notesHint(PERIO_NOTES_MAX)}
                  error={notesTooLong ? copy.notesTooLong(PERIO_NOTES_MAX) : null}
                  className="max-w-[68ch]"
                >
                  <Textarea
                    id={`perio-notes-${exam.id}`}
                    rows={2}
                    autoGrow
                    value={notes}
                    disabled={busy}
                    aria-invalid={notesTooLong || undefined}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setNotesDirty(e.target.value !== (exam.notes ?? ''));
                      setSavedNotice(false);
                    }}
                  />
                </FormField>
                <PerioKeyboardHelp />
              </>
            )}

            {readOnly ? (
              <PerioDiagnosisSection token={token} patientId={patientId} examId={exam.id} stamp={stamp} />
            ) : null}

            <div aria-live="polite" className="text-sm">
              {dirty ? (
                <p className="font-medium text-warning-text">{copy.unsaved}</p>
              ) : savedNotice ? (
                <p className="text-success-text">{copy.saved}</p>
              ) : null}
            </div>
            {actionError ? <InlineError variant="summary">{actionError}</InlineError> : null}
            {notice ? (
              <p role="status" className="text-sm font-medium text-warning-text">
                {notice}
              </p>
            ) : null}

            {previous ? (
              <Checkbox
                label={copy.compare(stamp.civilDate(previous.examDate))}
                checked={comparing}
                onChange={(e) => setComparing(e.target.checked)}
              />
            ) : (
              <p className="text-sm text-muted">{copy.noPrevious}</p>
            )}
            {comparing && previousError ? (
              <InlineError variant="summary">{previousError}</InlineError>
            ) : null}

            {sedeFormat.status === 'error' ? (
              <SedeConfigError
                kind="locale"
                variant="note"
                onRetry={sedeFormat.retry}
                description={sedeFormat.message}
                locationId={sedeFormat.locationId}
              />
            ) : null}
            <IndicesPanel
              current={indices}
              previous={comparing && previousExam ? previousExam.indices : null}
              fmt={readyFormat(sedeFormat)}
              thresholds={thresholds}
            />
            <p className="text-xs text-muted">{copy.legend(thresholds.pdAlertMm, thresholds.pdSevereMm)}</p>

            {!readOnly && absentSkipped.length > 0 ? (
              <p className="text-sm text-muted">{copy.absentNote(listTeeth(absentSkipped))}</p>
            ) : null}

            <PerioChart
              arch="upper"
              draft={shownDraft}
              readOnly={readOnly || busy}
              onSiteChange={changeSite}
              onToothChange={changeTooth}
              previousProbing={previousProbing}
              keyboard={keyboard}
              absentTeeth={absentTeeth}
              thresholds={thresholds}
            />
            <PerioChart
              arch="lower"
              draft={shownDraft}
              readOnly={readOnly || busy}
              onSiteChange={changeSite}
              onToothChange={changeTooth}
              previousProbing={previousProbing}
              keyboard={keyboard}
              absentTeeth={absentTeeth}
              thresholds={thresholds}
            />
            <p className="text-xs text-muted">{copy.convention}</p>
          </div>
        ) : null}
      </AsyncSection>

      <ConfirmDialog
        open={confirmFinalize}
        onOpenChange={setConfirmFinalize}
        title={copy.finalizeTitle}
        description={copy.finalizeDescription}
        confirmLabel={copy.finalizeConfirm}
        onConfirm={() => void finalize()}
        confirming={finalizing}
        destructive={false}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={copy.deleteTitle}
        description={copy.deleteDescription}
        confirmLabel={copy.deleteConfirm}
        onConfirm={() => void removeDraft()}
        confirming={deleting}
        error={deleteError}
      />
      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={copy.leaveTitle}
        description={copy.leaveDescription}
        confirmLabel={copy.leaveConfirm}
        onConfirm={() => {
          setConfirmLeave(false);
          onBack();
        }}
      />
    </div>
  );
}

/** «18», «18 y 28», «18, 28 y 48». */
function listTeeth(teeth: readonly number[]): string {
  if (teeth.length <= 1) return teeth.join('');
  return `${teeth.slice(0, -1).join(', ')} y ${teeth[teeth.length - 1]}`;
}

const INDEX_ROWS: {
  key: keyof DraftIndices;
  label: string | ((t: PerioThresholds) => string);
  percent?: boolean;
  lowerIsBetter: boolean;
}[] = [
  { key: 'bopPercent', label: copy.bop, percent: true, lowerIsBetter: true },
  {
    key: 'plaquePercent',
    label: copy.plaque,
    percent: true,
    lowerIsBetter: true,
  },
  { key: 'sitesAlertOrMore', label: (t) => copy.alert(t.pdAlertMm), lowerIsBetter: true },
  { key: 'sitesSevereOrMore', label: (t) => copy.severe(t.pdSevereMm), lowerIsBetter: true },
  { key: 'sitesExamined', label: copy.examined, lowerIsBetter: false },
];

function formatIndex(value: number, fmt: RegionalFormat | null, percent?: boolean): string {
  return percent ? perioPercent(value, fmt) : String(value);
}

/** Índices del examen en vivo; con comparación, también los del anterior. */
function IndicesPanel({
  current,
  previous,
  fmt,
  thresholds,
}: {
  current: DraftIndices;
  previous: DraftIndices | null;
  fmt: RegionalFormat | null;
  thresholds: PerioThresholds;
}) {
  return (
    <section
      aria-label={copy.indicesHeading}
      className="rounded-lg border border-border bg-surface p-4"
    >
      <h3 className="mb-3 text-sm font-semibold text-ink">{copy.indicesHeading}</h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {INDEX_ROWS.map((row) => {
          const now = current[row.key];
          const before = previous ? previous[row.key] : null;
          const better =
            before !== null && row.lowerIsBetter && now !== before ? now < before : null;
          return (
            <div key={row.key} className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted">
                {typeof row.label === 'function' ? row.label(thresholds) : row.label}
              </dt>
              <dd className="text-lg font-semibold tabular-nums text-ink">
                {formatIndex(now, fmt, row.percent)}
              </dd>
              {before !== null ? (
                <dd
                  className={
                    better === null
                      ? 'text-xs text-muted'
                      : better
                        ? 'text-xs text-success-text'
                        : 'text-xs text-danger-text'
                  }
                >
                  {copy.indicesPrevious}: {formatIndex(before, fmt, row.percent)}
                </dd>
              ) : null}
            </div>
          );
        })}
      </dl>
    </section>
  );
}
