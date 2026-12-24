'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import {
  MEMBERSHIP_REASON_MAX,
  MEMBERSHIP_REASON_MIN,
  endMembership,
  voidMembershipCharge,
  type MembershipCharge,
  type PatientMembership,
} from '@/lib/memberships/memberships-api';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { DatePicker } from '@/components/ui/date-picker';
import { Textarea } from '@/components/ui/textarea';

export const endCopy = {
  title: 'Dar de baja del plan',
  description: (plan: string) =>
    `Desde ese día, «${plan}» deja de cobrar cuotas y de aplicarse. Lo que ya debe se sigue cobrando.`,
  date: 'Primer día sin plan',
  dateRequired: 'Elige la fecha de baja.',
  earlyAdmin: (day: string) => `La permanencia termina el ${day}. Antes, indica el motivo.`,
  earlyBlocked: (day: string) => `La permanencia termina el ${day}. Antes de esa fecha, solo administración puede dar la baja.`,
  reason: 'Motivo',
  reasonEarly: 'Motivo de la baja anticipada',
  reasonInvalid: `Escribe el motivo (al menos ${MEMBERSHIP_REASON_MIN} caracteres).`,
  submit: 'Dar de baja',
  error: 'No pudimos dar de baja al paciente. Intenta de nuevo.',
  voidTitle: 'Anular cuota',
  voidDescription: (amount: string, day: string) => `La cuota de ${amount} del ${day} deja de deberse. No se puede deshacer.`,
  voidSubmit: 'Anular cuota',
  voidError: 'No pudimos anular la cuota. Intenta de nuevo.',
};
const copy = endCopy;

/** Baja de un plan (DX-206): hoy o en una fecha; antes de la permanencia, solo ADMIN y con motivo. */
export function EndMembershipDialog({
  onOpenChange,
  token,
  membership,
  isAdmin,
  stamp,
  onEnded,
}: {
  onOpenChange: (open: boolean) => void;
  token: string;
  membership: PatientMembership;
  isAdmin: boolean;
  stamp: SedePainters;
  onEnded: (membership: PatientMembership) => void;
}) {
  const ids = useId();
  const today = stamp.today() ?? membership.startsOn;
  const term = membership.minimumTermEndsOn;
  // Recepción empieza en el primer día que sí puede elegir.
  const [endsOn, setEndsOn] = useState<string | null>(!isAdmin && term > today ? term : today);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ date?: string; reason?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const early = endsOn !== null && endsOn < term;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = reason.trim();
    const found = {
      date: endsOn === null ? copy.dateRequired : early && !isAdmin ? copy.earlyBlocked(stamp.civilDate(term)) : undefined,
      reason: (early && isAdmin) || text !== '' ? (text.length < MEMBERSHIP_REASON_MIN ? copy.reasonInvalid : undefined) : undefined,
    };
    setErrors(found);
    if (found.date) return document.getElementById(`${ids}-date`)?.focus();
    if (found.reason) return document.getElementById(`${ids}-reason`)?.focus();
    setSubmitting(true);
    setError(null);
    try {
      onEnded(
        await endMembership(token, membership.patientId, membership.id, {
          endsOn: endsOn ?? undefined,
          ...(text ? { reason: text } : {}),
        }),
      );
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, copy.error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description(membership.planName)}
      onSubmit={handleSubmit}
      submitLabel={copy.submit}
      submitting={submitting}
      error={error}
      destructive
      touchTargets
      ownValidation
    >
      <FormField
        htmlFor={`${ids}-date`}
        label={copy.date}
        hint={early && isAdmin ? copy.earlyAdmin(stamp.civilDate(term)) : undefined}
        error={errors.date}
      >
        <DatePicker
          id={`${ids}-date`}
          value={endsOn}
          min={today}
          onChange={(next) => {
            setEndsOn(next);
            setErrors({});
          }}
        />
      </FormField>
      <ReasonField
        id={`${ids}-reason`}
        label={early && isAdmin ? copy.reasonEarly : copy.reason}
        optional={!(early && isAdmin)}
        value={reason}
        error={errors.reason}
        onChange={(text) => {
          setReason(text);
          setErrors((prev) => ({ ...prev, reason: undefined }));
        }}
      />
    </FormModal>
  );
}

/** Anular una cuota sin abonos (DX-206). Solo ADMIN, con motivo. */
export function VoidMembershipChargeDialog({
  onOpenChange,
  token,
  membership,
  charge,
  stamp,
  onVoided,
}: {
  onOpenChange: (open: boolean) => void;
  token: string;
  membership: PatientMembership;
  charge: MembershipCharge;
  stamp: SedePainters;
  onVoided: (membership: PatientMembership) => void;
}) {
  const ids = useId();
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = reason.trim();
    if (text.length < MEMBERSHIP_REASON_MIN) {
      setInvalid(copy.reasonInvalid);
      document.getElementById(`${ids}-reason`)?.focus();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      onVoided(await voidMembershipCharge(token, membership.patientId, membership.id, charge.id, text));
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, copy.voidError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open
      onOpenChange={onOpenChange}
      title={copy.voidTitle}
      description={copy.voidDescription(stamp.money(charge.amount, membership.currency), stamp.civilDate(charge.dueOn))}
      onSubmit={handleSubmit}
      submitLabel={copy.voidSubmit}
      submitting={submitting}
      error={error}
      destructive
      touchTargets
      ownValidation
    >
      <ReasonField
        id={`${ids}-reason`}
        label={copy.reason}
        value={reason}
        error={invalid}
        onChange={(text) => {
          setReason(text);
          setInvalid(undefined);
        }}
      />
    </FormModal>
  );
}

function ReasonField({
  id,
  label,
  optional = false,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  optional?: boolean;
  value: string;
  error?: string;
  onChange: (text: string) => void;
}) {
  return (
    <FormField htmlFor={id} label={optional ? `${label} (opcional)` : label} error={error}>
      <Textarea
        id={id}
        rows={3}
        maxLength={MEMBERSHIP_REASON_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </FormField>
  );
}
