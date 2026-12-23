'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { CreditCard, Plus } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getTokenRole, getTokenUserId } from '@/lib/auth/token-role';
import {
  canRegisterImplants,
  canVoidImplant,
  formatImplantSize,
  groupImplantsByTooth,
  IMPLANT_KIND_LABELS,
  IMPLANT_LOADING_LABELS,
  implantCardPrintHref,
  listPatientImplants,
  type ImplantMilestone,
  type PatientImplant,
} from '@/lib/implants/implants-api';
import { AsyncSection } from '@/components/shared/async-section';
import { StatusBadge } from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { RowActions, type RowAction } from '@/components/shared/row-actions';
import { cn } from '@/lib/utils';
import { ImplantControlOffer } from './implant-control-offer';
import { ImplantMilestoneModal, type MilestoneMode } from './implant-milestone-modal';
import { ImplantMilestones } from './implant-milestones';
import { RegisterImplantModal } from './register-implant-modal';
import { VoidImplantModal } from './void-implant-modal';
import { NO_SEDE_FORMAT } from '@/lib/format/sede-number';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { ExternalLink } from '@/components/shared/external-link';

const copy = {
  heading: 'Implantes',
  support:
    'Ficha de cada implante, pilar, injerto o membrana colocado, por diente, con sus hitos. Un registro guardado no se edita: se anula con motivo. La tarjeta de implante se imprime para entregarla al paciente.',
  register: 'Registrar implante',
  empty: 'Sin implantes registrados',
  emptyHint: 'Regístralo al terminar la cirugía con la etiqueta del envase, o desde el odontograma.',
  emptyHintReadOnly: 'Los implantes los registran odontología y administración.',
  loadError: 'No pudimos cargar los implantes.',
  loading: 'Cargando implantes',
  toothHeading: (tooth: string) => `Diente ${tooth}`,
  listLabel: (tooth: string) => `Implantes del diente ${tooth}`,
  reference: 'REF',
  lot: 'Lote',
  torque: 'Torque',
  torqueValue: (n: string) => `${n} Ncm`,
  loadingProtocol: 'Carga prevista',
  end: 'Marcar retirado o fracasado',
  placedBy: (date: string, who: string) => `${date} · ${who}`,
  voided: 'Anulado',
  delivered: (when: string) => `Tarjeta entregada el ${when}`,
  voidedDetail: (when: string, who: string, reason: string) =>
    `Anulado el ${when} por ${who}. Motivo: ${reason}`,
  unknownUser: 'un usuario',
  card: 'Tarjeta de implante',
  // Sin formato de sede no se anuncia «—»: el texto accesible omite la fecha.
  cardHint: (date: string | null) =>
    date ? `de la intervención del ${date} (se abre en otra pestaña)` : '(se abre en otra pestaña)',
  void: 'Anular',
  rowLabel: (kind: string, tooth: string) => `${kind.toLowerCase()} del diente ${tooth}`,
  actionsOf: (label: string) => `Acciones de ${label}`,
};

interface PatientImplantsTabProps {
  token: string;
  patientId: string;
  /** Diente del acceso directo (odontograma o plan): abre el formulario con él. */
  registerTooth?: string | null;
  /** Ítem del plan del acceso directo. */
  registerPlanItemId?: string | null;
  /** Avisa de que el acceso directo ya se usó (la página limpia la URL). */
  onShortcutConsumed?: () => void;
}

