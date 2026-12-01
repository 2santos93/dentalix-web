'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { niceCeiling, type EvolutionPoint } from '@/lib/perio/perio-comparison';

/**
 * Evolución de los índices entre los exámenes comparados (DX-066). Dos
 * gráficos pequeños con su propio eje (nunca dos escalas en uno): el % de
 * sangrado (0–100) y los sitios ≥ alerta / ≥ severo (conteos). Líneas de
 * 2 px, marcadores con anillo de superficie, valor directo en el último
 * punto, leyenda con clave de línea y una capa de hover/foco por examen que
 * repite los valores (la tabla de índices de la comparación los tiene todos).
 */

interface Series {
  key: string;
  label: string;
  /** Clase de trazo/relleno con el token de la serie. */
  stroke: string;
  fill: string;
  value: (p: EvolutionPoint) => number;
  format: (n: number) => string;
}

interface PanelProps {
  title: string;
  points: readonly EvolutionPoint[];
  series: readonly Series[];
  max: number;
  formatDate: (iso: string) => string;
}

const W = 360;
const H = 168;
const PAD = { top: 14, right: 44, bottom: 30, left: 36 };

function xOf(index: number, count: number): number {
  const inner = W - PAD.left - PAD.right;
  if (count <= 1) return PAD.left + inner / 2;
  return PAD.left + (inner * index) / (count - 1);
}

function yOf(value: number, max: number): number {
  const inner = H - PAD.top - PAD.bottom;
  return PAD.top + inner - (inner * Math.min(value, max)) / max;
}

function EvolutionPanel({ title, points, series, max, formatDate }: PanelProps) {
  const titleId = useId();
  const [active, setActive] = useState<number | null>(null);
  const count = points.length;
  // Rejilla en 0, mitad y techo (el techo de conteos es par: la mitad es entera).
  const ticks = [0, max / 2, max];
  const band = count > 1 ? (W - PAD.left - PAD.right) / (count - 1) : W - PAD.left - PAD.right;
  const last = count - 1;
  // Valores directos en el último punto; si dos chocan (< 12 px), solo la leyenda y el hover.
  const endYs = series.map((s) => yOf(s.value(points[last]), max));
  const collide = endYs.length === 2 && Math.abs(endYs[0] - endYs[1]) < 12;

  return (
    <figure className="flex min-w-0 flex-col gap-2" aria-labelledby={titleId}>
      <figcaption id={titleId} className="text-sm font-semibold text-ink">
        {title}
      </figcaption>
      {series.length > 1 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label={`Leyenda: ${title}`}>
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <svg aria-hidden width="16" height="4" className="shrink-0">
                <line x1="0" y1="2" x2="16" y2="2" strokeWidth="2" strokeLinecap="round" className={s.stroke} />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative w-full max-w-md">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" role="group" aria-labelledby={titleId}>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={yOf(t, max)}
                y2={yOf(t, max)}
                strokeWidth="1"
                className="stroke-border-subtle"
              />
              <text
                x={PAD.left - 6}
                y={yOf(t, max)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted text-[10px] tabular-nums"
              >
                {series[0].format(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) => (
            <text
              key={p.examId}
              x={xOf(i, count)}
              y={H - 10}
              textAnchor={count > 1 && i === 0 ? 'start' : count > 1 && i === last ? 'end' : 'middle'}
              className="fill-muted text-[10px] tabular-nums"
            >
              {formatDate(p.examDate)}
            </text>
          ))}
          {active !== null ? (
            <line
              x1={xOf(active, count)}
              x2={xOf(active, count)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              strokeWidth="1"
              className="stroke-border-input"
            />
          ) : null}
          {series.map((s, si) => {
            const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i, count)},${yOf(s.value(p), max)}`).join(' ');
            return (
              <g key={s.key}>
                <path d={path} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className={s.stroke} />
                {points.map((p, i) => (
                  <circle
                    key={p.examId}
                    cx={xOf(i, count)}
                    cy={yOf(s.value(p), max)}
                    r={active === i ? 5 : 4}
                    strokeWidth="2"
                    className={cn(s.fill, 'stroke-surface')}
                  />
                ))}
                {!collide ? (
                  <text
                    x={xOf(last, count) + 8}
                    y={endYs[si]}
                    dy="0.32em"
                    className="fill-ink text-[11px] font-semibold tabular-nums"
                  >
                    {s.format(s.value(points[last]))}
                  </text>
                ) : null}
              </g>
            );
          })}
          {/* Capa de hover y foco: una franja por examen, mayor que el punto. */}
          {points.map((p, i) => (
            <rect
              key={p.examId}
              x={Math.max(0, xOf(i, count) - band / 2)}
              y={0}
              width={band}
              height={H}
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={`${formatDate(p.examDate)}: ${series.map((s) => `${s.label} ${s.format(s.value(p))}`).join(', ')}`}
              className="cursor-crosshair outline-none focus-visible:stroke-primary-text"
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive((a) => (a === i ? null : a))}
              onFocus={() => setActive(i)}
              onBlur={() => setActive((a) => (a === i ? null : a))}
            />
          ))}
        </svg>
        {active !== null ? (
          <div
            aria-hidden
            className="pointer-events-none absolute top-0 z-10 min-w-32 -translate-x-1/2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs shadow-[var(--shadow-overlay)]"
            style={{ left: `${(Math.min(Math.max(xOf(active, count), 70), W - 70) / W) * 100}%` }}
          >
            <p className="text-muted tabular-nums">{formatDate(points[active].examDate)}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-1.5">
                <svg width="10" height="4" className="shrink-0">
                  <line x1="0" y1="2" x2="10" y2="2" strokeWidth="2" strokeLinecap="round" className={s.stroke} />
                </svg>
                <span className="font-semibold text-ink tabular-nums">{s.format(s.value(points[active]))}</span>
                <span className="text-muted">{s.label}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </figure>
  );
}

export interface PerioEvolutionChartProps {
  points: readonly EvolutionPoint[];
  alertMm: number;
  severeMm: number;
  formatDate: (iso: string) => string;
  formatPercent: (n: number) => string;
}

export function PerioEvolutionChart({ points, alertMm, severeMm, formatDate, formatPercent }: PerioEvolutionChartProps) {
  if (points.length === 0) return null;
  const countMax = niceCeiling(Math.max(...points.map((p) => p.sitesAlertOrMore)));
  const asCount = (n: number) => String(n);
  return (
    <section aria-label="Evolución" className="grid gap-6 rounded-lg border border-border bg-surface p-4 lg:grid-cols-2">
      <EvolutionPanel
        title="Sangrado al sondaje (%)"
        points={points}
        max={100}
        formatDate={formatDate}
        series={[
          {
            key: 'bop',
            label: 'Sangrado',
            stroke: 'stroke-primary',
            fill: 'fill-primary',
            value: (p) => p.bopPercent,
            format: formatPercent,
          },
        ]}
      />
      <EvolutionPanel
        title="Sitios con bolsa"
        points={points}
        max={countMax}
        formatDate={formatDate}
        series={[
          {
            key: 'alert',
            label: `≥ ${alertMm} mm (alerta)`,
            stroke: 'stroke-chart-alert',
            fill: 'fill-chart-alert',
            value: (p) => p.sitesAlertOrMore,
            format: asCount,
          },
          {
            key: 'severe',
            label: `≥ ${severeMm} mm (severo)`,
            stroke: 'stroke-chart-severe',
            fill: 'fill-chart-severe',
            value: (p) => p.sitesSevereOrMore,
            format: asCount,
          },
        ]}
      />
    </section>
  );
}
