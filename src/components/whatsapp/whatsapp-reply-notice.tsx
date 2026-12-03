'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { Appointment } from '@/lib/appointments/appointments-api';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getPatient } from '@/lib/patients/patients-api';
import { resolveWhatsappReply } from '@/lib/whatsapp/whatsapp-api';
import { notifyError } from '@/components/errors/notify';
import { ExternalLink } from '@/components/shared/external-link';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';

const copy = {
  title: 'Respondió por WhatsApp',
  reply: 'Contestar por WhatsApp',
  noPhone: 'El paciente no tiene un teléfono válido para abrir WhatsApp.',
  resolve: 'Atendida',
  resolving: 'Guardando…',
  resolveLabel: 'Marcar como atendida la respuesta por WhatsApp',
  resolveError: 'No pudimos marcar la respuesta como atendida.',
};

/** Dígitos del número internacional («+58 414-1234567» → «584141234567»). */
export function waDigits(international: string | null | undefined): string | null {
  const digits = international?.replace(/\D/g, '') ?? '';
  return digits.length >= 8 ? digits : null;
}

/**
 * DX-126 (absorbe DX-127): el paciente respondió al recordatorio de WhatsApp
 * con texto libre. Se ve en el detalle de la cita, con el texto y el botón
 * wa.me para contestarle desde el teléfono de la clínica. Sin bandeja: la
 * conversación sigue en WhatsApp.
 */
export function WhatsappReplyNotice({
  token,
  appointment,
  onResolved,
}: {
  token: string;
  appointment: Appointment;
  /** DX-126-bis: tras «Atendida», para releer la cita. */
  onResolved?: () => void;
}) {
  const text = appointment.whatsappReplyText ?? null;
  const [digits, setDigits] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  // Oculto en cuanto se marca, sin esperar a que se relea la cita.
  const [resolved, setResolved] = useState(false);

  // DX-126-bis: «Atendida» quita el aviso sin cambiar el estado de la cita.
  async function resolve() {
    setBusy(true);
    try {
      await resolveWhatsappReply(token, appointment.id);
      setResolved(true);
      onResolved?.();
    } catch (err) {
      notifyError(apiErrorMessage(err, copy.resolveError), { onRetry: () => void resolve() });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    getPatient(token, appointment.patientId)
      .then((p) => {
        if (!cancelled) setDigits(waDigits(p.phoneInternational));
      })
      .catch(() => {
        if (!cancelled) setDigits(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, appointment.patientId, text]);

  if (!text || resolved) return null;
  return (
    <Callout
      tone="warning"
      icon={MessageCircle}
      title={copy.title}
      data-testid="whatsapp-reply-notice"
      action={
        <div className="flex flex-wrap gap-2">
          {digits ? (
            <Button asChild variant="secondary" size="sm">
              <ExternalLink href={`https://wa.me/${digits}`}>{copy.reply}</ExternalLink>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={copy.resolveLabel}
            disabled={busy}
            onClick={() => void resolve()}
          >
            {busy ? copy.resolving : copy.resolve}
          </Button>
        </div>
      }
    >
      <p className="whitespace-pre-line break-words">«{text}»</p>
      {digits === null ? <p className="text-sm text-muted">{copy.noPhone}</p> : null}
    </Callout>
  );
}
