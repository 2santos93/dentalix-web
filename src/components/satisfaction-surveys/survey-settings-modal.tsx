'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { RegionalFormat } from '@/lib/format/regional-format';
import {
  isValidReviewUrl,
  SURVEY_LIMITS,
  SURVEY_LINK_DAYS,
  SURVEY_MESSAGES,
  updateSurveySettings,
  type LocationSurveySettings,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { InlineError } from '@/components/errors/inline-error';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';

/** La hora de la franja con el reloj de la sede; 24 es la medianoche del final del día. */
export function surveyHourLabel(hour: number, fmt: RegionalFormat | null): string {
  if (hour === 24) return 'medianoche';
  return fmt ? fmt.clock(hour, 0) : `${hour} h`;
}

/** 409 de la API al activar la encuesta en una sede sin zona horaria. */
const LOCATION_TIMEZONE_REQUIRED = 'LOCATION_TIMEZONE_REQUIRED';

const FROM_HOURS = Array.from({ length: 24 }, (_, h) => h);
const UNTIL_HOURS = Array.from({ length: 24 }, (_, h) => h + 1);

export const surveySettingsModalCopy = {
  title: (location: string) => `Encuesta de satisfacción en ${location}`,
  description: `Tras cada visita atendida, el paciente recibe una pregunta del 0 al 10 y un comentario opcional. El mensaje solo lleva el nombre de la clínica, la fecha de la visita y un enlace de un solo uso que vale ${SURVEY_LINK_DAYS} días.`,
  enabled: 'Enviar la encuesta tras cada visita',
  enabledHint:
    'Solo por el canal preferido del paciente y nunca a quien se dio de baja de los avisos. Una nota de 6 o menos crea una tarea para administración.',
  channelsLegend: 'Canales',
  email: 'Por email',
  emailHint: 'Sale sola, a la hora que toque dentro de la franja.',
  whatsapp: 'Por WhatsApp',
  whatsappHint: 'Recepción la envía desde la cita con un toque (wa.me), con el texto ya escrito.',
  delay: 'Horas después de terminar la visita',
  delayHint: `De ${SURVEY_LIMITS.delayHours.min} a ${SURVEY_LIMITS.delayHours.max}.`,
  interval: 'Días entre dos encuestas al mismo paciente',
  intervalHint: `De ${SURVEY_LIMITS.minIntervalDays.min} a ${SURVEY_LIMITS.minIntervalDays.max}. Evita preguntar de más a quien viene seguido.`,
  windowLegend: 'Franja horaria',
  windowHint: 'Los emails solo salen entre estas horas, con el reloj de la sede.',
  from: 'De',
  until: 'Hasta',
  reviewUrl: 'Enlace para dejar una reseña (opcional)',
  reviewUrlHint:
    'Por ejemplo, el de tu ficha de Google. Se ofrece a todos después de responder, sea cual sea la nota: así lo exigen las plataformas de reseñas.',
  save: 'Guardar',
  genericError: 'No pudimos guardar la encuesta. Intenta de nuevo.',
};

const copy = surveySettingsModalCopy;

type Field = 'delay' | 'interval' | 'window' | 'channel' | 'reviewUrl';
type FieldErrors = Partial<Record<Field, string>>;

/** Qué campo nombra un 400 de la API (mismos textos que la validación local). */
function errorField(message: string): Field | null {
  const entry = (Object.entries(SURVEY_MESSAGES) as [Field, string][]).find(([, text]) => text === message);
  return entry ? entry[0] : null;
}

const inRange = (value: string, min: number, max: number) =>
  /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

interface SurveySettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  settings: LocationSurveySettings;
  /** El formato de ESTA sede (las horas, con su reloj); `null` sin formato. */
  fmt: RegionalFormat | null;
  onSaved: (saved: LocationSurveySettings) => void;
}

/**
 * Activar la encuesta de UNA sede, sus canales, la espera, el intervalo, la
 * franja y el enlace de reseña (DX-171, solo ADMIN). Se valida como la API,
 * con sus mismos textos, y sus 400 van junto a su campo.
 */
