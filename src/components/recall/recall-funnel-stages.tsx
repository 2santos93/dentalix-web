'use client';
import * as React from 'react';
import Link from 'next/link';
import type { RegionalFormat } from '@/lib/format/regional-format';
import type { RecallFunnelMetrics } from '@/lib/recall/recall-funnel-api';

export const recallFunnelCopy = {
  stagesLabel: 'Embudo de recall',
  due: 'Vencidos',
  contacted: 'Contactados',
  booked: 'Reservados',
  attended: 'Atendidos',
  noValue: '—',
  goalMet: (goal: string) => `Meta de reservados: ${goal}. Cumplida.`,
  goalMissing: (goal: string, bookings: string, one: boolean) =>
    `Meta de reservados: ${goal}. ${one ? 'Falta' : 'Faltan'} ${bookings} ${one ? 'reserva' : 'reservas'}.`,
  noGoalLocation: 'Esta sede no tiene meta de reservados.',
  noGoalAll: 'No hay una meta de reservados común a todas las sedes.',
  setGoal: 'Configurar la meta',
};
const copy = recallFunnelCopy;

/** Una tasa de 0 a 1 como porcentaje de la sede, o «—» sin base. */
export function funnelRate(rate: number | null, fmt: RegionalFormat): string {
  return rate === null ? copy.noValue : fmt.percent(rate * 100, 1);
}

/** Barra de un solo tono (la tinta del tema): el acento no se gasta en series (DESIGN.md). */
const BAR = 'color-mix(in oklab, var(--color-ink) 58%, var(--color-surface))';

/**
 * Las cuatro etapas del embudo (DX-391), cada una con su cifra y su parte de
 * los vencidos, y la meta de reservados de la sede: una marca en la barra y la
 * frase que la explica. Lo comparten Reportes › Recall e Inicio.
 */
export function RecallFunnelStages({
  metrics,
  goalPercent,
  hasLocation,
  fmt,
}: {
  metrics: RecallFunnelMetrics;
  goalPercent: number | null;
  /** El embudo es de una sola sede: sin meta, la frase habla de ella. */
  hasLocation: boolean;
  fmt: RegionalFormat;
}) {
  const stages = [
    { key: 'due', label: copy.due, count: metrics.due, rate: metrics.due > 0 ? 1 : null },
    { key: 'contacted', label: copy.contacted, count: metrics.contacted, rate: metrics.contactRate },
    { key: 'booked', label: copy.booked, count: metrics.booked, rate: metrics.bookingRate },
    { key: 'attended', label: copy.attended, count: metrics.attended, rate: metrics.attendanceRate },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-surface p-4 sm:px-6">
      <ol aria-label={copy.stagesLabel} className="flex flex-col gap-3">
        {stages.map((stage) => (
          <li key={stage.key} data-testid={`recall-funnel-${stage.key}`} className="flex min-w-0 flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-sm text-ink">{stage.label}</span>
              <span className="t-data flex shrink-0 items-baseline gap-2">
                <span className="font-semibold text-ink">{fmt.number(stage.count)}</span>
                {stage.key === 'due' ? null : (
                  <span className="min-w-14 text-right text-sm text-muted">{funnelRate(stage.rate, fmt)}</span>
                )}
              </span>
            </div>
            <div aria-hidden className="relative h-2 rounded-full bg-surface-sunken">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.min((stage.rate ?? 0) * 100, 100)}%`, backgroundColor: BAR }}
              />
              {stage.key === 'booked' && goalPercent !== null ? (
                <span
                  data-testid="recall-funnel-goal-mark"
                  className="absolute -inset-y-1 w-0.5 -translate-x-full bg-ink"
                  style={{ left: `${goalPercent}%` }}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      <GoalLine metrics={metrics} goalPercent={goalPercent} hasLocation={hasLocation} fmt={fmt} />
    </div>
  );
}

function GoalLine({
  metrics,
  goalPercent,
  hasLocation,
  fmt,
}: {
  metrics: RecallFunnelMetrics;
  goalPercent: number | null;
  hasLocation: boolean;
  fmt: RegionalFormat;
}) {
  if (goalPercent === null) {
    return (
      <p data-testid="recall-funnel-goal" className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span>{hasLocation ? copy.noGoalLocation : copy.noGoalAll}</span>
        <Link
          href="/settings/recall"
          className="rounded-sm font-medium text-primary-text hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
        >
          {copy.setGoal}
        </Link>
      </p>
    );
  }
  if (metrics.due === 0) return null;
  const goal = fmt.percent(goalPercent, 0);
  // En reservas enteras: la tasa redondeada diría «70 %» sin haber llegado a la meta.
  const missing = Math.ceil((goalPercent * metrics.due) / 100) - metrics.booked;
  return (
    <p data-testid="recall-funnel-goal" className="text-sm text-ink">
      {missing <= 0 ? copy.goalMet(goal) : copy.goalMissing(goal, fmt.number(missing), missing === 1)}
    </p>
  );
}
