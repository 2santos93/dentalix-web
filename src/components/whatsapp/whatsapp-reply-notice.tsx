'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { Appointment } from '@/lib/appointments/appointments-api';
import { getPatient } from '@/lib/patients/patients-api';
import { ExternalLink } from '@/components/shared/external-link';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';

const copy = {
  title: 'Respondió por WhatsApp',
  reply: 'Contestar por WhatsApp',
  noPhone: 'El paciente no tiene un teléfono válido para abrir WhatsApp.',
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
export function WhatsappReplyNotice({ token, appointment }: { token: string; appointment: Appointment }) {
  const text = appointment.whatsappReplyText ?? null;
  const [digits, setDigits] = useState<string | null | undefined>(undefined);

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

  if (!text) return null;
  return (
    <Callout
      tone="warning"
      icon={MessageCircle}
      title={copy.title}
      data-testid="whatsapp-reply-notice"
      action={
        digits ? (
          <Button asChild variant="secondary" size="sm">
            <ExternalLink href={`https://wa.me/${digits}`}>{copy.reply}</ExternalLink>
          </Button>
        ) : undefined
      }
    >
      <p className="whitespace-pre-line break-words">«{text}»</p>
      {digits === null ? <p className="text-sm text-muted">{copy.noPhone}</p> : null}
    </Callout>
  );
}
