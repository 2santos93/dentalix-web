'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useId, useState } from 'react';
import { IdCard } from 'lucide-react';
import type { ClinicRole } from '@/lib/me/me-api';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { membershipChipText } from '@/lib/memberships/membership-flag';
import {
  canEnrollMembers,
  canManageMembershipPlans,
  currentMembership,
  type MembershipCharge,
  type PatientMembership,
} from '@/lib/memberships/memberships-api';
import type { PatientMembershipsState } from '@/lib/memberships/use-patient-memberships';
import { SectionError } from '@/components/errors/section-error';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { DATA_SECTION_CLASS, DATA_SECTION_HEADER_CLASS } from '@/components/patients/data-section';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { feeText } from './plan-terms';

// Los diálogos llegan al abrirlos: no pesan en la primera carga de la ficha.
const EnrollMembershipDialog = dynamic(() => import('./enroll-membership-dialog').then((m) => m.EnrollMembershipDialog), {
  ssr: false,
});
const EndMembershipDialog = dynamic(() => import('./end-membership-dialog').then((m) => m.EndMembershipDialog), {
  ssr: false,
});
const VoidMembershipChargeDialog = dynamic(
  () => import('./end-membership-dialog').then((m) => m.VoidMembershipChargeDialog),
  { ssr: false },
);

export const membershipSectionCopy = {
  heading: 'Plan de la clínica',
  enroll: 'Dar de alta',
  end: 'Dar de baja',
  changeEnd: 'Cambiar la baja',
  loading: 'Cargando el plan de la clínica',
  empty: 'No es socio de ningún plan',
  emptyHint: 'Con un plan, el paciente paga una cuota y tiene prestaciones incluidas al año y un descuento.',
  since: (day: string) => `Socio desde el ${day}`,
  nextFee: (day: string) => `próxima cuota el ${day}`,
  endsOn: (day: string) => `De baja desde el ${day}`,
  percent: (text: string) => `${text} de descuento en lo no incluido`,
  pastDue: 'Tiene cuotas vencidas: hasta que las pague no se aplican ni lo incluido ni el descuento.',
  balance: (amount: string) => `Cuotas por cobrar: ${amount}`,
  goToAccount: 'Ir al estado de cuenta',
  included: 'Incluido este año',
  remaining: (left: number, total: number) => `${left} de ${total} ${total === 1 ? 'restante' : 'restantes'}`,
  renews: (day: string) => `Se renueva el ${day}.`,
  charges: (n: number) => `Cuotas (${n})`,
  chargeKind: { SIGNUP: 'Cuota de alta', FEE: 'Cuota' } as const,
  paid: 'Pagada',
  owes: (amount: string) => `Debe ${amount}`,
  voided: 'Anulada',
  voidCharge: 'Anular',
  voidChargeLabel: (day: string) => `Anular la cuota del ${day}`,
  history: (n: number) => `Planes anteriores (${n})`,
  period: (from: string, to: string) => `Del ${from} al ${to}`,
  enrolled: (plan: string) => `Paciente dado de alta en «${plan}».`,
  ended: 'Baja guardada.',
  chargeVoided: 'Cuota anulada.',
};
const copy = membershipSectionCopy;

interface PatientMembershipSectionProps {
  token: string;
  patientId: string;
  role: ClinicRole | null;
  /** La lectura de la ficha: la comparte con la marca de la cabecera. */
  memberships: PatientMembershipsState;
  /** Alta, o cuota anulada: cambia lo que debe el paciente. */
  onMoneyChanged: () => void;
  /** Al estado de cuenta, si el rol lo ve. */
  accountHref: string | null;
}

type Dialog = { kind: 'enroll' } | { kind: 'end' } | { kind: 'void'; charge: MembershipCharge };

/**
 * Bloque «Plan de la clínica» de la ficha (DX-206): el plan del paciente, lo
 * que le queda este año y sus cuotas. Da de alta y de baja quien cobra; anula
 * una cuota ADMIN.
 */