function TabSkeleton() {
  return (
    <div role="status" aria-label={copy.loading} className="flex flex-col gap-3">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

/**
 * Sección «Implantes» de la ficha (DX-191), para los cuatro roles: la lista por
 * diente con fecha, REF y lote (los anulados, tachados con quién, cuándo y por
 * qué) y la tarjeta imprimible de cada intervención. Registrar y anular, solo
 * odontólogo y ADMIN. Sin editar ni borrar: el registro es inalterable.
 */
export function PatientImplantsTab({
  token,
  patientId,
  registerTooth = null,
  registerPlanItemId = null,
  onShortcutConsumed,
}: PatientImplantsTabProps) {
  const role = getTokenRole(token);
  const userId = getTokenUserId(token);
  const canRegister = canRegisterImplants(role);
  const [implants, setImplants] = useState<PatientImplant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const shortcut = canRegister && (registerTooth !== null || registerPlanItemId !== null);
  const [registering, setRegistering] = useState(shortcut);
  const [modalKey, setModalKey] = useState(0);
  const [prefill, setPrefill] = useState({
    tooth: shortcut ? registerTooth : null,
    planItemId: shortcut ? registerPlanItemId : null,
  });
  const [voiding, setVoiding] = useState<PatientImplant | null>(null);
  const [milestoneFor, setMilestoneFor] = useState<{ implantId: string; mode: MilestoneMode } | null>(null);
  const [voidingMilestone, setVoidingMilestone] = useState<{ implantId: string; milestone: ImplantMilestone } | null>(
    null,
  );
  // Tras una carga o un control se ofrece programar el siguiente; `key` nueva por hito.
  const [controlOffer, setControlOffer] = useState<{ key: number; implantId: string; occurredOn: string } | null>(null);
  // Cada implante se pinta con el reloj y el formato de SU sede (`locationId`): fechas y medidas
  // del mismo reloj; sin él, «—» y un aviso (DX-354b).
  const stamp = useSedeStamp(
    token,
    implants.flatMap((i) => [i.locationId, ...i.milestones.map((m) => m.locationId)]),
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listPatientImplants(token, patientId);
        if (cancelled) return;
        setImplants(data);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(apiErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, patientId, reloadKey]);

  function openRegister() {
    setPrefill({ tooth: null, planItemId: null });
    setModalKey((k) => k + 1);
    setRegistering(true);
  }

  function handleRegisterOpenChange(open: boolean) {
    setRegistering(open);
    if (!open && (prefill.tooth !== null || prefill.planItemId !== null)) {
      onShortcutConsumed?.();
    }
  }

  function replace(updated: PatientImplant) {
    setImplants((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  }

  const groups = groupImplantsByTooth(implants);

  function row(implant: PatientImplant) {
    const voided = implant.voidedAt !== null;
    const kind = IMPLANT_KIND_LABELS[implant.kind];
    const placed = stamp.civilDate(implant.placedOn, implant.locationId);
    const fmt = stamp.fmtOf(implant.locationId);
    const size = formatImplantSize(implant.diameterMm, implant.lengthMm, fmt);
    const label = copy.rowLabel(kind, implant.toothNumber);
    const ended = implant.status === 'REMOVED' || implant.status === 'FAILED';
    const actions: RowAction[] = [];
    if (canRegister && !voided && !ended) {
      actions.push({ label: copy.end, onSelect: () => setMilestoneFor({ implantId: implant.id, mode: 'end' }) });
    }
    // Sin «Editar» ni «Borrar»: el registro es inmutable; solo se anula.
    if (canVoidImplant(implant, { role, userId })) {
      actions.push({ label: copy.void, onSelect: () => setVoiding(implant), destructive: true });
    }
    return (
      <li
        key={implant.id}
        data-status={voided ? 'VOIDED' : 'ACTIVE'}
        className="flex flex-col gap-3 border-b border-border-subtle px-4 py-3 [overflow-wrap:anywhere] last:border-0"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('font-medium text-ink', voided && 'text-muted line-through')}>
                {kind} · {implant.manufacturer}
                {implant.system ? ` ${implant.system}` : ''}
              </span>
              {voided ? (
                <StatusBadge kind="clinicalRecord" status="VOIDED" />
              ) : (
                <StatusBadge kind="implant" status={implant.status} />
              )}
            </div>
            <dl
              className={cn(
                't-id flex flex-wrap gap-x-4 gap-y-1 text-sm',
                voided ? 'text-muted line-through' : 'text-ink',
              )}
            >
              <div className="flex gap-1">
                <dt className="shrink-0 text-muted">{copy.reference}</dt>
                <dd className="break-all">{implant.reference}</dd>
              </div>
              <div className="flex gap-1">
                <dt className="shrink-0 text-muted">{copy.lot}</dt>
                <dd className="break-all">{implant.lot}</dd>
              </div>
              {size ? <dd>{size}</dd> : null}
              {implant.insertionTorqueNcm !== null ? (
                <div className="flex gap-1">
                  <dt className="text-muted">{copy.torque}</dt>
                  <dd>
                    {fmt ? copy.torqueValue(fmt.number(implant.insertionTorqueNcm, { max: 1 })) : NO_SEDE_FORMAT}
                  </dd>
                </div>
              ) : null}
              {implant.loadingProtocol ? (
                <div className="flex gap-1">
                  <dt className="text-muted">{copy.loadingProtocol}</dt>
                  <dd>{IMPLANT_LOADING_LABELS[implant.loadingProtocol]}</dd>
                </div>
              ) : null}
            </dl>
            <p className="t-data text-sm text-muted">
              {copy.placedBy(placed, implant.professionalName)}
            </p>
            {implant.cardDeliveredAt && !voided ? (
              <p className="t-caption text-muted">
                {copy.delivered(stamp.dateTime(implant.cardDeliveredAt, implant.locationId))}
              </p>
            ) : null}
            {voided ? (
              <p className="t-caption text-ink">
                {copy.voidedDetail(
                  stamp.dateTime(implant.voidedAt, implant.locationId),
                  implant.voidedByName ?? copy.unknownUser,
                  implant.voidReason ?? '',
                )}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2 sm:justify-end">
            <Button asChild variant="secondary" size="sm" className="flex-1 sm:flex-none">
              <ExternalLink href={implantCardPrintHref(patientId, implant.placedOn)}>
                <CreditCard aria-hidden />
                {copy.card}
                <span className="sr-only"> {copy.cardHint(stamp.maybe.civilDate(implant.placedOn, implant.locationId))}</span>
              </ExternalLink>
            </Button>
            {actions.length > 0 ? (
              <RowActions label={copy.actionsOf(label)} actions={actions} className="pointer-coarse:size-11" />
            ) : null}
          </div>
        </div>
        <ImplantMilestones
          implant={implant}
          label={label}
          actor={{ role, userId }}
          stamp={stamp}
          onAdd={() => setMilestoneFor({ implantId: implant.id, mode: 'progress' })}
          onVoid={(milestone) => setVoidingMilestone({ implantId: implant.id, milestone })}
        />
        {controlOffer?.implantId === implant.id ? (
          <ImplantControlOffer
            key={controlOffer.key}
            token={token}
            patientId={patientId}
            occurredOn={controlOffer.occurredOn}
            onDismiss={() => setControlOffer(null)}
          />
        ) : null}
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title={copy.heading}
        description={<span className="block max-w-[68ch]">{copy.support}</span>}
        actions={
          canRegister ? (
            <Button type="button" onClick={openRegister} className="w-full sm:w-auto">
              <Plus aria-hidden />
              {copy.register}
            </Button>
          ) : null
        }
      />

      <SedeStampNote stamp={stamp} />

      <AsyncSection
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={implants.length === 0}
        emptyTitle={copy.empty}
        emptyDescription={canRegister ? copy.emptyHint : copy.emptyHintReadOnly}
        emptyIcon={<CreditCard aria-hidden />}
        skeleton={<TabSkeleton />}
      >
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <section
              key={group.toothNumber}
              aria-labelledby={`implants-tooth-${group.toothNumber}`}
              className="flex flex-col gap-2"
            >
              <h3
                id={`implants-tooth-${group.toothNumber}`}
                className="t-label t-data text-muted"
              >
                {copy.toothHeading(group.toothNumber)}
              </h3>
              <ul
                aria-label={copy.listLabel(group.toothNumber)}
                className="overflow-hidden rounded-lg border border-border bg-surface text-sm"
              >
                {group.implants.map(row)}
              </ul>
            </section>
          ))}
        </div>
      </AsyncSection>

      {canRegister ? (
        <RegisterImplantModal
          key={modalKey}
          open={registering}
          onOpenChange={handleRegisterOpenChange}
          token={token}
          patientId={patientId}
          initialTooth={prefill.tooth}
          treatmentPlanItemId={prefill.planItemId}
          onRegistered={(implant) => setImplants((prev) => [implant, ...prev])}
        />
      ) : null}
      {milestoneFor ? (
        <ImplantMilestoneModal
          key={`${milestoneFor.implantId}-${milestoneFor.mode}`}
          onOpenChange={(open) => {
            if (!open) setMilestoneFor(null);
          }}
          token={token}
          implantId={milestoneFor.implantId}
          mode={milestoneFor.mode}
          onSaved={(updated, kind, occurredOn) => {
            replace(updated);
            setControlOffer((prev) =>
              kind === 'LOADING' || kind === 'CONTROL'
                ? { key: (prev?.key ?? 0) + 1, implantId: updated.id, occurredOn }
                : null,
            );
          }}
        />
      ) : null}
      {voidingMilestone ? (
        <VoidImplantModal
          key={voidingMilestone.milestone.id}
          open
          onOpenChange={(open) => {
            if (!open) setVoidingMilestone(null);
          }}
          token={token}
          implantId={voidingMilestone.implantId}
          milestoneId={voidingMilestone.milestone.id}
          onVoided={(updated) => {
            replace(updated);
            setControlOffer(null);
          }}
        />
      ) : null}
      {voiding ? (
        <VoidImplantModal
          key={voiding.id}
          open
          onOpenChange={(open) => {
            if (!open) setVoiding(null);
          }}
          token={token}
          implantId={voiding.id}
          onVoided={replace}
        />
      ) : null}
    </div>
  );
}
