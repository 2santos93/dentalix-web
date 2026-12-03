'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { sedeMoney } from '@/lib/format/sede-number';
import { useSedeFormat } from '@/lib/locations/use-sede-format';
import { getWhatsappStats, hasAnyMessage, monthLabel, type WhatsappLocationStats } from '@/lib/whatsapp/whatsapp-api';
import { AsyncSection } from '@/components/shared/async-section';
import { SettingsSection } from '@/components/settings/settings-page';
import { Callout } from '@/components/ui/callout';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { Skeleton } from '@/components/ui/skeleton';

const copy = {
  title: 'Mensajes',
  description: 'Los recordatorios por WhatsApp de este mes en cada sede, con su coste estimado.',
  loadError: 'No pudimos cargar los mensajes enviados.',
  empty: 'Aún no se han enviado recordatorios',
  emptyHint:
    'Cuando una sede con WhatsApp activo envíe el primero, aquí verás cuántos salieron, se entregaron o fallaron.',
  sent: 'Enviados',
  delivered: 'Entregados',
  read: 'Leídos',
  failed: 'Fallidos',
  cost: 'Coste estimado',
  cap: 'Tope del mes',
  noCap: 'Sin tope',
  capUsage: (used: number, cap: number) => `${used.toLocaleString('es')} de ${cap.toLocaleString('es')}`,
  capReached: (sede: string) => `${sede} llegó a su tope mensual`,
  capReachedBody: (n: number) =>
    n === 1
      ? 'Los recordatorios por WhatsApp dejaron de salir hasta el mes que viene: 1 no se envió.'
      : `Los recordatorios por WhatsApp dejaron de salir hasta el mes que viene: ${n} no se enviaron.`,
  month: (sede: string, month: string) => `${sede} · ${month}`,
};

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      {[0, 1].map((i) => (
        <Skeleton key={i} className="h-32 w-full rounded-xl" />
      ))}
    </div>
  );
}

/**
 * DX-126: panel «Mensajes» (Ajustes › Recordatorios): por sede, lo del mes
 * civil de la sede — enviados, entregados, leídos, fallidos y coste
 * estimado —, y el aviso cuando la sede llegó a su tope mensual.
 */
export function WhatsappMessagesPanel({ token }: { token: string }) {
  const [rows, setRows] = useState<WhatsappLocationStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const format = useSedeFormat(token);
  const fmt = format.status === 'ready' ? format.fmt : null;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await getWhatsappStats(token);
        if (cancelled) return;
        setRows(data);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  return (
    <SettingsSection title={copy.title} description={copy.description}>
      <AsyncSection
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={!hasAnyMessage(rows)}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<MessageCircle aria-hidden />}
        skeleton={<PanelSkeleton />}
      >
        <ul className="flex flex-col gap-3" aria-label={copy.title}>
          {rows.map((row) => (
            <li
              key={row.locationId}
              className="flex flex-col gap-3 rounded-xl border border-border bg-surface px-4 py-4 sm:px-6"
            >
              <p className="break-words font-medium text-ink">{copy.month(row.locationName, monthLabel(row.month))}</p>
              {row.capReached && (
                <Callout tone="warning" title={copy.capReached(row.locationName)}>
                  {copy.capReachedBody(row.capped)}
                </Callout>
              )}
              <DescriptionList columns={3} className="max-sm:grid-cols-2">
                <DescriptionItem label={copy.sent} numeric>
                  {row.sent.toLocaleString('es')}
                </DescriptionItem>
                <DescriptionItem label={copy.delivered} numeric>
                  {row.delivered.toLocaleString('es')}
                </DescriptionItem>
                <DescriptionItem label={copy.read} numeric>
                  {row.read.toLocaleString('es')}
                </DescriptionItem>
                <DescriptionItem
                  label={copy.failed}
                  numeric
                  valueClassName={row.failed > 0 ? 'text-danger' : undefined}
                >
                  {row.failed.toLocaleString('es')}
                </DescriptionItem>
                <DescriptionItem label={copy.cost} numeric>
                  {sedeMoney(row.estimatedCostUsd, 'USD', fmt)}
                </DescriptionItem>
                <DescriptionItem label={copy.cap} numeric>
                  {row.monthlyCap === null ? copy.noCap : copy.capUsage(row.sent + row.pending, row.monthlyCap)}
                </DescriptionItem>
              </DescriptionList>
            </li>
          ))}
        </ul>
      </AsyncSection>
    </SettingsSection>
  );
}
