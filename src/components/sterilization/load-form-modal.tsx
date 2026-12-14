'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import Link from 'next/link';
import { apiErrorMessage } from '@/lib/api/error-message';
import { timeToIso } from '@/lib/dates/iso';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import {
  emptyLoadDraft,
  validateLoadDraft,
  type LoadDraft,
  type LoadDraftErrors,
  type LoadDraftField,
} from '@/lib/sterilization/load-form';
import {
  CHECK_RESULT_LABELS,
  LOAD_CONTENTS_MAX,
  LOAD_PROGRAM_MAX,
  STERILIZATION_SETTINGS_HREF,
  createLoad,
  type SterilizationLoad,
  type Sterilizer,
} from '@/lib/sterilization/sterilization-api';
import { wallInstant, wallMinuteOfDay } from '@/lib/time/wall-clock';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { Callout } from '@/components/ui/callout';
import { Checkbox } from '@/components/ui/checkbox';
import { TimeField } from '@/components/ui/date-field';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';

export const loadFormCopy = {
  title: 'Nueva carga',
  description: 'El ciclo tal como lo marca el autoclave. La carga queda en cuarentena hasta liberarla.',
  submit: 'Registrar carga',
  saveError: 'No pudimos registrar la carga. Intenta de nuevo.',
  sterilizer: 'Autoclave',
  sterilizerPick: 'Elige el autoclave',
  nextNumber: (code: string, n: number) => `Será la carga ${n} (etiqueta ${code}-${n}).`,
  noSterilizers: 'Esta sede no tiene autoclaves activos.',
  noSterilizersAdmin: 'Añade el primero en Ajustes › Esterilización.',
  noSterilizersOther: 'Pide a administración que lo añada en Ajustes › Esterilización.',
  goToSettings: 'Ir a Ajustes › Esterilización',
  day: 'Día del ciclo',
  time: 'Hora de inicio',
  program: 'Programa',
  programPlaceholder: '134 °C · 4 min (envuelto)',
  duration: 'Tiempo (min)',
  temperature: 'Temperatura (°C)',
  pressure: 'Presión (bar, opcional)',
  physical: 'Parámetros físicos',
  physicalHint: 'Los del registro o la impresión del equipo.',
  chemical: 'Indicador químico',
  failHint: 'Con un fallo, la carga queda rechazada al registrarla.',
  biological: 'Indicador biológico',
  biNotRun: 'No va en esta carga',
  biPending: 'En incubación',
  biHint: 'La lectura se registra después, desde la carga.',
  implants: 'Lleva implantables',
  implantsHint: 'No se libera hasta registrar el indicador biológico negativo.',
  packages: 'Nº de paquetes',
  contents: 'Contenido',
  contentsHint: 'Instrumental y materiales. Sin datos de pacientes.',
  expires: 'Vence el (opcional)',
  expiresHint: 'Por defecto, 30 días después del ciclo.',
};
const copy = loadFormCopy;

/** «Ahora» en la sede: el día y la hora de su reloj. */
function nowInSede(timeZone: string | null): { day: string | null; time: string | null } {
  if (!timeZone) return { day: null, time: null };
  const minute = wallMinuteOfDay(new Date(), timeZone);
  return { day: sedeToday(timeZone), time: timeToIso({ hour: Math.floor(minute / 60), minute: minute % 60 }) };
}

