'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, FlaskConical, Printer, Users, XCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { SedeStamp } from '@/lib/locations/sede-stamp';
import {
  BI_CORRECTION_REASON_MAX,
  CHECK_RESULT_LABELS,
  LOAD_REJECT_REASON_MAX,
  loadNumberLabel,
  recordBiologicalResult,
  rejectLoad,
  releaseLoad,
  sterilizationAffectedHref,
  sterilizationLabelHref,
  type SterilizationLoad,
} from '@/lib/sterilization/sterilization-api';
import { InlineError } from '@/components/errors/inline-error';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { Button, buttonVariants } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';

export const loadDetailCopy = {
  title: (code: string) => `Carga ${code}`,
  sterilizer: 'Autoclave',
  startedAt: 'Inicio del ciclo',
  program: 'Programa',
  parameters: 'Tiempo · temperatura · presión',
  parametersValue: (minutes: string, temperature: string, pressure: string | null) =>
    `${minutes} min · ${temperature} °C${pressure ? ` · ${pressure} bar` : ''}`,
  physical: 'Parámetros físicos',
  chemical: 'Indicador químico',
  biological: 'Indicador biológico',
  biologicalBy: (name: string | null, at: string) => (name ? `${at} · ${name}` : at),
  implants: 'Implantables',
  implantsYes: 'Sí: necesita biológico negativo',
  implantsNo: 'No',
  packages: 'Paquetes',
  contents: 'Contenido',
  expires: 'Vence el',
  expired: 'Vencida',
  responsible: 'Responsable',
  decided: 'Decisión',
  decidedBy: (name: string | null, at: string) => (name ? `${at} · ${name}` : at),
  rejectionReason: 'Motivo del rechazo',
  uses: 'Usada en citas',
  usesValue: (n: number) => (n === 1 ? '1 paquete' : `${n} paquetes`),
  release: 'Liberar',
  reject: 'Rechazar',
  recordBi: 'Registrar biológico',
  correctBi: 'Corregir biológico',
  printLabel: 'Imprimir etiqueta',
  affected: 'Ver pacientes afectados',
  immutable: 'Una carga liberada o rechazada no se edita: los cambios del biológico quedan como un nuevo registro.',
  positiveWarning:
    'Indicador biológico positivo: la carga está rechazada. Revisa a qué pacientes se usaron sus paquetes y los de las cargas anteriores del mismo autoclave.',
  released: 'Carga liberada.',
  rejected: 'Carga rechazada.',
  biRecorded: 'Indicador biológico registrado.',
  releaseError: 'No pudimos liberar la carga. Intenta de nuevo.',
  // Rechazar
  rejectTitle: 'Rechazar la carga',
  rejectDescription: 'La carga no se podrá usar en ninguna cita. Queda en el libro con el motivo.',
  rejectReason: 'Motivo',
  rejectReasonHint: 'Qué falló. Sin datos de pacientes.',
  rejectReasonRequired: 'Escribe el motivo del rechazo.',
  rejectSubmit: 'Rechazar la carga',
  rejectError: 'No pudimos rechazar la carga. Intenta de nuevo.',
  // Biológico
  biTitle: 'Indicador biológico',
  biDescription: 'La lectura tras la incubación. Positivo rechaza la carga, aunque ya estuviera liberada.',
  biResult: 'Resultado',
  biNegative: 'Negativo',
  biNegativeHint: 'Sin crecimiento: la esterilización fue eficaz.',
  biPositive: 'Positivo',
  biPositiveHint: 'Hubo crecimiento: la carga no era estéril.',
  biResultRequired: 'Elige el resultado.',
  biCorrectionReason: 'Motivo de la corrección',
  biCorrectionHint: 'Ya había una lectura: el motivo queda en la auditoría con tu nombre.',
  biCorrectionRequired: 'Escribe el motivo de la corrección.',
  biSubmit: 'Registrar resultado',
  biError: 'No pudimos registrar el indicador biológico. Intenta de nuevo.',
};
const copy = loadDetailCopy;

/** La lectura ya hecha (NEGATIVE o POSITIVE): cambiarla exige motivo. */
function hasReading(load: SterilizationLoad): boolean {
  return load.biologicalResult === 'NEGATIVE' || load.biologicalResult === 'POSITIVE';
}

/**
 * La carga del libro (DX-192): sus datos, liberar, rechazar, registrar o
 * corregir el biológico, la etiqueta y, para ADMIN con biológico positivo, la
 * lista de afectados. Lo registrado no se edita: los botones solo crean
 * eventos nuevos en la API.
 */
