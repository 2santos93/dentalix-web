import * as React from 'react';
import { AlertOctagon, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, MinusCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PerioExamDetail, PerioThresholds } from '@/lib/perio/perio-api';
import type { PerioDiagnosisVersion } from '@/lib/perio/perio-diagnosis-api';
import { diagnosisText, patientExplanation } from '@/lib/perio/perio-diagnosis';
import {
  SEXTANT_STATUS_HINT,
  SEXTANT_STATUS_LABEL,
  TREND_LABEL,
  indexTrend,
  overallStatus,
  sextantSummaries,
  sextantTrend,
  type SextantStatus,
  type Trend,
} from '@/lib/perio/perio-report';

export const perioReportCopy = {
  title: 'Informe de tus encías',
  subtitle: 'Resumen de tu examen periodontal',
  patient: 'Paciente',
  date: 'Fecha del examen',
  professional: 'Profesional',
  previous: 'Examen anterior',
  noPrevious: 'Es tu primer examen: la próxima vez verás cómo cambian.',
  overallHeading: 'En resumen',
  overall: {
    healthy: 'Tus encías están sanas. Sigue con tu cuidado diario y tus revisiones.',
    watch: 'Hay zonas que conviene vigilar: algo de sangrado o alguna bolsa que empieza.',
    treat: 'Hay zonas con bolsas profundas que necesitan tratamiento. Tu dentista te explicará los pasos.',
    none: 'En este examen no se registraron medidas suficientes para dar un resumen.',
  } satisfies Record<SextantStatus, string>,
  // Con periodontitis diagnosticada, lo de arriba es el examen de hoy, no «estás sano».
  todayHeading: 'Cómo están hoy tus encías',
  healthyToday: 'En este examen no hay bolsas y casi no hay sangrado. Sigue con tu cuidado diario y tus revisiones.',
  diagnosisHeading: 'Tu diagnóstico',
  mapHeading: 'Tu boca por zonas',
  mapHint: 'Así se ve tu boca de frente: tu lado derecho queda a la izquierda del dibujo.',
  upper: 'Dientes de arriba',
  lower: 'Dientes de abajo',
  before: (label: string) => `Antes: ${label}`,
  numbersHeading: 'Tus números',
  colMeasure: 'Medida',
  colNow: 'Hoy',
  colBefore: 'Antes',
  colChange: 'Cambio',
  bleeding: 'Encía que sangra al explorarla',
  bleedingHint: 'Menos es mejor. Por debajo del 10 % la encía se considera estable.',
  alert: (mm: number) => `Bolsas de ${mm} mm o más`,
  alertHint: 'Espacios entre diente y encía donde se acumulan bacterias.',
  severe: (mm: number) => `Bolsas profundas (${mm} mm o más)`,
  severeHint: 'Las que suelen necesitar tratamiento.',
  legendHeading: 'Qué significa cada color',
  tipsHeading: 'Qué puedes hacer',
  tips: [
    'Cepíllate dos veces al día, también donde la encía se une al diente.',
    'Limpia entre los dientes cada día con hilo o cepillos interdentales.',
    'Si fumas, dejarlo ayuda mucho a que la encía sane.',
    'Vuelve a tu revisión: así vemos si mejora.',
  ],
  footer: 'Este informe resume tu examen; tu dentista te explicará los detalles y el tratamiento.',
  none: '—',
};
const copy = perioReportCopy;

const STATUS_STYLE: Record<SextantStatus, { box: string; text: string; Icon: typeof CheckCircle2 }> = {
  healthy: { box: 'border-success bg-success-subtle', text: 'text-success-text', Icon: CheckCircle2 },
  watch: { box: 'border-warning bg-warning-subtle', text: 'text-warning-text', Icon: AlertTriangle },
  treat: { box: 'border-danger bg-danger-subtle', text: 'text-danger-text', Icon: AlertOctagon },
  none: { box: 'border-border bg-surface-sunken', text: 'text-muted', Icon: MinusCircle },
};

const TREND_ICON: Record<Trend, typeof ArrowRight> = {
  better: ArrowDownRight,
  worse: ArrowUpRight,
  same: ArrowRight,
};

function TrendText({ trend }: { trend: Trend | null }) {
  if (!trend) return null;
  const Icon = TREND_ICON[trend];
  return (
    <span
      data-trend={trend}
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium',
        trend === 'better' && 'text-success-text',
        trend === 'worse' && 'text-danger-text',
        trend === 'same' && 'text-muted',
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {TREND_LABEL[trend]}
    </span>
  );
}

