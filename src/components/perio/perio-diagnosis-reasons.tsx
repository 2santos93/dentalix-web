import type { PerioDiagnosisSuggestion } from '@/lib/perio/perio-diagnosis-api';
import {
  CAUTION_TEXT,
  EXTENT_LABEL,
  extentReason,
  gradeCriterionText,
  stageCriterionText,
} from '@/lib/perio/perio-diagnosis';
import { sedeNumber } from '@/lib/format/sede-number';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import { Callout } from '@/components/ui/callout';

const copy = {
  stage: (v: string) => `Estadio ${v}`,
  grade: (v: string) => `Grado ${v}`,
  points: (v: string) => `apunta al ${v}`,
  decides: 'lo decide',
  noExtent: 'Sin sondaje interproximal no se puede calcular la extensión: indícala tú.',
  extent: 'Extensión',
  cautions: 'Revisa antes de confirmar',
};

function Reasons({
  title,
  items,
}: {
  title: string;
  items: { key: string; text: string; decisive: boolean; value: string }[];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <ul aria-label={title} className="flex flex-col gap-1 text-sm">
        {items.map((item) => (
          <li key={item.key} className={item.decisive ? 'text-ink' : 'text-muted'}>
            {item.text}{' '}
            <span className={item.decisive ? 'font-semibold' : undefined}>
              ({item.decisive ? copy.decides : copy.points(item.value)})
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** El porqué de la sugerencia: cada criterio, a qué apunta y si es el que decide. */
export function PerioDiagnosisReasons({
  suggestion: s,
  stamp,
}: {
  suggestion: PerioDiagnosisSuggestion;
  stamp: SedePainters;
}) {
  const fmt = { civilDate: (day: string) => stamp.civilDate(day), number: (n: number) => sedeNumber(n, stamp.fmt) };
  return (
    <div className="flex flex-col gap-4">
      {s.stage && s.grade ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Reasons
            title={copy.stage(s.stage)}
            items={s.stageCriteria.map((c) => ({
              key: c.code,
              text: stageCriterionText(c),
              decisive: c.decisive,
              value: c.stage,
            }))}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <h4 className="text-sm font-semibold text-ink">{s.extent ? EXTENT_LABEL[s.extent] : copy.extent}</h4>
            <p className="text-sm text-ink">{s.extentDetail ? extentReason(s.extentDetail) : copy.noExtent}</p>
          </div>
          <Reasons
            title={copy.grade(s.grade)}
            items={s.gradeCriteria.map((c) => ({
              key: c.code,
              text: gradeCriterionText(c, fmt),
              decisive: c.decisive,
              value: c.grade,
            }))}
          />
        </div>
      ) : null}
      {s.cautions.length > 0 ? (
        <Callout tone="warning" title={copy.cautions}>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {s.cautions.map((c) => (
              <li key={c}>{CAUTION_TEXT[c]}</li>
            ))}
          </ul>
        </Callout>
      ) : null}
    </div>
  );
}
