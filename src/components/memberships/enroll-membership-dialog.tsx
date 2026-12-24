'use client';
import * as React from 'react';
import { useEffect, useId, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import {
  enrollPatient,
  listMembershipPlans,
  type MembershipPlan,
  type PatientMembership,
} from '@/lib/memberships/memberships-api';
import { SectionError } from '@/components/errors/section-error';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { feeText, includedText, monthsText } from './plan-terms';

export const enrollCopy = {
  title: 'Dar de alta en un plan',
  description: 'Empieza hoy. Es un precio propio de la clínica, no un seguro.',
  plan: 'Plan',
  fee: 'Cuota',
  included: 'Incluido cada año',
  nothing: 'Sin prestaciones incluidas',
  percent: 'Descuento en lo demás',
  noPercent: 'Sin descuento',
  term: 'Permanencia mínima',
  noTerm: 'Sin permanencia',
  today: 'Se cobra hoy',
  todayHint: 'Queda pendiente en su estado de cuenta: se cobra con un abono, como cualquier tratamiento.',
  submit: 'Dar de alta',
  loading: 'Cargando los planes',
  loadError: 'No pudimos cargar los planes.',
  empty: 'La clínica no tiene planes activos',
  emptyHint: 'Administración los crea en Ajustes › Planes de la clínica.',
  genericError: 'No pudimos dar de alta al paciente. Intenta de nuevo.',
};
const copy = enrollCopy;

/** Alta de un paciente en un plan de la clínica (DX-206). Se monta abierto. */
export function EnrollMembershipDialog({
  onOpenChange,
  token,
  patientId,
  stamp,
  onEnrolled,
}: {
  onOpenChange: (open: boolean) => void;
  token: string;
  patientId: string;
  stamp: SedePainters;
  onEnrolled: (membership: PatientMembership) => void;
}) {
  const ids = useId();
  const [plans, setPlans] = useState<MembershipPlan[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [planId, setPlanId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listMembershipPlans(token)
      .then((rows) => {
        if (cancelled) return;
        setPlans(rows);
        setPlanId((prev) => prev || (rows[0]?.id ?? ''));
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  const plan = plans?.find((p) => p.id === planId) ?? null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!plan) return;
    setSubmitting(true);
    setError(null);
    try {
      onEnrolled(await enrollPatient(token, patientId, plan.id));
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, copy.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      onSubmit={handleSubmit}
      submitLabel={copy.submit}
      submitting={submitting}
      hideSubmit={plans === null || plans.length === 0}
      error={error}
      touchTargets
    >
      {loadError ? (
        <SectionError
          description={loadError}
          onRetry={() => {
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
          className="py-6"
        />
      ) : plans === null ? (
        <div role="status" aria-label={copy.loading}>
          <Skeleton className="h-32 w-full" />
        </div>
      ) : plan === null ? (
        <EmptyState role="status" size="inline" title={copy.empty} description={copy.emptyHint} />
      ) : (
        <>
          <FormField htmlFor={`${ids}-plan`} label={copy.plan}>
            <NativeSelect id={`${ids}-plan`} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <DescriptionList aria-label={plan.name}>
            <DescriptionItem label={copy.fee}>{feeText(plan, stamp.money)}</DescriptionItem>
            <DescriptionItem label={copy.included}>{includedText(plan.benefits) ?? copy.nothing}</DescriptionItem>
            <DescriptionItem label={copy.percent}>
              {plan.discountPercent > 0 && stamp.fmt ? stamp.fmt.percent(plan.discountPercent, 2) : copy.noPercent}
            </DescriptionItem>
            <DescriptionItem label={copy.term}>
              {plan.minimumTermMonths > 0 ? monthsText(plan.minimumTermMonths) : copy.noTerm}
            </DescriptionItem>
            <DescriptionItem label={copy.today}>{stamp.money(plan.fee + plan.signupFee, plan.currency)}</DescriptionItem>
          </DescriptionList>
          <p className="t-caption text-muted">{copy.todayHint}</p>
        </>
      )}
    </FormModal>
  );
}
