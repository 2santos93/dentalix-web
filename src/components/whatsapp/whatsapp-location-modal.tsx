'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { MAX_LEAD_HOURS, MAX_REMINDER_LEADS, MIN_LEAD_HOURS } from '@/lib/reminders/reminders-api';
import { saveWhatsappLocation, type LocationWhatsappSettings } from '@/lib/whatsapp/whatsapp-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

const MAX_CAP = 1_000_000;

const copy = {
  title: (location: string) => `WhatsApp de ${location}`,
  description:
    'El mensaje lleva solo el nombre del paciente, la fecha, la hora y la sede, con los botones Confirmar, Cancelar y Llamarme.',
  enabled: 'Enviar recordatorios por WhatsApp',
  enabledHint: 'Una cita confirmada solo recibe el del mismo día.',
  needsChannel: 'Configura primero el canal de WhatsApp de la clínica.',
  leads: 'Cuándo se envían (horas antes)',
  leadsHint: `Separadas por comas, de ${MIN_LEAD_HOURS} a ${MAX_LEAD_HOURS}. Hasta ${MAX_REMINDER_LEADS}. Por ejemplo: 48, 2.`,
  cap: 'Tope mensual de mensajes (opcional)',
  capHint: 'Al llegar, la sede deja de enviar hasta el mes siguiente y el panel lo avisa. Vacío: sin tope.',
  save: 'Guardar',
  invalidLeads: `Cada antelación debe ser un número entero de ${MIN_LEAD_HOURS} a ${MAX_LEAD_HOURS}, sin repetir, hasta ${MAX_REMINDER_LEADS}.`,
  noLeads: 'Para activar los recordatorios elige al menos una antelación.',
  invalidCap: `El tope mensual debe ser un número entero de 1 a ${MAX_CAP.toLocaleString('es')} (o vacío).`,
  genericError: 'No pudimos guardar el WhatsApp de la sede. Intenta de nuevo.',
};

interface WhatsappLocationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  settings: LocationWhatsappSettings;
  channelConfigured: boolean;
  onSaved: (saved: LocationWhatsappSettings) => void;
}

/** «48, 2» → [48, 2]; un error en español si no vale. */
export function parseLeadList(text: string, enabled: boolean): number[] | string {
  const parts = text
    .split(/[,;\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hours = parts.map(Number);
  if (
    hours.length > MAX_REMINDER_LEADS ||
    hours.some((h) => !Number.isInteger(h) || h < MIN_LEAD_HOURS || h > MAX_LEAD_HOURS) ||
    new Set(hours).size !== hours.length
  ) {
    return copy.invalidLeads;
  }
  if (enabled && hours.length === 0) return copy.noLeads;
  return [...hours].sort((a, b) => b - a);
}

/** DX-126: activo, antelaciones y tope mensual del WhatsApp de UNA sede. */
export function WhatsappLocationModal({
  open,
  onOpenChange,
  token,
  settings,
  channelConfigured,
  onSaved,
}: WhatsappLocationModalProps) {
  const ids = useId();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [leads, setLeads] = useState(settings.leadHours.join(', '));
  const [cap, setCap] = useState(settings.monthlyCap === null ? '' : String(settings.monthlyCap));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = parseLeadList(leads, enabled);
    if (typeof parsed === 'string') return setError(parsed);
    const capValue = cap.trim() === '' ? null : Number(cap);
    if (capValue !== null && (!Number.isInteger(capValue) || capValue < 1 || capValue > MAX_CAP)) {
      return setError(copy.invalidCap);
    }
    setSubmitting(true);
    try {
      const saved = await saveWhatsappLocation(token, settings.locationId, {
        enabled,
        leadHours: parsed,
        monthlyCap: capValue,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, copy.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  const leadsId = `${ids}-leads`;
  const capId = `${ids}-cap`;

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title(settings.locationName)}
      description={copy.description}
      onSubmit={handleSubmit}
      submitLabel={copy.save}
      submitting={submitting}
      error={error}
    >
      <Checkbox
        id={`${ids}-enabled`}
        checked={enabled}
        disabled={!channelConfigured && !settings.enabled}
        onChange={(e) => setEnabled(e.target.checked)}
        label={copy.enabled}
        description={channelConfigured ? copy.enabledHint : copy.needsChannel}
      />
      <FormField htmlFor={leadsId} label={copy.leads} hint={copy.leadsHint}>
        <Input
          id={leadsId}
          inputMode="numeric"
          value={leads}
          onChange={(e) => setLeads(e.target.value)}
          className="h-11 tabular-nums sm:h-10"
        />
      </FormField>
      <FormField htmlFor={capId} label={copy.cap} hint={copy.capHint}>
        <Input
          id={capId}
          inputMode="numeric"
          value={cap}
          onChange={(e) => setCap(e.target.value)}
          className="h-11 w-40 tabular-nums sm:h-10"
        />
      </FormField>
    </FormModal>
  );
}
