'use client';
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import {
  BONE_LOSS_PERCENT_MAX,
  PERIO_ADDENDUM_REASON_MAX,
  PERIO_ADDENDUM_REASON_MIN,
  TEETH_LOST_MAX,
  confirmPerioDiagnosis,
  suggestPerioDiagnosis,
  type PerioDiagnosis,
  type PerioDiagnosisAnamnesis,
  type PerioDiagnosisInputs,
} from '@/lib/perio/perio-diagnosis-api';
import {
  EXTENT_LABEL,
  GRADES,
  MISSING_LABEL,
  STAGES,
  suggestionText,
  type PerioCondition,
  type PerioExtent,
  type PerioGrade,
  type PerioStage,
} from '@/lib/perio/perio-diagnosis';
import { perioErrorMessage } from '@/lib/perio/perio-api';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import { FormField } from '@/components/shared/form-field';
import { InlineError } from '@/components/errors/inline-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { PerioDiagnosisReasons } from './perio-diagnosis-reasons';

const copy = {
  inputsHeading: 'Datos que el examen no tiene',
  inputsHint: 'Contesta lo que sepas: lo que quede sin dato no se supone.',
  noData: 'Sin dato',
  yes: 'Sí',
  no: 'No',
  boneLoss: 'Pérdida ósea en la radiografía (%)',
  boneLossHint: 'Del diente más afectado, sobre la longitud de la raíz.',
  boneLossError: `Escribe un número entero de 0 a ${BONE_LOSS_PERCENT_MAX}, o déjalo vacío.`,
  teethLost: 'Dientes perdidos por periodontitis',
  teethLostHint: 'Cuenta también los que ya no se pueden salvar.',
  teethLostError: `Escribe un número entero de 0 a ${TEETH_LOST_MAX}, o déjalo vacío.`,
  vertical: 'Pérdida ósea vertical de 3 mm o más',
  complex: 'Necesita rehabilitación compleja',
  complexHint: 'No mastica bien, la mordida se ha colapsado o los dientes se han desplazado.',
  smoking: 'Tabaco',
  smokingOptions: {
    NON_SMOKER: 'No fuma',
    LESS_THAN_10: 'Menos de 10 cigarrillos al día',
    TEN_OR_MORE: '10 cigarrillos o más al día',
  } satisfies Record<NonNullable<PerioDiagnosisInputs['smoking']>, string>,
  diabetes: 'Diabetes',
  diabetesOptions: {
    NO_DIABETES: 'No tiene diabetes',
    HBA1C_BELOW_7: 'HbA1c por debajo del 7 %',
    HBA1C_7_OR_MORE: 'HbA1c del 7 % o más',
  } satisfies Record<NonNullable<PerioDiagnosisInputs['diabetes']>, string>,
  anamnesis: {
    smokes: 'La anamnesis dice que fuma.',
    smokesPerDay: (n: number) => `La anamnesis dice que fuma ${n} al día.`,
    smokesNot: 'La anamnesis dice que no fuma.',
    diabetic: 'La anamnesis dice que tiene diabetes: falta su HbA1c.',
    diabeticNot: 'La anamnesis dice que no tiene diabetes.',
    none: 'La anamnesis no lo dice.',
  },
  suggestionHeading: 'Sugerencia',
  recalculating: 'Recalculando la sugerencia…',
  recalcError: 'No pudimos recalcular la sugerencia.',
  retry: 'Reintentar',
  missing: (items: string) => `Sin contestar: ${items}.`,
  use: 'Usar la sugerencia',
  decisionHeading: 'Tu diagnóstico',
  choose: 'Elige…',
  condition: 'Diagnóstico',
  conditionOptions: {
    PERIODONTITIS: 'Periodontitis',
    NO_PERIODONTITIS: 'Sin periodontitis',
  } satisfies Record<PerioCondition, string>,
  stage: 'Estadio',
  extent: 'Extensión',
  grade: 'Grado',
  required: 'Elige una opción.',
  reason: 'Motivo del cambio',
  reasonHint: `El diagnóstico anterior se conserva. Mínimo ${PERIO_ADDENDUM_REASON_MIN} caracteres.`,
  reasonError: `Escribe el motivo, con al menos ${PERIO_ADDENDUM_REASON_MIN} caracteres.`,
  confirm: 'Confirmar diagnóstico',
  saveAddendum: 'Guardar adenda',
  cancel: 'Cancelar',
  saveError: 'No pudimos guardar el diagnóstico. Intenta de nuevo.',
  reload: 'Recargar el diagnóstico',
};