export function LoadDetailDialog({
  token,
  load,
  stamp,
  isAdmin,
  onOpenChange,
  onChanged,
}: {
  token: string;
  load: SterilizationLoad | null;
  stamp: SedeStamp;
  isAdmin: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: (load: SterilizationLoad, message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [recordingBi, setRecordingBi] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [prevId, setPrevId] = useState(load?.id ?? null);
  if ((load?.id ?? null) !== prevId) {
    setPrevId(load?.id ?? null);
    setActionError(null);
    setNotice(null);
  }

  async function release() {
    if (!load) return;
    setBusy(true);
    setActionError(null);
    try {
      const next = await releaseLoad(token, load.id);
      setNotice(copy.released);
      onChanged(next, copy.released);
    } catch (err) {
      setActionError(apiErrorMessage(err, { fallback: copy.releaseError }));
    } finally {
      setBusy(false);
    }
  }

  if (!load) return null;
  const at = (iso: string | null) => stamp.dateTime(iso, load.locationId);
  const number = (value: number, digits: number) =>
    stamp.fmtOf(load.locationId)?.number(value, { min: 0, max: digits }) ?? String(value);
  const quarantine = load.status === 'QUARANTINE';

  return (
    <>
      <Dialog open={!rejecting && !recordingBi} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl" fullScreenOnMobile>
          <DialogHeader>
            <DialogTitle className="t-id">{copy.title(load.code)}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge kind="sterilizationLoad" status={load.status} />
                <StatusBadge kind="sterilizationBi" status={load.biologicalResult} />
                <span>{`${loadNumberLabel(load.loadNumber)} · ${load.locationName}`}</span>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
              {notice}
            </p>
            {load.biologicalResult === 'POSITIVE' ? (
              <Callout tone="danger" title={copy.positiveWarning}>
                {isAdmin ? (
                  <Link
                    href={sterilizationAffectedHref(load.id)}
                    className="text-primary-text underline underline-offset-4"
                  >
                    {copy.affected}
                  </Link>
                ) : null}
              </Callout>
            ) : quarantine && load.releaseBlocker ? (
              <Callout tone="warning">{load.releaseBlocker.message}</Callout>
            ) : null}
            <DescriptionList>
              <DescriptionItem
                label={copy.sterilizer}
              >{`${load.sterilizerCode} · ${load.sterilizerName}`}</DescriptionItem>
              <DescriptionItem label={copy.startedAt} numeric>
                {at(load.startedAt)}
              </DescriptionItem>
              <DescriptionItem label={copy.program}>{load.program}</DescriptionItem>
              <DescriptionItem label={copy.parameters} numeric>
                {copy.parametersValue(
                  number(load.durationMinutes, 1),
                  number(load.temperatureC, 1),
                  load.pressureBar === null ? null : number(load.pressureBar, 2),
                )}
              </DescriptionItem>
              <DescriptionItem label={copy.physical}>{CHECK_RESULT_LABELS[load.physicalResult]}</DescriptionItem>
              <DescriptionItem label={copy.chemical}>{CHECK_RESULT_LABELS[load.chemicalResult]}</DescriptionItem>
              <DescriptionItem label={copy.biological} numeric>
                {load.biologicalResultAt
                  ? copy.biologicalBy(load.biologicalResultByName, at(load.biologicalResultAt))
                  : null}
                {load.biologicalResultAt ? null : <StatusBadge kind="sterilizationBi" status={load.biologicalResult} />}
              </DescriptionItem>
              <DescriptionItem label={copy.implants}>
                {load.containsImplants ? copy.implantsYes : copy.implantsNo}
              </DescriptionItem>
              <DescriptionItem label={copy.packages} numeric>
                {load.packageCount}
              </DescriptionItem>
              <DescriptionItem
                label={copy.expires}
                numeric
                valueClassName={load.expired ? 'text-danger-text' : undefined}
              >
                {load.expired
                  ? `${stamp.civilDate(load.expiresOn, load.locationId)} · ${copy.expired}`
                  : stamp.civilDate(load.expiresOn, load.locationId)}
              </DescriptionItem>
              <DescriptionItem label={copy.contents} wide>
                <span className="whitespace-pre-line break-words">{load.contents}</span>
              </DescriptionItem>
              <DescriptionItem label={copy.responsible} numeric>
                {load.createdByName ? `${load.createdByName} · ${at(load.createdAt)}` : at(load.createdAt)}
              </DescriptionItem>
              {load.decidedAt ? (
                <DescriptionItem label={copy.decided} numeric>
                  {copy.decidedBy(load.decidedByName, at(load.decidedAt))}
                </DescriptionItem>
              ) : null}
              {load.rejectionReason ? (
                <DescriptionItem label={copy.rejectionReason} wide>
                  <span className="break-words">{load.rejectionReason}</span>
                </DescriptionItem>
              ) : null}
              <DescriptionItem label={copy.uses} numeric>
                {copy.usesValue(load.usesCount)}
              </DescriptionItem>
            </DescriptionList>
            {!quarantine ? <p className="text-xs text-muted">{copy.immutable}</p> : null}
            {actionError ? <InlineError variant="summary">{actionError}</InlineError> : null}
            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:justify-end">
              <Link href={sterilizationLabelHref(load.id)} className={buttonVariants({ variant: 'ghost' })}>
                <Printer aria-hidden />
                {copy.printLabel}
              </Link>
              {isAdmin && load.biologicalResult === 'POSITIVE' ? (
                <Link href={sterilizationAffectedHref(load.id)} className={buttonVariants({ variant: 'secondary' })}>
                  <Users aria-hidden />
                  {copy.affected}
                </Link>
              ) : null}
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setRecordingBi(true)}>
                <FlaskConical aria-hidden />
                {hasReading(load) ? copy.correctBi : copy.recordBi}
              </Button>
              {quarantine ? (
                <Button type="button" variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
                  <XCircle aria-hidden />
                  {copy.reject}
                </Button>
              ) : null}
              {quarantine ? (
                <Button type="button" disabled={busy || !load.releasable} onClick={() => void release()}>
                  <CheckCircle2 aria-hidden />
                  {copy.release}
                </Button>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <RejectLoadDialog
        open={rejecting}
        onOpenChange={setRejecting}
        token={token}
        load={load}
        onSaved={(next) => {
          setNotice(copy.rejected);
          onChanged(next, copy.rejected);
        }}
      />
      <BiologicalResultDialog
        open={recordingBi}
        onOpenChange={setRecordingBi}
        token={token}
        load={load}
        onSaved={(next) => {
          setNotice(copy.biRecorded);
          onChanged(next, copy.biRecorded);
        }}
      />
    </>
  );
}

function RejectLoadDialog({
  open,
  onOpenChange,
  token,
  load,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  load: SterilizationLoad;
  onSaved: (load: SterilizationLoad) => void;
}) {
  const fieldId = useId();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setReason('');
      setReasonError(null);
      setError(null);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = reason.trim();
    if (!text) {
      setReasonError(copy.rejectReasonRequired);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await rejectLoad(token, load.id, text));
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: copy.rejectError }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.rejectTitle}
      description={copy.rejectDescription}
      onSubmit={(e) => void submit(e)}
      submitLabel={copy.rejectSubmit}
      submitting={saving}
      error={error}
      destructive
      touchTargets
      ownValidation
      fullScreenOnMobile={false}
    >
      <FormField htmlFor={fieldId} label={copy.rejectReason} hint={copy.rejectReasonHint} error={reasonError}>
        <Textarea
          id={fieldId}
          value={reason}
          maxLength={LOAD_REJECT_REASON_MAX}
          autoGrow
          aria-invalid={reasonError ? true : undefined}
          onChange={(e) => {
            setReason(e.target.value);
            if (reasonError) setReasonError(null);
          }}
        />
      </FormField>
    </FormModal>
  );
}

