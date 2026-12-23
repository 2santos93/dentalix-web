'use client';
import * as React from 'react';
import { Plus } from 'lucide-react';
import {
  canRegisterImplants,
  canVoidImplant,
  IMPLANT_MILESTONE_LABELS,
  IMPLANT_PROSTHESIS_LABELS,
  type ImplantMilestone,
  type PatientImplant,
} from '@/lib/implants/implants-api';
import type { SedeStamp } from '@/lib/locations/sede-stamp';
import type { ClinicRole } from '@/lib/me/me-api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { cn } from '@/lib/utils';

const copy = {
  heading: 'Hitos',
  listLabel: (what: string) => `Hitos de ${what}`,
  empty: 'Sin hitos registrados',
  add: 'Añadir hito',
  addTo: (what: string) => `Añadir hito a ${what}`,
  by: (name: string) => `por ${name}`,
  reason: (text: string) => `Motivo: ${text}`,
  void: 'Anular',
  voidOf: (kind: string, day: string | null, what: string) =>
    `Anular ${kind.toLowerCase()}${day ? ` del ${day}` : ''} de ${what}`,
  voided: (when: string, who: string, reason: string) => `Anulado el ${when} por ${who}. Motivo: ${reason}`,
  unknownUser: 'un usuario',
};

/**
 * Línea de tiempo de un implante (DX-296): lista clínica fechada, de lo más
 * antiguo a lo más reciente. Un hito no se edita ni se borra: el anulado se
 * queda tachado con quién, cuándo y por qué. Un pilar, un injerto o una
 * membrana solo la muestran si constan como retirados o fracasados.
 */
export function ImplantMilestones({
  implant,
  label,
  actor,
  stamp,
  onAdd,
  onVoid,
}: {
  implant: PatientImplant;
  /** «implante del diente 36»: nombra la lista y sus acciones. */
  label: string;
  actor: { role: ClinicRole | null; userId: string | null };
  stamp: SedeStamp;
  onAdd: () => void;
  onVoid: (milestone: ImplantMilestone) => void;
}) {
  const live = implant.voidedAt === null;
  const isImplant = implant.kind === 'IMPLANT';
  if (implant.milestones.length === 0 && (!isImplant || !live)) return null;

  return (
    <div className="flex min-w-0 flex-col gap-1 border-t border-border-subtle pt-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <h4 className="t-label text-muted">{copy.heading}</h4>
        {isImplant && live && canRegisterImplants(actor.role) ? (
          <Button type="button" variant="ghost" size="sm" aria-label={copy.addTo(label)} onClick={onAdd}>
            <Plus aria-hidden />
            {copy.add}
          </Button>
        ) : null}
      </div>
      {implant.milestones.length === 0 ? (
        <p className="text-sm text-muted">{copy.empty}</p>
      ) : (
        <ol aria-label={copy.listLabel(label)} className="divide-y divide-border-subtle">
          {implant.milestones.map((m) => {
            const voided = m.voidedAt !== null;
            const ended = m.kind === 'REMOVED' || m.kind === 'FAILED';
            const kind = IMPLANT_MILESTONE_LABELS[m.kind];
            return (
              <li
                key={m.id}
                data-status={voided ? 'VOIDED' : 'ACTIVE'}
                className="flex flex-col gap-x-3 gap-y-1 py-2 text-sm sm:flex-row sm:items-baseline"
              >
                <time dateTime={m.occurredOn} className="t-data shrink-0 text-muted sm:w-24">
                  {stamp.civilDate(m.occurredOn, m.locationId)}
                </time>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('font-medium', voided ? 'text-muted line-through' : 'text-ink')}>
                      {kind}
                      {m.prosthesisType ? ` · ${IMPLANT_PROSTHESIS_LABELS[m.prosthesisType]}` : ''}
                    </span>
                    {voided ? <StatusBadge kind="clinicalRecord" status="VOIDED" /> : null}
                    <span className="text-muted">{copy.by(m.professionalName)}</span>
                  </div>
                  {m.note ? (
                    <p className={cn('whitespace-pre-line', voided ? 'text-muted line-through' : 'text-ink')}>
                      {ended ? copy.reason(m.note) : m.note}
                    </p>
                  ) : null}
                  {voided ? (
                    <p className="t-caption text-ink">
                      {copy.voided(
                        stamp.dateTime(m.voidedAt, m.locationId),
                        m.voidedByName ?? copy.unknownUser,
                        m.voidReason ?? '',
                      )}
                    </p>
                  ) : null}
                </div>
                {live && canVoidImplant(m, actor) ? (
                  <Button
                    type="button"
                    variant="destructive-ghost"
                    size="sm"
                    className="-ml-2 self-start sm:ml-0"
                    aria-label={copy.voidOf(kind, stamp.maybe.civilDate(m.occurredOn, m.locationId), label)}
                    onClick={() => onVoid(m)}
                  >
                    {copy.void}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