/** Espera tras la última tecla antes de pedir la sugerencia. */
export const SUGGESTION_DELAY_MS = 350;

interface Answers extends Omit<PerioDiagnosisInputs, 'boneLossPercent' | 'teethLostPerio'> {
  boneLossPercent: string;
  teethLostPerio: string;
}

interface Decision {
  condition: PerioCondition | '';
  stage: PerioStage | '';
  extent: PerioExtent | '';
  grade: PerioGrade | '';
}

/** `null` = sin dato; `undefined` = no es un entero en rango. */
function parseWhole(text: string, max: number): number | null | undefined {
  const clean = text.trim();
  if (clean === '') return null;
  return /^\d{1,3}$/.test(clean) && Number(clean) <= max ? Number(clean) : undefined;
}

function toInputs(answers: Answers): PerioDiagnosisInputs | null {
  const boneLossPercent = parseWhole(answers.boneLossPercent, BONE_LOSS_PERCENT_MAX);
  const teethLostPerio = parseWhole(answers.teethLostPerio, TEETH_LOST_MAX);
  if (boneLossPercent === undefined || teethLostPerio === undefined) return null;
  return { ...answers, boneLossPercent, teethLostPerio };
}

const wholeText = (value: number | null): string => (value === null ? '' : String(value));

function smokingHint(a: PerioDiagnosisAnamnesis): string {
  if (a.smoking === 'NO') return copy.anamnesis.smokesNot;
  if (a.smoking !== 'SI') return copy.anamnesis.none;
  return a.cigarettesPerDay ? copy.anamnesis.smokesPerDay(a.cigarettesPerDay) : copy.anamnesis.smokes;
}

function diabetesHint(a: PerioDiagnosisAnamnesis): string {
  if (a.diabetes === 'NO') return copy.anamnesis.diabeticNot;
  return a.diabetes === 'SI' ? copy.anamnesis.diabetic : copy.anamnesis.none;
}

/** Selector con sus opciones por valor; la primera es «sin elegir». */
function ChoiceField<V extends string>({
  id,
  label,
  hint,
  error,
  empty,
  options,
  value,
  onChange,
  required = false,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  empty: string;
  options: readonly (readonly [V, string])[];
  value: V | '';
  onChange: (value: V | '') => void;
  required?: boolean;
}) {
  return (
    <FormField htmlFor={id} label={label} hint={hint} error={error}>
      <NativeSelect
        id={id}
        value={value}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(options.find(([v]) => v === e.target.value)?.[0] ?? '')}
      >
        <option value="">{empty}</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </NativeSelect>
    </FormField>
  );
}

const YES_NO = [
  ['yes', copy.yes],
  ['no', copy.no],
] as const;
const fromBoolean = (v: boolean | null) => (v === null ? '' : v ? 'yes' : 'no');
const toBoolean = (v: 'yes' | 'no' | '') => (v === '' ? null : v === 'yes');
const entries = <V extends string>(labels: Record<V, string>) => Object.entries(labels) as [V, string][];

interface PerioDiagnosisFormProps {
  token: string;
  patientId: string;
  data: PerioDiagnosis;
  stamp: SedePainters;
  onSaved: (saved: PerioDiagnosis) => void;
  /** Otra persona guardó antes: hay que ver lo suyo. */
  onReload: () => void;
  /** Solo al cambiar uno confirmado. */
  onCancel: (() => void) | null;
}

/**
 * Confirmar el diagnóstico (DX-573): los datos que faltan, la sugerencia que
 * sale de ellos con su porqué, y lo que decide el profesional. La decisión
 * empieza vacía: la sugerencia solo pasa a ella si la elige.
 */