export interface PerioReportDocumentProps {
  clinicName: string | null;
  patientName: string;
  exam: PerioExamDetail;
  previous: PerioExamDetail | null;
  /** El confirmado por el profesional (DX-573); sin él, el informe no dice nada del diagnóstico. */
  diagnosis: PerioDiagnosisVersion | null;
  thresholds: PerioThresholds;
  /** Día civil con el formato de la sede. */
  civilDate: (day: string) => string;
  percent: (n: number) => string;
}

/**
 * Informe del periodontograma para el paciente (DX-066): una hoja A4 en
 * lenguaje llano con el semáforo por sextante (color + icono + palabra) y la
 * comparación con el examen anterior. Sin cifras por sitio ni notas clínicas.
 */
export function PerioReportDocument({
  clinicName,
  patientName,
  exam,
  previous,
  diagnosis,
  thresholds,
  civilDate,
  percent,
}: PerioReportDocumentProps) {
  const now = sextantSummaries(exam, thresholds);
  const before = previous ? sextantSummaries(previous, thresholds) : null;
  const overall = overallStatus(now);
  const periodontitis = diagnosis?.condition === 'PERIODONTITIS';
  const idx = exam.indices;
  const prevIdx = previous?.indices ?? null;
  const upper = now.slice(0, 3);
  const lower = now.slice(3);

  const sextantBox = (s: (typeof now)[number]) => {
    const style = STATUS_STYLE[s.status];
    const prev = before?.find((b) => b.sextant.id === s.sextant.id) ?? null;
    const trend = sextantTrend(s.status, prev?.status ?? null);
    return (
      <li
        key={s.sextant.id}
        data-status={s.status}
        aria-label={`${s.sextant.name}: ${SEXTANT_STATUS_LABEL[s.status]}${trend ? `. ${TREND_LABEL[trend]}` : ''}`}
        className={cn('perio-report-sextant flex min-w-0 flex-col gap-1 rounded-lg border-2 p-2.5 print:gap-0.5 print:p-2', style.box)}
      >
        <p className="text-xs text-muted">{s.sextant.name}</p>
        <p className={cn('flex items-center gap-1.5 text-sm font-semibold', style.text)}>
          <style.Icon aria-hidden className="size-4 shrink-0" />
          {SEXTANT_STATUS_LABEL[s.status]}
        </p>
        {prev ? <p className="text-xs text-muted">{copy.before(SEXTANT_STATUS_LABEL[prev.status])}</p> : null}
        <TrendText trend={trend} />
      </li>
    );
  };

  const rows = [
    {
      key: 'bop',
      label: copy.bleeding,
      hint: copy.bleedingHint,
      now: percent(idx.bopPercent),
      before: prevIdx ? percent(prevIdx.bopPercent) : null,
      trend: indexTrend(idx.bopPercent, prevIdx?.bopPercent ?? null),
    },
    {
      key: 'alert',
      label: copy.alert(thresholds.pdAlertMm),
      hint: copy.alertHint,
      now: String(idx.sitesAlertOrMore),
      before: prevIdx ? String(prevIdx.sitesAlertOrMore) : null,
      trend: indexTrend(idx.sitesAlertOrMore, prevIdx?.sitesAlertOrMore ?? null),
    },
    {
      key: 'severe',
      label: copy.severe(thresholds.pdSevereMm),
      hint: copy.severeHint,
      now: String(idx.sitesSevereOrMore),
      before: prevIdx ? String(prevIdx.sitesSevereOrMore) : null,
      trend: indexTrend(idx.sitesSevereOrMore, prevIdx?.sitesSevereOrMore ?? null),
    },
  ];

  return (
    <article className="perio-report-print-root flex min-w-0 flex-col gap-4 bg-white p-5 text-ink sm:p-8 print:gap-2 print:p-0">
      <header className="flex flex-col gap-2 border-b border-border pb-3 print:pb-2">
        {clinicName ? <p className="text-sm font-medium text-muted">{clinicName}</p> : null}
        <div>
          <h1 className="text-xl font-semibold">{copy.title}</h1>
          <p className="text-sm text-muted print:hidden">{copy.subtitle}</p>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] print:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] [overflow-wrap:anywhere]">
          <dt className="text-muted">{copy.patient}</dt>
          <dd className="font-medium">{patientName}</dd>
          <dt className="text-muted">{copy.date}</dt>
          <dd className="tabular-nums">{civilDate(exam.examDate)}</dd>
          <dt className="text-muted">{copy.professional}</dt>
          <dd>{exam.providerName}</dd>
          <dt className="text-muted">{copy.previous}</dt>
          <dd className="tabular-nums">{previous ? civilDate(previous.examDate) : copy.none}</dd>
        </dl>
      </header>

      <section aria-labelledby="perio-report-overall" className={cn('rounded-lg border-2 p-3 print:p-2', STATUS_STYLE[overall].box)}>
        <h2 id="perio-report-overall" className="t-label text-muted">
          {periodontitis ? copy.todayHeading : copy.overallHeading}
        </h2>
        <p className={cn('mt-1 flex items-start gap-2 text-base font-semibold', STATUS_STYLE[overall].text)}>
          {React.createElement(STATUS_STYLE[overall].Icon, { 'aria-hidden': true, className: 'mt-0.5 size-5 shrink-0' })}
          <span>{periodontitis && overall === 'healthy' ? copy.healthyToday : copy.overall[overall]}</span>
        </p>
        {diagnosis ? (
          <div className="mt-2 border-t border-border pt-2 print:mt-1 print:pt-1">
            <h2 className="t-label text-muted">{copy.diagnosisHeading}</h2>
            <p className="mt-0.5 text-sm">
              {patientExplanation(diagnosis)} <span className="text-muted">({diagnosisText(diagnosis)})</span>
            </p>
          </div>
        ) : null}
        {!previous ? <p className="mt-1 text-sm text-muted">{copy.noPrevious}</p> : null}
      </section>

      <section aria-labelledby="perio-report-map" className="flex flex-col gap-2">
        <div>
          <h2 id="perio-report-map" className="text-base font-semibold">
            {copy.mapHeading}
          </h2>
          <p className="text-xs text-muted">{copy.mapHint}</p>
        </div>
        <p className="t-label text-muted">{copy.upper}</p>
        <ul aria-label={copy.upper} className="grid grid-cols-1 gap-2 sm:grid-cols-3 print:grid-cols-3">
          {upper.map(sextantBox)}
        </ul>
        <p className="t-label text-muted">{copy.lower}</p>
        <ul aria-label={copy.lower} className="grid grid-cols-1 gap-2 sm:grid-cols-3 print:grid-cols-3">
          {lower.map(sextantBox)}
        </ul>
      </section>

      <section aria-labelledby="perio-report-numbers" className="flex flex-col gap-2">
        <h2 id="perio-report-numbers" className="text-base font-semibold">
          {copy.numbersHeading}
        </h2>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th scope="col" className="py-1.5 pr-2 font-medium text-muted">
                {copy.colMeasure}
              </th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium text-muted">
                {copy.colNow}
              </th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium text-muted">
                {copy.colBefore}
              </th>
              <th scope="col" className="py-1.5 pl-2 font-medium text-muted">
                {copy.colChange}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-border-subtle last:border-0">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal print:py-1">
                  <span className="block font-medium">{r.label}</span>
                  <span className="block text-xs text-muted">{r.hint}</span>
                </th>
                <td className="px-2 py-1.5 text-right font-semibold tabular-nums print:py-1">{r.now}</td>
                <td className="px-2 py-1.5 text-right text-muted tabular-nums print:py-1">{r.before ?? copy.none}</td>
                <td className="py-1.5 pl-2 print:py-1">
                  <TrendText trend={r.trend} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <section aria-labelledby="perio-report-legend" className="flex flex-col gap-1.5">
          <h2 id="perio-report-legend" className="text-base font-semibold">
            {copy.legendHeading}
          </h2>
          <ul className="flex flex-col gap-1 text-xs">
            {(['healthy', 'watch', 'treat', 'none'] as const).map((status) => {
              const style = STATUS_STYLE[status];
              return (
                <li key={status} className="flex items-start gap-1.5">
                  <style.Icon aria-hidden className={cn('mt-px size-3.5 shrink-0', style.text)} />
                  <span>
                    <span className={cn('font-semibold', style.text)}>{SEXTANT_STATUS_LABEL[status]}.</span>{' '}
                    {SEXTANT_STATUS_HINT[status]}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        <section aria-labelledby="perio-report-tips" className="flex flex-col gap-1.5">
          <h2 id="perio-report-tips" className="text-base font-semibold">
            {copy.tipsHeading}
          </h2>
          <ul className="list-disc pl-4 text-xs">
            {copy.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </section>
      </div>

      <footer className="border-t border-border pt-2 text-xs text-muted">{copy.footer}</footer>
    </article>
  );
}