function BiologicalResultDialog({
  open,
  onOpenChange,
  token,
  load,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  load: SterilizationLoad;
  onSaved: (load: SterilizationLoad) => void;
}) {
  const baseId = useId();
  const correction = hasReading(load);
  const [result, setResult] = useState<'' | 'NEGATIVE' | 'POSITIVE'>('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ result?: string; reason?: string }>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setResult('');
      setReason('');
      setErrors({});
      setError(null);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: { result?: string; reason?: string } = {};
    if (!result) next.result = copy.biResultRequired;
    if (correction && !reason.trim()) next.reason = copy.biCorrectionRequired;
    setErrors(next);
    if (!result || next.reason) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(
        await recordBiologicalResult(token, load.id, {
          result,
          correctionReason: correction ? reason.trim() : null,
        }),
      );
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: copy.biError }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.biTitle}
      description={copy.biDescription}
      onSubmit={(e) => void submit(e)}
      submitLabel={copy.biSubmit}
      submitting={saving}
      error={error}
      touchTargets
      ownValidation
      fullScreenOnMobile={false}
    >
      <RadioGroup
        id={`${baseId}-result`}
        legend={copy.biResult}
        value={result}
        onValueChange={(v) => {
          setResult(v as 'NEGATIVE' | 'POSITIVE');
          if (errors.result) setErrors((x) => ({ ...x, result: undefined }));
        }}
        error={errors.result ?? null}
      >
        <RadioOption value="NEGATIVE" label={copy.biNegative} description={copy.biNegativeHint} />
        <RadioOption value="POSITIVE" label={copy.biPositive} description={copy.biPositiveHint} />
      </RadioGroup>
      {correction ? (
        <FormField
          htmlFor={`${baseId}-reason`}
          label={copy.biCorrectionReason}
          hint={copy.biCorrectionHint}
          error={errors.reason}
        >
          <Textarea
            id={`${baseId}-reason`}
            value={reason}
            maxLength={BI_CORRECTION_REASON_MAX}
            autoGrow
            aria-invalid={errors.reason ? true : undefined}
            onChange={(e) => {
              setReason(e.target.value);
              if (errors.reason) setErrors((x) => ({ ...x, reason: undefined }));
            }}
          />
        </FormField>
      ) : null}
    </FormModal>
  );
}