function minuteOf(time: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * «Nueva carga» (DX-192): pensado para el móvil junto al autoclave (hoja a
 * pantalla completa por debajo de 640 px, controles de 44 px). El día y la
 * hora son los de la sede del autoclave, nunca los del navegador. La API
 * numera sola: el formulario solo anuncia qué número tendrá.
 */
export function LoadFormModal({
  open,
  onOpenChange,
  token,
  sterilizers,
  timeZoneOf,
  isAdmin,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  /** Autoclaves activos de la sede del libro. */
  sterilizers: readonly Sterilizer[];
  /** Zona IANA de una sede (`null` si no se conoce). */
  timeZoneOf: (locationId: string) => string | null;
  isAdmin: boolean;
  onSaved: (load: SterilizationLoad) => void;
}) {
  const baseId = useId();
  const id = (name: string) => `${baseId}-${name}`;
  const fresh = (): LoadDraft => {
    const only = sterilizers.length === 1 ? sterilizers[0] : null;
    const now = nowInSede(
      only ? timeZoneOf(only.locationId) : sterilizers[0] ? timeZoneOf(sterilizers[0].locationId) : null,
    );
    return emptyLoadDraft(only?.id ?? '', now.day, now.time);
  };
  const [draft, setDraft] = useState<LoadDraft>(fresh);
  const [errors, setErrors] = useState<LoadDraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraft(fresh());
      setErrors({});
      setError(null);
    }
  }

  const sterilizer = sterilizers.find((s) => s.id === draft.sterilizerId) ?? null;
  const timeZone = sterilizer
    ? timeZoneOf(sterilizer.locationId)
    : sterilizers[0]
      ? timeZoneOf(sterilizers[0].locationId)
      : null;
  const today = timeZone ? sedeToday(timeZone) : undefined;

  function update<K extends keyof LoadDraft>(key: K, value: LoadDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    if (key in errors) setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function startedAtOf(d: LoadDraft): string | null {
    if (!d.day || !d.time || !timeZone) return null;
    const minute = minuteOf(d.time);
    return minute === null ? null : wallInstant(d.day, minute, timeZone).toISOString();
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { errors: next, input } = validateLoadDraft(draft, startedAtOf(draft), new Date().toISOString());
    setErrors(next);
    if (!input) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await createLoad(token, input));
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: copy.saveError }));
    } finally {
      setSaving(false);
    }
  }

  const err = (field: LoadDraftField) => errors[field] ?? undefined;

  if (sterilizers.length === 0) {
    return (
      <FormModal
        open={open}
        onOpenChange={onOpenChange}
        title={copy.title}
        onSubmit={(e) => e.preventDefault()}
        hideSubmit
        fullScreenOnMobile={false}
      >
        <Callout tone="warning" title={copy.noSterilizers}>
          {isAdmin ? (
            <Link href={STERILIZATION_SETTINGS_HREF} className="text-primary-text underline underline-offset-4">
              {copy.goToSettings}
            </Link>
          ) : (
            copy.noSterilizersOther
          )}
        </Callout>
      </FormModal>
    );
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      onSubmit={(e) => void submit(e)}
      submitLabel={copy.submit}
      submitting={saving}
      error={error}
      size="lg"
      touchTargets
      ownValidation
    >
      <FormField
        htmlFor={id('sterilizer')}
        label={copy.sterilizer}
        error={err('sterilizerId')}
        hint={sterilizer ? copy.nextNumber(sterilizer.codePrefix, sterilizer.nextLoadNumber) : undefined}
      >
        <NativeSelect
          id={id('sterilizer')}
          value={draft.sterilizerId}
          aria-invalid={errors.sterilizerId ? true : undefined}
          onChange={(e) => update('sterilizerId', e.target.value)}
        >
          {sterilizers.length > 1 ? <option value="">{copy.sterilizerPick}</option> : null}
          {sterilizers.map((s) => (
            <option key={s.id} value={s.id}>
              {`${s.code} · ${s.name}`}
            </option>
          ))}
        </NativeSelect>
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor={id('day')} label={copy.day} error={err('day')}>
          <DatePicker
            id={id('day')}
            value={draft.day}
            max={today}
            isInvalid={Boolean(errors.day)}
            onChange={(v) => update('day', v)}
          />
        </FormField>
        <FormField htmlFor={id('time')} label={copy.time} error={err('time')}>
          <TimeField
            id={id('time')}
            value={draft.time}
            isInvalid={Boolean(errors.time)}
            onChange={(v) => update('time', v)}
          />
        </FormField>
      </div>

      <FormField htmlFor={id('program')} label={copy.program} error={err('program')}>
        <Input
          id={id('program')}
          value={draft.program}
          maxLength={LOAD_PROGRAM_MAX}
          placeholder={copy.programPlaceholder}
          aria-invalid={errors.program ? true : undefined}
          onChange={(e) => update('program', e.target.value)}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField htmlFor={id('duration')} label={copy.duration} error={err('durationMinutes')}>
          <Input
            id={id('duration')}
            inputMode="decimal"
            value={draft.durationMinutes}
            aria-invalid={errors.durationMinutes ? true : undefined}
            onChange={(e) => update('durationMinutes', e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('temperature')} label={copy.temperature} error={err('temperatureC')}>
          <Input
            id={id('temperature')}
            inputMode="decimal"
            value={draft.temperatureC}
            aria-invalid={errors.temperatureC ? true : undefined}
            onChange={(e) => update('temperatureC', e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('pressure')} label={copy.pressure} error={err('pressureBar')}>
          <Input
            id={id('pressure')}
            inputMode="decimal"
            value={draft.pressureBar}
            aria-invalid={errors.pressureBar ? true : undefined}
            onChange={(e) => update('pressureBar', e.target.value)}
          />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <RadioGroup
          id={id('physical')}
          legend={copy.physical}
          hint={copy.physicalHint}
          value={draft.physicalResult}
          onValueChange={(v) => update('physicalResult', v as LoadDraft['physicalResult'])}
          error={errors.physicalResult ?? null}
        >
          <RadioOption value="OK" label={CHECK_RESULT_LABELS.OK} />
          <RadioOption value="FAIL" label={CHECK_RESULT_LABELS.FAIL} />
        </RadioGroup>
        <RadioGroup
          id={id('chemical')}
          legend={copy.chemical}
          hint={copy.failHint}
          value={draft.chemicalResult}
          onValueChange={(v) => update('chemicalResult', v as LoadDraft['chemicalResult'])}
          error={errors.chemicalResult ?? null}
        >
          <RadioOption value="OK" label={CHECK_RESULT_LABELS.OK} />
          <RadioOption value="FAIL" label={CHECK_RESULT_LABELS.FAIL} />
        </RadioGroup>
      </div>

      <RadioGroup
        id={id('biological')}
        legend={copy.biological}
        hint={copy.biHint}
        value={draft.biologicalResult}
        onValueChange={(v) => update('biologicalResult', v as LoadDraft['biologicalResult'])}
      >
        <RadioOption value="NOT_RUN" label={copy.biNotRun} />
        <RadioOption value="PENDING" label={copy.biPending} />
      </RadioGroup>

      <Checkbox
        label={copy.implants}
        description={copy.implantsHint}
        checked={draft.containsImplants}
        onChange={(e) => update('containsImplants', e.target.checked)}
      />

      <div className="grid gap-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        <FormField htmlFor={id('packages')} label={copy.packages} error={err('packageCount')}>
          <Input
            id={id('packages')}
            inputMode="numeric"
            value={draft.packageCount}
            aria-invalid={errors.packageCount ? true : undefined}
            onChange={(e) => update('packageCount', e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('expires')} label={copy.expires} error={err('expiresOn')} hint={copy.expiresHint}>
          <DatePicker
            id={id('expires')}
            value={draft.expiresOn}
            min={draft.day ?? undefined}
            isInvalid={Boolean(errors.expiresOn)}
            onChange={(v) => update('expiresOn', v)}
          />
        </FormField>
      </div>

      <FormField htmlFor={id('contents')} label={copy.contents} error={err('contents')} hint={copy.contentsHint}>
        <Textarea
          id={id('contents')}
          value={draft.contents}
          maxLength={LOAD_CONTENTS_MAX}
          autoGrow
          aria-invalid={errors.contents ? true : undefined}
          onChange={(e) => update('contents', e.target.value)}
        />
      </FormField>
    </FormModal>
  );
}
