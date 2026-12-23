'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import Link from 'next/link';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { minutesToTime, timeToMinutes, WEEKDAY_LABELS } from '@/lib/locations/schedule-api';
import { ONLINE_BOOKING_SETTINGS_HREF } from '@/lib/online-booking/online-booking-api';
import {
  ASSISTANT_MESSAGES,
  ASSISTANT_OPTIONS,
  ASSISTANT_OPTION_LABELS,
  ASSISTANT_WELCOME_MAX,
  saveWhatsappAssistant,
  type WhatsappAssistantOption,
  type WhatsappAssistantSettings,
} from '@/lib/whatsapp/whatsapp-api';
import { InlineError } from '@/components/errors/inline-error';
import { weekOrder } from '@/components/locations/week-order';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { Callout } from '@/components/ui/callout';
import { Checkbox } from '@/components/ui/checkbox';
import { TimeField } from '@/components/ui/date-field';
import { useDateLocale } from '@/components/ui/date-locale';
import { Textarea } from '@/components/ui/textarea';

/** Medianoche del final del día: la API la guarda como 1440 y el campo la escribe 00:00. */
const END_OF_DAY = 1440;

const OPTION_HINTS: Record<WhatsappAssistantOption, string> = {
  CONFIRM: 'Ve su próxima cita y la confirma con un botón.',
  RESCHEDULE: 'Elige entre las próximas horas libres de su mismo profesional.',
  BOOK: 'Ofrece las mismas citas que la reserva online. Un número desconocido queda como prospecto.',
};

export const assistantModalCopy = {
  title: (location: string) => `Asistente de WhatsApp de ${location}`,
  description:
    'Contesta en español a quien escribe al número de la clínica, con un menú de botones. Nunca dice apellidos, importes ni datos clínicos.',
  enabled: 'Contestar automáticamente',
  enabledHint: 'Lo que no pueda resolver pasa a recepción como una tarea.',
  needsChannel: 'Configura primero el canal de WhatsApp de la clínica.',
  welcome: 'Mensaje de bienvenida (opcional)',
  welcomeHint: `Va antes del menú. Hasta ${ASSISTANT_WELCOME_MAX} caracteres. Vacío: el saludo de siempre, con el nombre de la clínica.`,
  options: 'Qué puede hacer el paciente',
  optionsHint: '«Hablar con recepción» se ofrece siempre.',
  onlineOffTitle: 'La reserva online está apagada',
  onlineOff: 'Hasta que la enciendas, quien pida una cita pasará a recepción.',
  onlineLink: 'Ir a Reserva online',
  attention: 'Cuándo atiende recepción',
  attentionHint: 'El asistente contesta a cualquier hora. Fuera de este horario avisa de que recepción responderá después.',
  from: 'Desde',
  until: 'Hasta',
  untilHint: '00:00 es la medianoche del final del día.',
  save: 'Guardar',
  genericError: 'No pudimos guardar el asistente. Intenta de nuevo.',
};
const copy = assistantModalCopy;

type Field = 'welcomeTooLong' | 'days' | 'hours';
type FieldErrors = Partial<Record<Field, string>>;

/** Qué campo nombra un 400 de la API (mismos textos que la validación local). */
function errorField(message: string): Field | null {
  const entry = (Object.entries(ASSISTANT_MESSAGES) as [Field, string][]).find(([, text]) => text === message);
  return entry ? entry[0] : null;
}

interface WhatsappAssistantModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  settings: WhatsappAssistantSettings;
  channelConfigured: boolean;
  /** ¿Está encendida la reserva online? `null` si no se sabe: no se avisa. */
  onlineBookingEnabled: boolean | null;
  onSaved: (saved: WhatsappAssistantSettings) => void;
}

