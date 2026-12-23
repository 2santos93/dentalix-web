'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  addImplantMilestone,
  IMPLANT_MILESTONE_LABELS,
  IMPLANT_PROSTHESIS_LABELS,
  IMPLANT_PROSTHESIS_TYPES,
  type ImplantMilestoneKind,
  type ImplantProsthesisType,
  type PatientImplant,
} from '@/lib/implants/implants-api';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { DateField } from '@/components/ui/date-field';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

const NOTE_MAX = 500;

const copy = {
  progress: {
    title: 'Añadir hito',
    description:
      'Queda en la línea de tiempo del implante. Una vez guardado no se edita: si hay un error, se anula con motivo.',
    kind: 'Hito',
    date: 'Fecha del hito',
    note: 'Nota (opcional)',
    noteHint: undefined,
    submit: 'Guardar hito',
  },
  end: {
    title: 'Marcar retirado o fracasado',
    description:
      'El implante sigue en la ficha y en la búsqueda por lote, con la fecha y el motivo. Si te equivocas, anula este hito y vuelve a su estado anterior.',
    kind: 'Qué ha pasado',
    date: 'Fecha',
    note: 'Motivo',
    noteHint: 'Por ejemplo: periimplantitis avanzada, falta de osteointegración.',
    submit: 'Guardar',
  },
  prosthesis: 'Tipo de prótesis',
  prosthesisPlaceholder: 'Elige el tipo de prótesis',
  genericError: 'No pudimos guardar el hito. Intenta de nuevo.',
};

const KINDS = {
  progress: ['SECOND_STAGE', 'LOADING', 'CONTROL'],
  end: ['REMOVED', 'FAILED'],
} satisfies Record<string, ImplantMilestoneKind[]>;

export type MilestoneMode = keyof typeof KINDS;

/**
 * «Añadir hito» y «Marcar retirado o fracasado» (DX-296): el mismo formulario
 * con otros tipos y el motivo obligatorio. Las reglas de fechas las comprueba
 * la API y su mensaje sale arriba. El padre lo monta con `key`.
 */
export function ImplantMilestoneModal({
  onOpenChange,
  token,
  implantId,
  mode,
  onSaved,
}: {
  onOpenChange: (open: boolean) => void;
  token: string;
  implantId: string;
  mode: MilestoneMode;
  onSaved: (implant: PatientImplant, kind: ImplantMilestoneKind, occurredOn: string) => void;
}) {
  const ids = useId();
  const id = (name: string) => `${ids}-${name}`;
  const text = copy[mode];
  const [kind, setKind] = useState<ImplantMilestoneKind>(KINDS[mode][0]);
  const [prosthesis, setProsthesis] = useState<ImplantProsthesisType | ''>('');
  const [note, setNote] = useState('');
  // «Hoy» es el de la sede, no el del navegador; `null` = sin tocar.
  const zone = useSedeTimeZone(token);
  const timeZone = readyTimeZone(zone);
  const today = timeZone ? sedeToday(timeZone) : null;
  const [pickedOn, setPickedOn] = useState<string | null>(null);
  const occurredOn = pickedOn ?? today ?? '';
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loading = kind === 'LOADING';
  const incomplete = occurredOn === '' || (loading && prosthesis === '') || (mode === 'end' && note.trim().length < 3);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (incomplete) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await addImplantMilestone(token, implantId, {
        kind,
        occurredOn,
        prosthesisType: loading && prosthesis !== '' ? prosthesis : undefined,
        note: note.trim() || undefined,
      });
      onOpenChange(false);
      onSaved(updated, kind, occurredOn);
    } catch (err) {
      setError(apiErrorMessage(err, copy.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open
      onOpenChange={onOpenChange}
      title={text.title}
      description={text.description}
      onSubmit={(e) => void handleSubmit(e)}
      submitLabel={text.submit}
      submitting={submitting}
      submitDisabled={incomplete}
      error={error}
      destructive={mode === 'end'}
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <FormField htmlFor={id('kind')} label={text.kind}>
          <NativeSelect id={id('kind')} value={kind} onChange={(e) => setKind(e.target.value as ImplantMilestoneKind)}>
            {KINDS[mode].map((value) => (
              <option key={value} value={value}>
                {IMPLANT_MILESTONE_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={id('date')} label={text.date}>
          {zone.status === 'error' ? (
            <SedeConfigError kind="timeZone" variant="field" retryId={id('date')} onRetry={zone.retry} />
          ) : (
            <DateField
              id={id('date')}
              max={today ?? undefined}
              required
              disabled={today === null}
              value={occurredOn || null}
              onChange={(value) => setPickedOn(value ?? '')}
            />
          )}
        </FormField>
        {loading ? (
          <FormField htmlFor={id('prosthesis')} label={copy.prosthesis} className="sm:col-span-2">
            <NativeSelect
              id={id('prosthesis')}
              required
              value={prosthesis}
              onChange={(e) => setProsthesis(e.target.value as ImplantProsthesisType | '')}
            >
              <option value="">{copy.prosthesisPlaceholder}</option>
              {IMPLANT_PROSTHESIS_TYPES.map((value) => (
                <option key={value} value={value}>
                  {IMPLANT_PROSTHESIS_LABELS[value]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : null}
        <FormField htmlFor={id('note')} label={text.note} hint={text.noteHint} className="sm:col-span-2">
          <Textarea
            id={id('note')}
            rows={3}
            autoGrow
            maxLength={NOTE_MAX}
            required={mode === 'end'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
      </div>
    </FormModal>
  );
}
