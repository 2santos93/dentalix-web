'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { sedeMoney, sedeNumber } from '@/lib/format/sede-number';
import { useSedeFormat } from '@/lib/locations/use-sede-format';
import { getWhatsappStats, hasAnyMessage, monthLabel, type WhatsappLocationStats } from '@/lib/whatsapp/whatsapp-api';
import { AsyncSection } from '@/components/shared/async-section';
import { SettingsSection } from '@/components/settings/settings-page';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { Skeleton } from '@/components/ui/skeleton';
import { WhatsappMessagesDetail } from './whatsapp-messages-detail';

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
  skipped: 'No enviados',
  skippedHint: 'Sin consentimiento, sin móvil válido o la cita cambió antes de salir. El motivo de cada uno está en «Ver mensajes».',
  cost: 'Coste estimado',
  cap: 'Tope del mes',
  noCap: 'Sin tope',
  capUsage: (used: string, cap: string) => `${used} de ${cap}`,
  capReached: (sede: string) => `${sede} llegó a su tope mensual`,
  capReachedBody: (n: number) =>
    n === 1
      ? 'Los recordatorios por WhatsApp dejaron de salir hasta el mes que viene: 1 no se envió.'
      : `Los recordatorios por WhatsApp dejaron de salir hasta el mes que viene: ${n} no se enviaron.`,
  month: (sede: string, month: string) => `${sede} · ${month}`,
  showDetail: 'Ver mensajes',
  hideDetail: 'Ocultar mensajes',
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
 * civil de la sede — enviados, entregados, leídos, fallidos, no enviados
 * (DX-126-ter) y coste estimado —, y el aviso cuando la sede llegó a su tope
 * mensual.
 */
export function WhatsappMessagesPanel({ token }: { token: string }) {
  const [rows, setRows] = useState<WhatsappLocationStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // DX-126-bis: las sedes con el detalle abierto.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="break-words font-medium text-ink">{copy.month(row.locationName, monthLabel(row.month))}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={open.has(row.locationId)}
                  aria-controls={`whatsapp-detail-${row.locationId}`}
                  onClick={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (next.has(row.locationId)) next.delete(row.locationId);
                      else next.add(row.locationId);
                      return next;
                    })
                  }
                >
                  {open.has(row.locationId) ? copy.hideDetail : copy.showDetail}
                </Button>
              </div>
              {row.capReached && (
                <Callout tone="warning" title={copy.capReached(row.locationName)}>
                  {copy.capReachedBody(row.capped)}
                </Callout>
              )}
              <DescriptionList columns={3} className="max-sm:grid-cols-2">
                <DescriptionItem label={copy.sent} numeric>
                  {sedeNumber(row.sent, fmt)}
                </DescriptionItem>
                <DescriptionItem label={copy.delivered} numeric>
                  {sedeNumber(row.delivered, fmt)}
                </DescriptionItem>
                <DescriptionItem label={copy.read} numeric>
                  {sedeNumber(row.read, fmt)}
                </DescriptionItem>
                <DescriptionItem label={copy.failed} numeric>
                  {sedeNumber(row.failed, fmt)}
                </DescriptionItem>
                {/* DX-126-ter: los que la revisión antes de enviar dejó fuera. */}
                <DescriptionItem label={copy.skipped} numeric>
                  <span data-testid="whatsapp-skipped">{sedeNumber(row.skipped, fmt)}</span>
                </DescriptionItem>
                <DescriptionItem label={copy.cost} numeric>
                  {sedeMoney(row.estimatedCostUsd, row.costCurrency, fmt)}
                </DescriptionItem>
                <DescriptionItem label={copy.cap} numeric>
                  {row.monthlyCap === null
                    ? copy.noCap
                    : copy.capUsage(sedeNumber(row.sent + row.pending, fmt), sedeNumber(row.monthlyCap, fmt))}
                </DescriptionItem>
              </DescriptionList>
              {row.skipped > 0 && <p className="text-sm text-muted">{copy.skippedHint}</p>}
              {open.has(row.locationId) && (
                <div id={`whatsapp-detail-${row.locationId}`} className="border-t border-border-subtle pt-3">
                  <WhatsappMessagesDetail token={token} locationId={row.locationId} locationName={row.locationName} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </AsyncSection>
    </SettingsSection>
  );
}