/** DX-575: activo, bienvenida, opciones y horario del asistente de UNA sede. */
export function WhatsappAssistantModal({
  open,
  onOpenChange,
  token,
  settings,
  channelConfigured,
  onlineBookingEnabled,
  onSaved,
}: WhatsappAssistantModalProps) {
  const ids = useId();
  const { locale } = useDateLocale();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [welcome, setWelcome] = useState(settings.welcomeText ?? '');
  const [options, setOptions] = useState<WhatsappAssistantOption[]>(settings.options);
  const [days, setDays] = useState<number[]>(settings.attentionDays);
  const [from, setFrom] = useState<string | null>(minutesToTime(settings.attentionFromMinute));
  const [until, setUntil] = useState<string | null>(minutesToTime(settings.attentionUntilMinute % END_OF_DAY));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const order = weekOrder(locale);
  const fieldId: Record<Field, string> = {
    welcomeTooLong: `${ids}-welcome`,
    days: `${ids}-day-${order[0]}`,
    hours: `${ids}-until`,
  };
  const daysErrorId = `${ids}-days-error`;
  const optionsHintId = `${ids}-options-hint`;
  const attentionHintId = `${ids}-attention-hint`;

  const fromMinute = from === null ? null : timeToMinutes(from);
  const untilMinute = until === null ? null : timeToMinutes(until) || END_OF_DAY;

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    if ([...welcome.trim()].length > ASSISTANT_WELCOME_MAX) errors.welcomeTooLong = ASSISTANT_MESSAGES.welcomeTooLong;
    if (days.length === 0) errors.days = ASSISTANT_MESSAGES.days;
    if (fromMinute === null || untilMinute === null || untilMinute <= fromMinute)
      errors.hours = ASSISTANT_MESSAGES.hours;
    return errors;
  }

  function showErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = (['welcomeTooLong', 'days', 'hours'] as const).find((f) => errors[f]);
    if (first) document.getElementById(fieldId[first])?.focus();
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const errors = validate();
    if (Object.keys(errors).length > 0 || fromMinute === null || untilMinute === null) return showErrors(errors);
    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = await saveWhatsappAssistant(token, settings.locationId, {
        enabled,
        welcomeText: welcome.trim() || null,
        options: ASSISTANT_OPTIONS.filter((o) => options.includes(o)),
        attentionDays: [...days].sort((a, b) => a - b),
        attentionFromMinute: fromMinute,
        attentionUntilMinute: untilMinute,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      const message = apiErrorMessage(err, copy.genericError);
      const field = err instanceof ApiError && err.status === 400 ? errorField(message) : null;
      if (field) showErrors({ [field]: message });
      else setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  const toggle = <T,>(list: T[], value: T, on: boolean): T[] =>
    on ? [...list.filter((v) => v !== value), value] : list.filter((v) => v !== value);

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

      <fieldset className="flex flex-col gap-2" aria-describedby={optionsHintId}>
        <legend className="mb-1 text-sm font-medium text-ink">{copy.options}</legend>
        <p id={optionsHintId} className="text-xs text-muted">
          {copy.optionsHint}
        </p>
        {ASSISTANT_OPTIONS.map((option) => (
          <Checkbox
            key={option}
            id={`${ids}-option-${option}`}
            checked={options.includes(option)}
            onChange={(e) => setOptions((prev) => toggle(prev, option, e.target.checked))}
            label={ASSISTANT_OPTION_LABELS[option]}
            description={OPTION_HINTS[option]}
          />
        ))}
        {options.includes('BOOK') && onlineBookingEnabled === false ? (
          <Callout tone="warning" title={copy.onlineOffTitle}>
            <p>{copy.onlineOff}</p>
            <Link href={ONLINE_BOOKING_SETTINGS_HREF} className="text-primary-text underline-offset-4 hover:underline">
              {copy.onlineLink}
            </Link>
          </Callout>
        ) : null}
      </fieldset>

      <FormField
        htmlFor={fieldId.welcomeTooLong}
        label={copy.welcome}
        hint={copy.welcomeHint}
        error={fieldErrors.welcomeTooLong}
      >
        <Textarea
          id={fieldId.welcomeTooLong}
          rows={3}
          autoGrow
          value={welcome}
          aria-invalid={fieldErrors.welcomeTooLong ? true : undefined}
          onChange={(e) => {
            setWelcome(e.target.value);
            setFieldErrors((prev) => ({ ...prev, welcomeTooLong: undefined }));
          }}
        />
      </FormField>

      <fieldset
        className="flex flex-col gap-3"
        aria-describedby={fieldErrors.days ? `${attentionHintId} ${daysErrorId}` : attentionHintId}
      >
        <legend className="mb-1 text-sm font-medium text-ink">{copy.attention}</legend>
        <p id={attentionHintId} className="text-xs text-muted">
          {copy.attentionHint}
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {order.map((day) => (
            <Checkbox
              key={day}
              id={`${ids}-day-${day}`}
              checked={days.includes(day)}
              onChange={(e) => {
                setDays((prev) => toggle(prev, day, e.target.checked));
                setFieldErrors((prev) => ({ ...prev, days: undefined }));
              }}
              label={WEEKDAY_LABELS[day]}
            />
          ))}
        </div>
        {fieldErrors.days ? <InlineError id={daysErrorId}>{fieldErrors.days}</InlineError> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField htmlFor={`${ids}-from`} label={copy.from}>
            <TimeField
              id={`${ids}-from`}
              label={copy.from}
              value={from}
              onChange={(value) => {
                setFrom(value);
                setFieldErrors((prev) => ({ ...prev, hours: undefined }));
              }}
            />
          </FormField>
          <FormField htmlFor={fieldId.hours} label={copy.until} hint={copy.untilHint} error={fieldErrors.hours}>
            <TimeField
              id={fieldId.hours}
              label={copy.until}
              value={until}
              aria-invalid={fieldErrors.hours ? true : undefined}
              onChange={(value) => {
                setUntil(value);
                setFieldErrors((prev) => ({ ...prev, hours: undefined }));
              }}
            />
          </FormField>
        </div>
      </fieldset>
    </FormModal>
  );
}