export function PatientMembershipSection({
  token,
  patientId,
  role,
  memberships,
  onMoneyChanged,
  accountHref,
}: PatientMembershipSectionProps) {
  const headingId = useId();
  const stamp = useSedeStamp(token);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, error, reload } = memberships;
  const current = currentMembership(data);
  const past = (data ?? []).filter((m) => m !== current);
  const canEnroll = canEnrollMembers(role);
  const isAdmin = canManageMembershipPlans(role);

  const open = (next: Dialog) => {
    setNotice(null);
    setDialog(next);
  };
  const saved = (text: string, money: boolean) => {
    setNotice(text);
    reload();
    if (money) onMoneyChanged();
  };
  const closeDialog = (isOpen: boolean) => {
    if (!isOpen) setDialog(null);
  };

  return (
    <section aria-labelledby={headingId} data-testid="patient-membership" className={DATA_SECTION_CLASS}>
      <SectionHeader
        as="h2"
        titleId={headingId}
        title={copy.heading}
        className={DATA_SECTION_HEADER_CLASS}
        actions={
          canEnroll && data && !error ? (
            current ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => open({ kind: 'end' })}>
                {current.endsOn ? copy.changeEnd : copy.end}
              </Button>
            ) : (
              <Button type="button" variant="secondary" size="sm" onClick={() => open({ kind: 'enroll' })}>
                {copy.enroll}
              </Button>
            )
          ) : undefined
        }
      />
      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>
      <SedeStampNote stamp={stamp} />
      {error ? (
        <SectionError description={error} onRetry={reload} className="py-8" />
      ) : data === null ? (
        <div role="status" aria-label={copy.loading}>
          <Skeleton className="h-14 w-full" />
        </div>
      ) : (
        <>
          {current ? (
            <CurrentMembership
              membership={current}
              stamp={stamp}
              accountHref={accountHref}
              onVoid={isAdmin ? (charge) => open({ kind: 'void', charge }) : undefined}
            />
          ) : (
            <EmptyState
              role="status"
              size="inline"
              icon={<IdCard aria-hidden />}
              title={copy.empty}
              description={copy.emptyHint}
            />
          )}
          {past.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer py-2 font-medium text-ink max-sm:min-h-11">{copy.history(past.length)}</summary>
              <ul className="mt-2 flex flex-col divide-y divide-border-subtle">
                {past.map((m) => (
                  <li key={m.id} className="flex min-w-0 flex-col gap-0.5 py-3">
                    <span className="break-words font-medium text-ink">{m.planName}</span>
                    <span className="text-muted tabular-nums">
                      {copy.period(stamp.civilDate(m.startsOn), stamp.civilDate(m.endsOn))}
                    </span>
                    {m.endReason ? <span className="break-words text-muted">{m.endReason}</span> : null}
                    {m.balance > 0 ? (
                      <span className="text-warning-text tabular-nums">{copy.balance(stamp.money(m.balance, m.currency))}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}

      {dialog?.kind === 'enroll' ? (
        <EnrollMembershipDialog
          onOpenChange={closeDialog}
          token={token}
          patientId={patientId}
          stamp={stamp}
          onEnrolled={(m) => saved(copy.enrolled(m.planName), true)}
        />
      ) : null}
      {dialog?.kind === 'end' && current ? (
        <EndMembershipDialog
          onOpenChange={closeDialog}
          token={token}
          membership={current}
          isAdmin={isAdmin}
          stamp={stamp}
          onEnded={() => saved(copy.ended, false)}
        />
      ) : null}
      {dialog?.kind === 'void' && current ? (
        <VoidMembershipChargeDialog
          onOpenChange={closeDialog}
          token={token}
          membership={current}
          charge={dialog.charge}
          stamp={stamp}
          onVoided={() => saved(copy.chargeVoided, true)}
        />
      ) : null}
    </section>
  );
}

function CurrentMembership({
  membership: m,
  stamp,
  accountHref,
  onVoid,
}: {
  membership: PatientMembership;
  stamp: ReturnType<typeof useSedeStamp>;
  accountHref: string | null;
  onVoid?: (charge: MembershipCharge) => void;
}) {
  const pastDue = m.status === 'PAST_DUE';
  const fee = [feeText(m, stamp.money), m.nextFeeDueOn ? copy.nextFee(stamp.civilDate(m.nextFeeDueOn)) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1 text-sm text-muted tabular-nums">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-words text-base font-medium text-ink">{m.planName}</span>
          <Badge variant={pastDue ? 'warning' : 'success'} dot>
            {membershipChipText({ planName: m.planName, status: pastDue ? 'PAST_DUE' : 'ACTIVE' })}
          </Badge>
        </span>
        <span>{fee}</span>
        {m.discountPercent > 0 && stamp.fmt ? <span>{copy.percent(stamp.fmt.percent(m.discountPercent, 2))}</span> : null}
        <span>{m.endsOn ? copy.endsOn(stamp.civilDate(m.endsOn)) : copy.since(stamp.civilDate(m.startsOn))}</span>
      </div>

      {m.balance > 0 ? (
        <div className="flex flex-col gap-1 text-sm">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-ink tabular-nums">{copy.balance(stamp.money(m.balance, m.currency))}</span>
            {accountHref ? (
              <Link href={accountHref} className="font-medium text-accent-text underline-offset-4 hover:underline max-sm:py-2.5">
                {copy.goToAccount}
              </Link>
            ) : null}
          </span>
          {pastDue ? <span className="text-warning-text">{copy.pastDue}</span> : null}
        </div>
      ) : null}

      {m.benefits.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="t-label text-ink">{copy.included}</h3>
          <ul className="flex flex-col divide-y divide-border-subtle text-sm">
            {m.benefits.map((b) => (
              <li key={b.catalogItemId} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0 break-words text-ink">{b.label}</span>
                <span className={`shrink-0 tabular-nums ${b.remaining > 0 ? 'text-ink' : 'text-muted'}`}>
                  {copy.remaining(b.remaining, b.quantityPerYear)}
                </span>
              </li>
            ))}
          </ul>
          <p className="t-caption text-muted tabular-nums">{copy.renews(stamp.civilDate(m.benefitsRenewOn))}</p>
        </div>
      ) : null}

      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium text-ink max-sm:min-h-11">{copy.charges(m.charges.length)}</summary>
        <ul className="mt-2 flex flex-col divide-y divide-border-subtle">
          {m.charges.map((c) => {
            const day = stamp.civilDate(c.dueOn);
            return (
              <li key={c.id} className="flex min-w-0 items-center justify-between gap-3 py-2">
                <span className="flex min-w-0 flex-col tabular-nums">
                  <span className="text-ink">
                    {copy.chargeKind[c.kind]} · {day}
                  </span>
                  <span className="text-muted">
                    {stamp.money(c.amount, m.currency)} ·{' '}
                    {c.voidedAt ? copy.voided : c.balance > 0 ? copy.owes(stamp.money(c.balance, m.currency)) : copy.paid}
                  </span>
                  {c.voidReason ? <span className="break-words text-muted">{c.voidReason}</span> : null}
                </span>
                {onVoid && !c.voidedAt && c.balance === c.amount ? (
                  <Button
                    type="button"
                    variant="destructive-ghost"
                    size="sm"
                    aria-label={copy.voidChargeLabel(day)}
                    onClick={() => onVoid(c)}
                    className="max-sm:min-h-11"
                  >
                    {copy.voidCharge}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
