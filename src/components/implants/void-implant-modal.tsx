'use client';
import * as React from 'react';
import { useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { voidImplant, voidImplantMilestone, type PatientImplant } from '@/lib/implants/implants-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { Textarea } from '@/components/ui/textarea';

const copy = {
  implant: {
    title: 'Anular implante',
    description:
      'El registro no se borra: queda tachado en la ficha y marcado como anulado en la tarjeta, con el motivo, quién lo anuló y cuándo. Si hace falta, registra el correcto.',
    reasonHint: 'Por ejemplo: lote mal transcrito, diente equivocado.',
    submit: 'Anular implante',
    genericError: 'No pudimos anular el implante. Intenta de nuevo.',
  },
  milestone: {
    title: 'Anular hito',
    description:
      'El hito no se borra: queda tachado en la línea de tiempo con el motivo, quién lo anuló y cuándo. El estado del implante se recalcula sin él.',
    reasonHint: 'Por ejemplo: fecha equivocada, hito de otro diente.',
    submit: 'Anular hito',
    genericError: 'No pudimos anular el hito. Intenta de nuevo.',
  },
  reasonLabel: 'Motivo de la anulación',
};

interface VoidImplantModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  implantId: string;
  /** DX-296: anula este hito del implante, no el implante. */
  milestoneId?: string;
  onVoided: (implant: PatientImplant) => void;
}

/** Anulación con motivo obligatorio de un implante (DX-191) o de uno de sus hitos (DX-296). El padre lo monta con `key`. */
export function VoidImplantModal({
  open,
  onOpenChange,
  token,
  implantId,
  milestoneId,
  onVoided,
}: VoidImplantModalProps) {
  const text = milestoneId ? copy.milestone : copy.implant;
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
      const voided = milestoneId
        ? await voidImplantMilestone(token, implantId, milestoneId, reason.trim())
        : await voidImplant(token, implantId, reason.trim());
      onOpenChange(false);
      onVoided(voided);
    } catch (err) {
      setError(apiErrorMessage(err, text.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={text.title}
      description={text.description}
      onSubmit={handleSubmit}
      submitLabel={text.submit}
      submitting={submitting}
      submitDisabled={tooShort}
      error={error}
      destructive
    >
      <FormField htmlFor="implant-void-reason" label={copy.reasonLabel} hint={text.reasonHint}>
        <Textarea
          id="implant-void-reason"
          rows={3}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
    </FormModal>
  );
}
