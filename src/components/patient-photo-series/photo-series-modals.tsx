'use client';
import * as React from 'react';
import { useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  createPhotoSeries,
  PHOTO_SERIES_LABEL_MAX,
  PHOTO_SERIES_TEMPLATE_HINTS,
  PHOTO_SERIES_TEMPLATE_LABELS,
  PHOTO_SERIES_TEMPLATES,
  voidPhotoSeries,
  type PhotoSeries,
  type PhotoSeriesTemplate,
} from '@/lib/patient-photo-series/photo-series-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';

const createCopy = {
  title: 'Nueva serie fotográfica',
  description: 'Elige la plantilla y sube cada foto en su toma. Puedes completarla en varias veces.',
  template: 'Plantilla',
  takenOn: 'Fecha de las fotos',
  label: 'Etiqueta (opcional)',
  labelHint: 'Por ejemplo: inicio, control de 6 meses, final.',
  submit: 'Crear serie',
  error: 'No pudimos crear la serie. Intenta de nuevo.',
};

interface NewPhotoSeriesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  patientId: string;
  /** «Hoy» en la sede de la pantalla: valor inicial y tope de la fecha. */
  today: string;
  onCreated: (series: PhotoSeries) => void;
}

/** Alta de una serie (DX-444). El padre lo monta al abrir. */
export function NewPhotoSeriesModal({ open, onOpenChange, token, patientId, today, onCreated }: NewPhotoSeriesModalProps) {
  const [template, setTemplate] = useState<PhotoSeriesTemplate>('ORTHODONTICS');
  const [takenOn, setTakenOn] = useState<string | null>(today);
  const [label, setLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!takenOn) return;
    setSubmitting(true);
    setError(null);
    try {
      const trimmed = label.trim();
      const created = await createPhotoSeries(token, patientId, {
        template,
        takenOn,
        ...(trimmed ? { label: trimmed } : {}),
      });
      onOpenChange(false);
      onCreated(created);
    } catch (err) {
      setError(apiErrorMessage(err, createCopy.error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={createCopy.title}
      description={createCopy.description}
      onSubmit={handleSubmit}
      submitLabel={createCopy.submit}
      submitting={submitting}
      submitDisabled={!takenOn}
      error={error}
    >
      <RadioGroup
        id="photo-series-template"
        legend={createCopy.template}
        value={template}
        onValueChange={(value) => setTemplate(value as PhotoSeriesTemplate)}
      >
        {PHOTO_SERIES_TEMPLATES.map((t, i) => (
          <RadioOption
            key={t}
            id={i === 0 ? 'photo-series-template' : undefined}
            value={t}
            label={PHOTO_SERIES_TEMPLATE_LABELS[t]}
            description={PHOTO_SERIES_TEMPLATE_HINTS[t]}
          />
        ))}
      </RadioGroup>
      <FormField htmlFor="photo-series-date" label={createCopy.takenOn}>
        <DateField id="photo-series-date" max={today} value={takenOn} onChange={setTakenOn} />
      </FormField>
      <FormField htmlFor="photo-series-label" label={createCopy.label} hint={createCopy.labelHint}>
        <Input
          id="photo-series-label"
          type="text"
          maxLength={PHOTO_SERIES_LABEL_MAX}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </FormField>
    </FormModal>
  );
}

const voidCopy = {
  title: 'Anular serie',
  description:
    'La serie no se borra: queda en la ficha con el motivo, quién la anuló y cuándo. Sus fotos siguen en los documentos.',
  reason: 'Motivo de la anulación',
  reasonHint: 'Por ejemplo: paciente equivocado, serie duplicada.',
  submit: 'Anular serie',
  error: 'No pudimos anular la serie. Intenta de nuevo.',
};

interface VoidPhotoSeriesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  series: PhotoSeries;
  onVoided: (series: PhotoSeries) => void;
}

/** Anulación con motivo obligatorio (DX-444). El padre lo monta con `key`. */
export function VoidPhotoSeriesModal({ open, onOpenChange, token, series, onVoided }: VoidPhotoSeriesModalProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = reason.trim().length < 3;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (tooShort) return;
    setSubmitting(true);
    setError(null);
    try {
      const voided = await voidPhotoSeries(token, series.patientId, series.id, reason.trim());
      onOpenChange(false);
      onVoided(voided);
    } catch (err) {
      setError(apiErrorMessage(err, voidCopy.error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={voidCopy.title}
      description={voidCopy.description}
      onSubmit={handleSubmit}
      submitLabel={voidCopy.submit}
      submitting={submitting}
      submitDisabled={tooShort}
      error={error}
      destructive
    >
      <FormField htmlFor="photo-series-void-reason" label={voidCopy.reason} hint={voidCopy.reasonHint}>
        <Textarea
          autoGrow
          id="photo-series-void-reason"
          rows={3}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
    </FormModal>
  );
}
