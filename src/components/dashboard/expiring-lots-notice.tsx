'use client';
import Link from 'next/link';
import { CalendarClock } from 'lucide-react';
import { EXPIRING_DEFAULT_DAYS, listExpiringLots } from '@/lib/inventory/inventory-api';
import { SectionError } from '@/components/errors/section-error';
import { Callout } from '@/components/ui/callout';
import { Skeleton } from '@/components/ui/skeleton';
import { sectionLinkClass } from './today-section';
import { useLoad } from './use-load';

export const EXPIRING_LOTS_HREF = '/inventory/caducan-pronto';

export const expiringNoticeCopy = {
  title: (n: number) =>
    n === 1
      ? `1 lote caduca en ${EXPIRING_DEFAULT_DAYS} días`
      : `${n} lotes caducan en ${EXPIRING_DEFAULT_DAYS} días`,
  detail: (expired: number, soon: number) => {
    const parts: string[] = [];
    if (expired > 0) parts.push(expired === 1 ? '1 ya caducado' : `${expired} ya caducados`);
    if (soon > 0) parts.push(soon === 1 ? '1 por caducar' : `${soon} por caducar`);
    return `${parts.join(' y ')}. Los caducados no se descuentan solos: retíralos eligiendo el lote.`;
  },
  link: 'Ver lotes',
  loading: 'Cargando los lotes que caducan…',
  error: 'No se pudieron contar los lotes que caducan.',
};
const copy = expiringNoticeCopy;

/**
 * Aviso de Inicio «N lotes caducan en 30 días» (DX-078): `total` de
 * `GET /inventory/expiring` en la sede del selector, CON los caducados (decisión
 * del coordinador), y el desglose caducados / por caducar con `expired`. Sin
 * lotes que avisar no pinta nada; si falla, su escalón 1 con Reintentar.
 */
export function ExpiringLotsNotice({ token, scopeKey }: { token: string; scopeKey: string }) {
  const load = useLoad(() => listExpiringLots(token, EXPIRING_DEFAULT_DAYS), `expiring|${scopeKey}`, true, copy.error);
  if (load.status === 'error') return <SectionError description={load.message} onRetry={load.reload} />;
  if (load.status !== 'ready') {
    return <Skeleton role="status" aria-label={copy.loading} className="h-16 w-full rounded-xl" />;
  }
  const { total, items } = load.data;
  if (total === 0) return null;
  const expired = items.filter((l) => l.expired).length;
  return (
    <Callout
      tone={expired > 0 ? 'danger' : 'warning'}
      icon={CalendarClock}
      title={copy.title(total)}
      titleAs="h2"
      data-testid="inicio-expiring-lots"
      action={
        <Link href={EXPIRING_LOTS_HREF} className={sectionLinkClass}>
          {copy.link}
        </Link>
      }
    >
      {copy.detail(expired, total - expired)}
    </Callout>
  );
}
