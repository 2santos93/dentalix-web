'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { Appointment } from '@/lib/appointments/appointments-api';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getWhatsappReplyContact, resolveWhatsappReply, type WhatsappReplyContact } from '@/lib/whatsapp/whatsapp-api';
import { FieldError } from '@/components/errors/field-error';
import { notifyError } from '@/components/errors/notify';
import { ExternalLink } from '@/components/shared/external-link';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';

const copy = {
  title: 'Respondió por WhatsApp',
  reply: 'Contestar por WhatsApp',
  noPhone: 'El paciente no tiene un móvil válido para abrir WhatsApp. Añádelo en su ficha para contestarle.',
  responsibleNoPhone: (name: string | null) =>
    name
      ? `${name}, quien recibe los avisos del paciente, no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables.`
      : 'Quien recibe los avisos del paciente no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables.',
  toResponsible: (name: string | null) =>
    name
      ? `Se contesta a ${name}, quien recibe los avisos del paciente.`
      : 'Se contesta a quien recibe los avisos del paciente.',
  contactError: 'Móvil no disponible',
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

/** DX-126-ter: a quién se contesta o, sin móvil válido, por qué no hay enlace. */
function ReplyContactHint({ contact }: { contact: WhatsappReplyContact | null | undefined }) {
  if (!contact) return null;
  const text =
    contact.missing === 'RESPONSIBLE_NO_MOBILE'
        ? copy.responsibleNoPhone(contact.name)
        : contact.missing === 'NO_MOBILE'
          ? copy.noPhone
          : contact.recipientKind === 'RESPONSIBLE'
            ? copy.toResponsible(contact.name)
            : null;
  if (!text) return null;
  return (
    <p className="text-sm text-muted" data-testid="whatsapp-reply-contact">
      {text}
    </p>
  );
}

/**
 * DX-126 (absorbe DX-127): el paciente respondió al recordatorio de WhatsApp
 * con texto libre. Se ve en el detalle de la cita, con el texto y el botón
 * wa.me para contestarle desde el teléfono de la clínica. Sin bandeja: la
 * conversación sigue en WhatsApp. DX-126-ter: el enlace abre el móvil al que
 * fue el recordatorio (el del responsable de avisos de un menor), que da la API.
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
  const [contact, setContact] = useState<WhatsappReplyContact | null | undefined>(undefined);
  const digits = contact ? waDigits(contact.phoneE164) : null;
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

  // DX-126-ter: el móvil lo decide la API (el del responsable de avisos, si
  // lo hay); undefined = cargando, null = no se pudo cargar (escalón 2: el
  // botón cae y en su sitio queda el reintento).
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    getWhatsappReplyContact(token, appointment.id)
      .then((c) => {
        if (!cancelled) setContact(c);
      })
      .catch(() => {
        if (!cancelled) setContact(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, appointment.id, text, reloadKey]);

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
          ) : contact === null ? (
            <FieldError
              label={copy.contactError}
              className="h-8"
              onRetry={() => {
                setContact(undefined);
                setReloadKey((k) => k + 1);
              }}
            />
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
      <ReplyContactHint contact={contact} />
    </Callout>
  );
}