export function PerioDiagnosisForm({
  token,
  patientId,
  data,
  stamp,
  onSaved,
  onReload,
  onCancel,
}: PerioDiagnosisFormProps) {
  const { examId, current, anamnesis } = data;
  const id = (name: string) => `perio-dx-${examId}-${name}`;
  const [answers, setAnswers] = useState<Answers>(() => ({
    ...data.inputs,
    boneLossPercent: wholeText(data.inputs.boneLossPercent),
    teethLostPerio: wholeText(data.inputs.teethLostPerio),
  }));
  const [suggestion, setSuggestion] = useState(data.suggestion);
  // Los datos por los que falta preguntar (cambian con cada respuesta).
  const [pending, setPending] = useState<PerioDiagnosisInputs | null>(null);
  const [recalcError, setRecalcError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>({
    condition: current?.condition ?? '',
    stage: current?.stage ?? '',
    extent: current?.extent ?? '',
    grade: current?.grade ?? '',
  });
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ text: string; conflict: boolean } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      suggestPerioDiagnosis(token, patientId, examId, pending)
        .then((next) => {
          if (cancelled) return;
          setSuggestion(next.suggestion);
          setPending(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setRecalcError(perioErrorMessage(err, copy.recalcError));
        });
    }, SUGGESTION_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pending, token, patientId, examId]);

  function answer(patch: Partial<Answers>) {
    const next = { ...answers, ...patch };
    setAnswers(next);
    setRecalcError(null);
    const inputs = toInputs(next);
    if (inputs) setPending(inputs);
  }

  const inputs = toInputs(answers);
  const boneLossError =
    parseWhole(answers.boneLossPercent, BONE_LOSS_PERCENT_MAX) === undefined ? copy.boneLossError : null;
  const teethLostError = parseWhole(answers.teethLostPerio, TEETH_LOST_MAX) === undefined ? copy.teethLostError : null;
  const isCase = decision.condition === 'PERIODONTITIS';
  const missing = (value: string) => (submitted && value === '' ? copy.required : null);
  const reasonError =
    submitted && current && reason.trim().length < PERIO_ADDENDUM_REASON_MIN ? copy.reasonError : null;
  const stale = pending !== null || inputs === null;

  function useSuggestion() {
    setDecision(
      suggestion.outcome === 'NO_CASE'
        ? { condition: 'NO_PERIODONTITIS', stage: '', extent: '', grade: '' }
        : {
            condition: 'PERIODONTITIS',
            stage: suggestion.stage ?? '',
            extent: suggestion.extent ?? '',
            grade: suggestion.grade ?? '',
          },
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setSaveError(null);
    const { condition, stage, extent, grade } = decision;
    const incomplete = condition === '' || (isCase && (!stage || !extent || !grade));
    const badReason = current !== null && reason.trim().length < PERIO_ADDENDUM_REASON_MIN;
    if (!inputs || incomplete || badReason) {
      // Tras pintar los errores, el foco va al primero.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSaving(true);
    try {
      const saved = await confirmPerioDiagnosis(token, patientId, examId, {
        expectedVersion: current?.version ?? 0,
        condition,
        stage: isCase ? stage || null : null,
        extent: isCase ? extent || null : null,
        grade: isCase ? grade || null : null,
        inputs,
        ...(current ? { reason: reason.trim() } : {}),
      });
      onSaved(saved);
    } catch (err) {
      setSaveError({
        text: perioErrorMessage(err, copy.saveError),
        conflict: err instanceof ApiError && err.status === 409,
      });
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="text-sm font-semibold text-ink">{copy.inputsHeading}</legend>
        <p className="text-sm text-muted">{copy.inputsHint}</p>
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField htmlFor={id('bone')} label={copy.boneLoss} hint={copy.boneLossHint} error={boneLossError}>
            <Input
              id={id('bone')}
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              value={answers.boneLossPercent}
              aria-invalid={boneLossError ? true : undefined}
              onChange={(e) => answer({ boneLossPercent: e.target.value })}
            />
          </FormField>
          <FormField htmlFor={id('lost')} label={copy.teethLost} hint={copy.teethLostHint} error={teethLostError}>
            <Input
              id={id('lost')}
              inputMode="numeric"
              autoComplete="off"
              maxLength={2}
              value={answers.teethLostPerio}
              aria-invalid={teethLostError ? true : undefined}
              onChange={(e) => answer({ teethLostPerio: e.target.value })}
            />
          </FormField>
          <ChoiceField
            id={id('vertical')}
            label={copy.vertical}
            empty={copy.noData}
            options={YES_NO}
            value={fromBoolean(answers.verticalBoneLoss)}
            onChange={(v) => answer({ verticalBoneLoss: toBoolean(v) })}
          />
          <ChoiceField
            id={id('complex')}
            label={copy.complex}
            hint={copy.complexHint}
            empty={copy.noData}
            options={YES_NO}
            value={fromBoolean(answers.complexRehabilitation)}
            onChange={(v) => answer({ complexRehabilitation: toBoolean(v) })}
          />
          <ChoiceField
            id={id('smoking')}
            label={copy.smoking}
            hint={smokingHint(anamnesis)}
            empty={copy.noData}
            options={entries(copy.smokingOptions)}
            value={answers.smoking ?? ''}
            onChange={(v) => answer({ smoking: v || null })}
          />
          <ChoiceField
            id={id('diabetes')}
            label={copy.diabetes}
            hint={diabetesHint(anamnesis)}
            empty={copy.noData}
            options={entries(copy.diabetesOptions)}
            value={answers.diabetes ?? ''}
            onChange={(v) => answer({ diabetes: v || null })}
          />
        </div>
      </fieldset>

      <section
        aria-labelledby={id('suggestion')}
        aria-busy={stale || undefined}
        className="flex flex-col gap-3 rounded-lg bg-surface-sunken p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <h4 id={id('suggestion')} className="text-sm text-muted">
              {copy.suggestionHeading}
            </h4>
            <p role="status" className="text-base font-semibold text-ink">
              {pending && !recalcError ? copy.recalculating : suggestionText(suggestion)}
            </p>
          </div>
          {suggestion.outcome === 'INSUFFICIENT' ? null : (
            <Button
              type="button"
              variant="secondary"
              onClick={useSuggestion}
              disabled={stale}
              className="w-full sm:w-auto"
            >
              {copy.use}
            </Button>
          )}
        </div>
        {recalcError ? (
          <div className="flex flex-wrap items-center gap-2">
            <InlineError>{recalcError}</InlineError>
            <Button type="button" variant="secondary" size="sm" onClick={() => answer({})}>
              {copy.retry}
            </Button>
          </div>
        ) : null}
        <PerioDiagnosisReasons suggestion={suggestion} stamp={stamp} />
        {suggestion.missing.length > 0 ? (
          <p className="text-sm text-muted">
            {copy.missing(suggestion.missing.map((m) => MISSING_LABEL[m]).join(', '))}
          </p>
        ) : null}
      </section>

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-3 text-sm font-semibold text-ink">{copy.decisionHeading}</legend>
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ChoiceField
            id={id('condition')}
            label={copy.condition}
            empty={copy.choose}
            options={entries(copy.conditionOptions)}
            value={decision.condition}
            error={missing(decision.condition)}
            required
            onChange={(condition) => setDecision((d) => ({ ...d, condition }))}
          />
          {isCase ? (
            <>
              <ChoiceField
                id={id('stage')}
                label={copy.stage}
                empty={copy.choose}
                options={STAGES.map((s) => [s, s] as const)}
                value={decision.stage}
                error={missing(decision.stage)}
                required
                onChange={(stage) => setDecision((d) => ({ ...d, stage }))}
              />
              <ChoiceField
                id={id('extent')}
                label={copy.extent}
                empty={copy.choose}
                options={entries(EXTENT_LABEL)}
                value={decision.extent}
                error={missing(decision.extent)}
                required
                onChange={(extent) => setDecision((d) => ({ ...d, extent }))}
              />
              <ChoiceField
                id={id('grade')}
                label={copy.grade}
                empty={copy.choose}
                options={GRADES.map((g) => [g, g] as const)}
                value={decision.grade}
                error={missing(decision.grade)}
                required
                onChange={(grade) => setDecision((d) => ({ ...d, grade }))}
              />
            </>
          ) : null}
        </div>
        {current ? (
          <FormField
            htmlFor={id('reason')}
            label={copy.reason}
            hint={copy.reasonHint}
            error={reasonError}
            className="max-w-[68ch]"
          >
            <Textarea
              id={id('reason')}
              rows={2}
              autoGrow
              maxLength={PERIO_ADDENDUM_REASON_MAX}
              value={reason}
              aria-required="true"
              aria-invalid={reasonError ? true : undefined}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
        ) : null}
      </fieldset>

      {saveError ? (
        <div className="flex flex-col items-start gap-2">
          <InlineError variant="summary">{saveError.text}</InlineError>
          {saveError.conflict ? (
            <Button type="button" variant="secondary" size="sm" onClick={onReload}>
              {copy.reload}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" loading={saving} disabled={pending !== null} className="w-full sm:w-auto">
          {current ? copy.saveAddendum : copy.confirm}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={saving} className="w-full sm:w-auto">
            {copy.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
