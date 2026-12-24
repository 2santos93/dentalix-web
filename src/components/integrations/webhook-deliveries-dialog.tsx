'use client';
import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  eventLabel,
  listWebhookDeliveries,
  resendWebhookDelivery,
  type WebhookDelivery,
  type WebhookEndpoint,
} from '@/lib/integrations/integrations-api';
import type { SedeStamp } from '@/lib/locations/sede-stamp';
import { AsyncSection } from '@/components/shared/async-section';
import { InlineError } from '@/components/errors/inline-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export const deliveriesCopy = {
  title: (name: string) => `Entregas de «${name}»`,
  description: 'Las últimas 50. Si una falla se reintenta sola durante unas dos horas; el registro se guarda 30 días.',
  loadError: 'No pudimos cargar las entregas.',
  empty: 'Todavía no hay avisos',
  emptyHint: 'Aparecerán aquí en cuanto cambie una cita o un cobro.',
  states: { PENDING: 'En camino', DELIVERED: 'Entregado', FAILED: 'Falló' } as const,
  attempts: (n: number) => (n === 1 ? '1 intento' : `${n} intentos`),
  responded: (status: number) => `Respondió ${status}`,
  errors: {
    TIMEOUT: 'No respondió a tiempo',
    ADDRESS_NOT_ALLOWED: 'La dirección no es pública',
    URL_NOT_ALLOWED: 'La dirección no es pública',
    ENDPOINT_DISABLED: 'El destino estaba en pausa',
    INTERRUPTED: 'Se interrumpió el envío',
  } as Record<string, string>,
  noConnection: 'No se pudo conectar',
  resend: 'Reenviar',
  resendLabel: (event: string, when: string) => `Reenviar «${event}» del ${when}`,
  resent: 'Aviso en camino.',
  resendError: 'No pudimos reenviarlo. Intenta de nuevo.',
};
const copy = deliveriesCopy;

const TONE = { PENDING: 'info', DELIVERED: 'success', FAILED: 'danger' } as const;

function outcome(delivery: WebhookDelivery): string | null {
  if (delivery.errorCode) return copy.errors[delivery.errorCode] ?? copy.noConnection;
  return delivery.responseStatus === null ? null : copy.responded(delivery.responseStatus);
}

/** Lo último que se mandó a un destino, y volver a mandarlo (DX-578). */
export function WebhookDeliveriesDialog({
  token,
  endpoint,
  stamp,
  onClose,
}: {
  token: string;
  endpoint: WebhookEndpoint;
  stamp: SedeStamp;
  onClose: () => void;
}) {
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; error: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listWebhookDeliveries(token, endpoint.id);
        if (cancelled) return;
        setDeliveries(data);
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
  }, [token, endpoint.id, reloadKey]);

  async function resend(id: string) {
    setSendingId(id);
    setResult(null);
    try {
      const saved = await resendWebhookDelivery(token, id);
      setDeliveries((prev) => prev.map((d) => (d.id === id ? saved : d)));
      setResult({ id, error: null });
    } catch (err) {
      setResult({ id, error: apiErrorMessage(err, copy.resendError) });
    } finally {
      setSendingId(null);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent fullScreenOnMobile>
        <DialogHeader>
          <DialogTitle>{copy.title(endpoint.name)}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <p role="status" className="sr-only">
          {result && !result.error ? copy.resent : ''}
        </p>
        <AsyncSection
          loading={loading}
          error={error}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={deliveries.length === 0}
          emptyTitle={copy.empty}
          emptyDescription={copy.emptyHint}
          emptyIcon={<Send aria-hidden />}
        >
          <ul className="flex flex-col divide-y divide-border-subtle">
            {deliveries.map((delivery) => {
              const when = stamp.dateTime(delivery.occurredAt);
              const event = eventLabel(delivery.eventType);
              return (
                <li key={delivery.id} className="flex flex-col gap-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-medium text-ink">{event}</span>
                      <span className="text-xs text-muted tabular-nums">
                        {[when, delivery.attempts > 0 ? copy.attempts(delivery.attempts) : null, outcome(delivery)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <Badge variant={TONE[delivery.state]} dot>
                      {copy.states[delivery.state]}
                    </Badge>
                  </div>
                  {delivery.state !== 'PENDING' && endpoint.active ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="self-start"
                      aria-label={copy.resendLabel(event, when)}
                      loading={sendingId === delivery.id}
                      disabled={sendingId !== null}
                      onClick={() => void resend(delivery.id)}
                    >
                      {copy.resend}
                    </Button>
                  ) : null}
                  {result?.id === delivery.id && result.error ? <InlineError>{result.error}</InlineError> : null}
                </li>
              );
            })}
          </ul>
        </AsyncSection>
      </DialogContent>
    </Dialog>
  );
}
