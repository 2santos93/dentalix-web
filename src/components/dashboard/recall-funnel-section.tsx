'use client';
import Link from 'next/link';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { getRecallFunnel } from '@/lib/recall/recall-funnel-api';
import { monthOf, monthPeriod } from '@/lib/reports/recovered-slots-api';
import { RecallFunnelStages } from '@/components/recall/recall-funnel-stages';
import { SectionError } from '@/components/errors/section-error';
import { EmptyState } from '@/components/shared/empty-state';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { sectionLinkClass } from './today-section';
import { useLoad } from './use-load';

export const recallFunnelSectionCopy = {
  heading: 'Recall del mes',
  description: 'De los controles que ya vencieron este mes, cuántos pacientes contactaste, reservaron y vinieron.',
  link: 'Ver el embudo',
  loading: 'Cargando el recall del mes…',
  error: 'No pudimos cargar el recall del mes.',
  emptyTitle: 'Ningún control ha vencido este mes.',
  emptyDescription: 'Cuando venza el control de un paciente, verás aquí si se le contactó y si reservó.',
};
const copy = recallFunnelSectionCopy;

/** El embudo de recall del mes en curso en Inicio (DX-391, solo ADMIN), de la sede activa o de todas. */
export function RecallFunnelSection({
  token,
  today,
  locationId,
  fmt,
}: {
  token: string;
  /** El día de la sede, AAAA-MM-DD. */
  today: string;
  locationId: string | null;
  fmt: RegionalFormat | null;
}) {
  const month = monthOf(today);
  const load = useLoad(
    () => getRecallFunnel(token, { ...monthPeriod(month), ...(locationId ? { locationId } : {}) }),
    `${month}|${locationId ?? 'all'}`,
    true,
    copy.error,
  );
  const href = `/reportes?tab=recall${locationId ? `&sede=${encodeURIComponent(locationId)}` : ''}`;
  return (
    <section aria-labelledby="inicio-recall-funnel-title" className="flex flex-col gap-3">
      <SectionHeader
        titleId="inicio-recall-funnel-title"
        title={copy.heading}
        description={copy.description}
        className="flex-row items-start justify-between"
        actions={
          <Link href={href} className={sectionLinkClass}>
            {copy.link}
          </Link>
        }
      />
      {load.status === 'error' ? (
        <SectionError description={load.message} onRetry={load.reload} />
      ) : load.status !== 'ready' || !fmt ? (
        <Skeleton role="status" aria-label={copy.loading} className="h-56 w-full rounded-xl" />
      ) : load.data.totals.due === 0 ? (
        <EmptyState role="status" title={copy.emptyTitle} description={copy.emptyDescription} />
      ) : (
        <RecallFunnelStages
          metrics={load.data.totals}
          goalPercent={load.data.bookingGoalPercent}
          hasLocation={locationId !== null}
          fmt={fmt}
        />
      )}
    </section>
  );
}
