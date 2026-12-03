'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { saveWhatsappChannel, type WhatsappChannel } from '@/lib/whatsapp/whatsapp-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { Input } from '@/components/ui/input';

const copy = {
  titleNew: 'Configurar WhatsApp Business',
  titleEdit: 'Cambiar el canal de WhatsApp',
  description: 'Los datos salen de tu app de Meta. Los secretos se guardan cifrados y no se vuelven a mostrar.',
  phoneNumberId: 'Phone number ID',
  phoneNumberIdHint: 'Solo dígitos, como lo muestra Meta en WhatsApp › Configuración de la API.',
  businessAccountId: 'WABA ID (opcional)',
  displayPhone: 'Número de la clínica (opcional)',
  displayPhoneHint: 'En formato internacional: «+», el código del país y el número.',
  templateName: 'Nombre de la plantilla',
  templateNameHint: 'La plantilla utility aprobada, con 4 variables (nombre, fecha, hora y sede) y 3 botones.',
  templateLanguage: 'Idioma de la plantilla (opcional)',
  templateLanguageHint: 'Código de Meta (es, en_US, pt_BR). Vacío: el idioma de cada sede.',
  rate: 'Tarifa por mensaje en USD (opcional)',
  rateHint: 'Para el coste estimado del panel, p. ej. 0.0080. Vacía: la de la plataforma.',
  accessToken: 'Token de acceso',
  appSecret: 'App secret',
  verifyToken: 'Verify token',
  verifyTokenHint: 'Invéntalo (16 caracteres o más, sin espacios) y escribe el mismo en el webhook de Meta.',
  keep: (last4: string | null) =>
    last4 ? `Guardado (termina en ${last4}). Vacío: se conserva.` : 'Guardado. Vacío: se conserva.',
  save: 'Guardar canal',
  required: 'Completa el phone number ID y el nombre de la plantilla.',
  secretsRequired: 'Para dar de alta el canal hacen falta el token de acceso, el app secret y el verify token.',
  genericError: 'No pudimos guardar el canal de WhatsApp. Intenta de nuevo.',
};

interface WhatsappChannelModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  channel: WhatsappChannel;
  onSaved: (saved: WhatsappChannel) => void;
}

/** Vacío → null (los opcionales). */
const orNull = (v: string) => (v.trim() === '' ? null : v.trim());

/**
 * Alta o cambio del canal de WhatsApp de la clínica (DX-126, solo ADMIN). Los
 * secretos van en campos de contraseña vacíos: al editar, uno vacío se
 * conserva. La API valida y responde en español.
 */
export function WhatsappChannelModal({ open, onOpenChange, token, channel, onSaved }: WhatsappChannelModalProps) {
  const ids = useId();
  const creating = !channel.configured;
  const [form, setForm] = useState({
    phoneNumberId: channel.phoneNumberId ?? '',
    businessAccountId: channel.businessAccountId ?? '',
    displayPhone: channel.displayPhone ?? '',
    templateName: channel.templateName ?? 'recordatorio_cita',
    templateLanguage: channel.templateLanguage ?? '',
    utilityRateUsd: channel.utilityRateUsd ?? '',
    accessToken: '',
    appSecret: '',
    verifyToken: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!form.phoneNumberId.trim() || !form.templateName.trim()) return setError(copy.required);
    const secrets = {
      ...(form.accessToken.trim() ? { accessToken: form.accessToken.trim() } : {}),
      ...(form.appSecret.trim() ? { appSecret: form.appSecret.trim() } : {}),
      ...(form.verifyToken.trim() ? { verifyToken: form.verifyToken.trim() } : {}),
    };
    if (creating && Object.keys(secrets).length < 3) return setError(copy.secretsRequired);
    setSubmitting(true);
    try {
      const saved = await saveWhatsappChannel(token, {
        phoneNumberId: form.phoneNumberId.trim(),
        businessAccountId: orNull(form.businessAccountId),
        displayPhone: orNull(form.displayPhone),
        templateName: form.templateName.trim(),
        templateLanguage: orNull(form.templateLanguage),
        utilityRateUsd: orNull(form.utilityRateUsd),
        ...secrets,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, copy.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  const field = (
    key: keyof typeof form,
    label: string,
    opts: { hint?: string; secret?: boolean; numeric?: boolean; autoComplete?: string } = {},
  ) => {
    const id = `${ids}-${key}`;
    const hint =
      opts.secret && !creating ? copy.keep(key === 'accessToken' ? channel.accessTokenLast4 : null) : opts.hint;
    return (
      <FormField htmlFor={id} label={label} hint={hint}>
        <Input
          id={id}
          type={opts.secret ? 'password' : 'text'}
          inputMode={opts.numeric ? 'numeric' : undefined}
          autoComplete={opts.secret ? 'new-password' : 'off'}
          spellCheck={false}
          value={form[key]}
          onChange={set(key)}
          className="h-11 sm:h-10"
        />
      </FormField>
    );
  };

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={creating ? copy.titleNew : copy.titleEdit}
      description={copy.description}
      onSubmit={handleSubmit}
      submitLabel={copy.save}
      submitting={submitting}
      error={error}
    >
      {field('phoneNumberId', copy.phoneNumberId, { hint: copy.phoneNumberIdHint, numeric: true })}
      {field('businessAccountId', copy.businessAccountId, { numeric: true })}
      {field('displayPhone', copy.displayPhone, { hint: copy.displayPhoneHint })}
      {field('templateName', copy.templateName, { hint: copy.templateNameHint })}
      {field('templateLanguage', copy.templateLanguage, { hint: copy.templateLanguageHint })}
      {field('utilityRateUsd', copy.rate, { hint: copy.rateHint })}
      {field('accessToken', copy.accessToken, { secret: true })}
      {field('appSecret', copy.appSecret, { secret: true })}
      {field('verifyToken', copy.verifyToken, { secret: true, hint: copy.verifyTokenHint })}
    </FormModal>
  );
}
