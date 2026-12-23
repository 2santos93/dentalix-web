'use client';
import * as React from 'react';
import { useId, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { IDEMPOTENCY_KEY_REUSED, newIdempotencyKey } from '@/lib/api/idempotency-key';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import type { ClinicRole } from '@/lib/me/me-api';
import {
  REDO_NOTE_MAX,
  REDO_REASON_LABELS,
  REDO_REASONS,
  registerRedo,
  type ItemWarranty,
  type RedoReason,
} from '@/lib/treatment-plans/plan-warranties-api';
import type { TreatmentPlanItem } from '@/lib/treatment-plans/treatment-plans-api';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

export const registerRedoCopy = {
  title: 'Registrar retratamiento',
  description: 'Se agrega al plan como un ítem nuevo, enlazado al tratamiento que se repite.',
  covered: (date: string) => `En garantía hasta ${date}: no se cobra.`,
  expired: (date: string) => `La garantía venció el ${date}: se cobra al precio de hoy.`,
  noWarranty: 'Este tratamiento no tiene garantía: se cobra al precio de hoy.',
  waivedByAdmin: 'No se cobra, por decisión de la administración. Queda en el registro de auditoría.',
  reasonLabel: 'Motivo',
  reasonPlaceholder: 'Elige un motivo',
  reasonRequired: 'Elige el motivo del retratamiento.',
  noteLabel: 'Nota',
  noteOptional: 'Opcional. Hasta 300 caracteres.',
  noteNeeded: 'Obligatoria. Hasta 300 caracteres.',
  noteRequiredOther: 'Explica el motivo cuando eliges «Otro».',
  noteRequiredWaive: 'Explica por qué no se cobra sin garantía vigente.',
  waiveLabel: 'No cobrarlo',
  waiveHint: 'Solo la administración. El ítem queda a 0 y su precio no se puede cambiar después.',
  submit: 'Registrar',
  error: 'No pudimos registrar el retratamiento. Intenta de nuevo.',
};

/**
 * DX-217: repetir un tratamiento realizado, con su motivo. En garantía no se
 * cobra; sin ella, al precio de hoy, salvo que un ADMIN lo deje sin cobro con
 * una nota. Lo decide la API con la garantía del momento: aquí se anticipa. El
 * estado vive aquí: quien lo usa lo monta con una `key` por apertura.
 */
export function RegisterRedoModal({
  open,
  onOpenChange,
  token,
  item,
  warranty,
  subject,
  role,
  stamp,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  item: TreatmentPlanItem;
  warranty: ItemWarranty;
  /** Qué tratamiento es, p. ej. «Resina · diente 16». */
  subject: string;
  role: ClinicRole | null;
  stamp: SedePainters;
  onSaved: (saved: TreatmentPlanItem) => void;
}) {
  const reasonId = useId();
  const noteId = useId();
  const [reason, setReason] = useState<RedoReason | ''>('');
  const [note, setNote] = useState('');
  const [waive, setWaive] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const reasonRef = useRef<HTMLSelectElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  // Un reintento del mismo envío no crea otro retratamiento.
  const keyRef = useRef<string | null>(null);

  const covered = warranty.warrantyActive;
  const canWaive = role === 'ADMIN' && !covered;
  const noteNeeded = reason === 'OTHER' || (canWaive && waive);
  const until = warranty.warrantyUntil ? stamp.civilDate(warranty.warrantyUntil, item.performedLocationId) : null;
  const terms = covered && until
    ? registerRedoCopy.covered(until)
    : canWaive && waive
      ? registerRedoCopy.waivedByAdmin
      : until
        ? registerRedoCopy.expired(until)
        : registerRedoCopy.noWarranty;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const text = note.trim();
    if (reason === '') {
      setReasonError(registerRedoCopy.reasonRequired);
      reasonRef.current?.focus();
      return;
    }
    if (noteNeeded && !text) {
      setNoteError(reason === 'OTHER' ? registerRedoCopy.noteRequiredOther : registerRedoCopy.noteRequiredWaive);
      noteRef.current?.focus();
      return;
    }
    setSubmitting(true);
    keyRef.current ??= newIdempotencyKey();
    try {
      const saved = await registerRedo(
        token,
        item.planId,
        item.id,
        { reason, ...(text ? { reasonNote: text } : {}), ...(canWaive && waive ? { waive: true } : {}) },
        keyRef.current,
      );
      onSaved(saved);
    } catch (err) {
      // La clave ya se usó con otros datos: el siguiente envío lleva otra.
      if (err instanceof ApiError && err.code === IDEMPOTENCY_KEY_REUSED) keyRef.current = null;
      setError(apiErrorMessage(err, registerRedoCopy.error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={registerRedoCopy.title}
      description={registerRedoCopy.description}
      onSubmit={handleSubmit}
      submitLabel={registerRedoCopy.submit}
      submitting={submitting}
      error={error}
      touchTargets
    >
      <div className="flex flex-col gap-1 rounded-lg bg-surface-sunken px-3 py-2 text-sm">
        <p className="font-medium text-ink">{subject}</p>
        <p role="status" className="text-ink">
          {terms}
        </p>
      </div>
      <FormField htmlFor={reasonId} label={registerRedoCopy.reasonLabel} error={reasonError}>
        <NativeSelect
          ref={reasonRef}
          id={reasonId}
          value={reason}
          disabled={submitting}
          aria-required
          aria-invalid={reasonError ? true : undefined}
          onChange={(e) => {
            setReason(e.target.value as RedoReason);
            setReasonError(null);
            setNoteError(null);
          }}
        >
          <option value="" disabled>
            {registerRedoCopy.reasonPlaceholder}
          </option>
          {REDO_REASONS.map((value) => (
            <option key={value} value={value}>
              {REDO_REASON_LABELS[value]}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {canWaive ? (
        <Checkbox
          checked={waive}
          disabled={submitting}
          onChange={(e) => {
            setWaive(e.target.checked);
            setNoteError(null);
          }}
          label={registerRedoCopy.waiveLabel}
          description={registerRedoCopy.waiveHint}
        />
      ) : null}
      <FormField
        htmlFor={noteId}
        label={registerRedoCopy.noteLabel}
        hint={noteNeeded ? registerRedoCopy.noteNeeded : registerRedoCopy.noteOptional}
        error={noteError}
      >
        <Textarea
          ref={noteRef}
          id={noteId}
          value={note}
          maxLength={REDO_NOTE_MAX}
          disabled={submitting}
          aria-required={noteNeeded || undefined}
          aria-invalid={noteError ? true : undefined}
          onChange={(e) => {
            setNote(e.target.value);
            setNoteError(null);
          }}
        />
      </FormField>
    </FormModal>
  );
}