export function SurveySettingsModal({ open, onOpenChange, token, settings, fmt, onSaved }: SurveySettingsModalProps) {
  const ids = useId();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [emailEnabled, setEmailEnabled] = useState(settings.emailEnabled);
  const [whatsappEnabled, setWhatsappEnabled] = useState(settings.whatsappEnabled);
  const [delay, setDelay] = useState(String(settings.delayHours));
  const [intervalDays, setIntervalDays] = useState(String(settings.minIntervalDays));
  const [fromHour, setFromHour] = useState(settings.sendFromHour);
  const [untilHour, setUntilHour] = useState(settings.sendUntilHour);
  const [reviewUrl, setReviewUrl] = useState(settings.reviewUrl ?? '');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoneError, setZoneError] = useState<{ message: string; locationId: string | null } | null>(null);

  const fieldId: Record<Field, string> = {
    channel: `${ids}-email`,
    delay: `${ids}-delay`,
    interval: `${ids}-interval`,
    window: `${ids}-until`,
    reviewUrl: `${ids}-review`,
  };
  const channelErrorId = `${ids}-channel-error`;

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    if (enabled && !emailEnabled && !whatsappEnabled) errors.channel = SURVEY_MESSAGES.channel;
    if (!inRange(delay, SURVEY_LIMITS.delayHours.min, SURVEY_LIMITS.delayHours.max))
      errors.delay = SURVEY_MESSAGES.delay;
    if (!inRange(intervalDays, SURVEY_LIMITS.minIntervalDays.min, SURVEY_LIMITS.minIntervalDays.max))
      errors.interval = SURVEY_MESSAGES.interval;
    if (untilHour <= fromHour) errors.window = SURVEY_MESSAGES.window;
    if (!isValidReviewUrl(reviewUrl)) errors.reviewUrl = SURVEY_MESSAGES.reviewUrl;
    return errors;
  }

  function showErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = (['channel', 'delay', 'interval', 'window', 'reviewUrl'] as const).find((f) => errors[f]);
    if (first) document.getElementById(fieldId[first])?.focus();
  }

  async function save() {
    setError(null);
    setZoneError(null);
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      showErrors(errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = await updateSurveySettings(token, settings.locationId, {
        enabled,
        emailEnabled,
        whatsappEnabled,
        delayHours: Number(delay),
        minIntervalDays: Number(intervalDays),
        sendFromHour: fromHour,
        sendUntilHour: untilHour,
        reviewUrl: reviewUrl.trim() ? reviewUrl.trim() : null,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      const message = apiErrorMessage(err, copy.genericError);
      if (err instanceof ApiError && err.code === LOCATION_TIMEZONE_REQUIRED) {
        setZoneError({ message, locationId: err.locationId ?? settings.locationId });
        return;
      }
      const field = err instanceof ApiError && err.status === 400 ? errorField(message) : null;
      if (field) showErrors({ [field]: message });
      else setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title(settings.locationName)}
      description={copy.description}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      submitLabel={copy.save}
      submitting={submitting}
      error={error}
    >
      {zoneError ? (
        <SedeConfigError
          kind="timeZone"
          variant="note"
          description={zoneError.message}
          locationId={zoneError.locationId}
          onRetry={() => void save()}
        />
      ) : null}

      <Checkbox
        id={`${ids}-enabled`}
        checked={enabled}
        onChange={(e) => {
          setEnabled(e.target.checked);
          setFieldErrors((prev) => ({ ...prev, channel: undefined }));
        }}
        label={copy.enabled}
        description={copy.enabledHint}
      />

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={fieldErrors.channel ? channelErrorId : undefined}
        aria-invalid={fieldErrors.channel ? true : undefined}
      >
        <legend className="mb-1 text-sm font-medium text-ink">{copy.channelsLegend}</legend>
        <Checkbox
          id={fieldId.channel}
          checked={emailEnabled}
          onChange={(e) => {
            setEmailEnabled(e.target.checked);
            setFieldErrors((prev) => ({ ...prev, channel: undefined }));
          }}
          label={copy.email}
          description={copy.emailHint}
        />
        <Checkbox
          id={`${ids}-whatsapp`}
          checked={whatsappEnabled}
          onChange={(e) => {
            setWhatsappEnabled(e.target.checked);
            setFieldErrors((prev) => ({ ...prev, channel: undefined }));
          }}
          label={copy.whatsapp}
          description={copy.whatsappHint}
        />
        {fieldErrors.channel ? <InlineError id={channelErrorId}>{fieldErrors.channel}</InlineError> : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor={fieldId.delay} label={copy.delay} hint={copy.delayHint} error={fieldErrors.delay}>
          <Input
            id={fieldId.delay}
            type="number"
            inputMode="numeric"
            value={delay}
            onChange={(e) => {
              setDelay(e.target.value);
              setFieldErrors((prev) => ({ ...prev, delay: undefined }));
            }}
            className="w-28 tabular-nums"
          />
        </FormField>
        <FormField
          htmlFor={fieldId.interval}
          label={copy.interval}
          hint={copy.intervalHint}
          error={fieldErrors.interval}
        >
          <Input
            id={fieldId.interval}
            type="number"
            inputMode="numeric"
            value={intervalDays}
            onChange={(e) => {
              setIntervalDays(e.target.value);
              setFieldErrors((prev) => ({ ...prev, interval: undefined }));
            }}
            className="w-28 tabular-nums"
          />
        </FormField>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium text-ink">{copy.windowLegend}</legend>
        <p className="text-xs text-muted">{copy.windowHint}</p>
        <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
          <FormField htmlFor={`${ids}-from`} label={copy.from}>
            <NativeSelect
              id={`${ids}-from`}
              value={String(fromHour)}
              onChange={(e) => {
                setFromHour(Number(e.target.value));
                setFieldErrors((prev) => ({ ...prev, window: undefined }));
              }}
            >
              {FROM_HOURS.map((h) => (
                <option key={h} value={h}>
                  {surveyHourLabel(h, fmt)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField htmlFor={fieldId.window} label={copy.until} error={fieldErrors.window}>
            <NativeSelect
              id={fieldId.window}
              value={String(untilHour)}
              onChange={(e) => {
                setUntilHour(Number(e.target.value));
                setFieldErrors((prev) => ({ ...prev, window: undefined }));
              }}
            >
              {UNTIL_HOURS.map((h) => (
                <option key={h} value={h}>
                  {surveyHourLabel(h, fmt)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
      </fieldset>

      <FormField
        htmlFor={fieldId.reviewUrl}
        label={copy.reviewUrl}
        hint={copy.reviewUrlHint}
        error={fieldErrors.reviewUrl}
      >
        <Input
          id={fieldId.reviewUrl}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://g.page/r/…"
          value={reviewUrl}
          maxLength={SURVEY_LIMITS.reviewUrlMax}
          onChange={(e) => {
            setReviewUrl(e.target.value);
            setFieldErrors((prev) => ({ ...prev, reviewUrl: undefined }));
          }}
        />
      </FormField>
    </FormModal>
  );
}
