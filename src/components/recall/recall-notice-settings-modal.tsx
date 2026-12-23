'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { ApiError } from '@/lib/api/api-error';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { windowHourLabel } from '@/lib/format/window-hour';
import {
  RECALL_NOTICE_FIELDS,
  RECALL_NOTICE_LIMITS as LIMITS,
  RECALL_NOTICE_WINDOW_MESSAGE,
  recallNoticeErrorField,
  updateRecallNoticeSettings,
  type LocationRecallNoticeSettings,
  type RecallNoticeField,
  type RecallNoticeNumberField,
} from '@/lib/recall/recall-notice-settings-api';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { parseBoundedInt } from './recall-settings-modal';

/** 409 de la API al activar los avisos en una sede sin zona horaria. */
const LOCATION_TIMEZONE_REQUIRED = 'LOCATION_TIMEZONE_REQUIRED';

const FROM_HOURS = Array.from({ length: 24 }, (_, h) => h);
const UNTIL_HOURS = Array.from({ length: 24 }, (_, h) => h + 1);

const between = (field: RecallNoticeNumberField) => `De ${LIMITS[field].min} a ${LIMITS[field].max}.`;

export const recallNoticeModalCopy = {
  title: (location: string) => `Avisos automáticos en ${location}`,
  description:
    'El paciente recibe un email que le recuerda que le toca volver, sin decir qué control es ni ningún dato clínico.',
  enabled: 'Enviar avisos automáticos de recall',
  enabledHint:
    'Se detienen solos si el paciente tiene cita, rechaza, se da de baja de los avisos o se archiva, y si se pausa su recall. A quien prefiere WhatsApp le escribe recepción desde la lista de recall.',
  fields: {
    daysBefore: { label: 'Primer aviso (días antes)', hint: `${between('daysBefore')} Con 0, el primero sale el día del vencimiento.` },
    repeatEveryDays: { label: 'Repetir cada (días)', hint: `${between('repeatEveryDays')} Se cuentan desde el vencimiento.` },
    maxNotices: { label: 'Tope de avisos', hint: `${between('maxNotices')} Por cada vencimiento.` },
    maxMonthsOverdue: { label: 'Dejar de avisar a los (meses)', hint: `${between('maxMonthsOverdue')} Manda el tope que llegue antes.` },
  } satisfies Record<RecallNoticeNumberField, { label: string; hint: string }>,
  windowLegend: 'Franja horaria',
  windowHint: 'Los emails solo salen entre estas horas, con el reloj de la sede.',
  from: 'De',
  until: 'Hasta',
  save: 'Guardar',
  genericError: 'No pudimos guardar los avisos automáticos. Intenta de nuevo.',
};
const copy = recallNoticeModalCopy;

type FieldErrors = Partial<Record<RecallNoticeField, string>>;

/**
 * Los avisos automáticos de UNA sede (DX-391, solo ADMIN): si salen, cada
 * cuánto, hasta cuándo y en qué franja. Se valida como la API, con sus textos,
 * y sus 400 van junto al campo. El padre lo monta con una `key` por apertura.
 */
export function RecallNoticeSettingsModal({
  open,
  onOpenChange,
  token,
  settings,
  fmt,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  settings: LocationRecallNoticeSettings;
  /** El formato de ESTA sede (las horas, con su reloj); `null` sin formato. */
  fmt: RegionalFormat | null;
  onSaved: (saved: LocationRecallNoticeSettings) => void;
}) {
  const ids = useId();
  const fieldId = (field: RecallNoticeField) => `${ids}-${field}`;
  const [enabled, setEnabled] = useState(settings.enabled);
  const [draft, setDraft] = useState<Record<RecallNoticeNumberField, string>>({
    daysBefore: String(settings.daysBefore),
    repeatEveryDays: String(settings.repeatEveryDays),
    maxNotices: String(settings.maxNotices),
    maxMonthsOverdue: String(settings.maxMonthsOverdue),
  });
  const [fromHour, setFromHour] = useState(settings.sendFromHour);
  const [untilHour, setUntilHour] = useState(settings.sendUntilHour);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  // La sede no tiene zona horaria: sin ella no se sabe la franja (el arreglo está en Ajustes › Sedes).
  const [zoneError, setZoneError] = useState<{ message: string; locationId: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function showErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = ([...RECALL_NOTICE_FIELDS, 'window'] as const).find((f) => errors[f]);
    if (first) document.getElementById(fieldId(first))?.focus();
  }

  const clearError = (field: RecallNoticeField) => setFieldErrors((prev) => ({ ...prev, [field]: undefined }));

  async function save() {
    setError(null);
    setZoneError(null);
    const errors: FieldErrors = {};
    const values = {} as Record<RecallNoticeNumberField, number>;
    for (const field of RECALL_NOTICE_FIELDS) {
      const { min, max, message } = LIMITS[field];
      const value = parseBoundedInt(draft[field], min, max);
      if (value === null) errors[field] = message;
      else values[field] = value;
    }
    if (untilHour <= fromHour) errors.window = RECALL_NOTICE_WINDOW_MESSAGE;
    showErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const saved = await updateRecallNoticeSettings(token, settings.locationId, {
        enabled,
        ...values,
        sendFromHour: fromHour,
        sendUntilHour: untilHour,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      const message = apiErrorMessage(err, copy.genericError);
      if (err instanceof ApiError && err.code === LOCATION_TIMEZONE_REQUIRED) {
        setZoneError({ message, locationId: err.locationId ?? settings.locationId });
        return;
      }
      const field = err instanceof ApiError && err.status === 400 ? recallNoticeErrorField(message) : null;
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
        onChange={(e) => setEnabled(e.target.checked)}
        label={copy.enabled}
        description={copy.enabledHint}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {RECALL_NOTICE_FIELDS.map((field) => (
          <FormField
            key={field}
            htmlFor={fieldId(field)}
            label={copy.fields[field].label}
            hint={copy.fields[field].hint}
            error={fieldErrors[field]}
          >
            <Input
              id={fieldId(field)}
              // Sin min/max nativos: el navegador cortaría el envío con su propio mensaje.
              type="number"
              inputMode="numeric"
              value={draft[field]}
              aria-invalid={fieldErrors[field] ? true : undefined}
              onChange={(e) => {
                const { value } = e.target;
                setDraft((prev) => ({ ...prev, [field]: value }));
                clearError(field);
              }}
              className="w-24 tabular-nums"
            />
          </FormField>
        ))}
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
                clearError('window');
              }}
            >
              {FROM_HOURS.map((h) => (
                <option key={h} value={h}>
                  {windowHourLabel(h, fmt)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField htmlFor={fieldId('window')} label={copy.until} error={fieldErrors.window}>
            <NativeSelect
              id={fieldId('window')}
              value={String(untilHour)}
              aria-invalid={fieldErrors.window ? true : undefined}
              onChange={(e) => {
                setUntilHour(Number(e.target.value));
                clearError('window');
              }}
            >
              {UNTIL_HOURS.map((h) => (
                <option key={h} value={h}>
                  {windowHourLabel(h, fmt)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
      </fieldset>
    </FormModal>
  );
}
