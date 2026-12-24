'use client';
import * as React from 'react';
import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  INTEGRATION_NAME_MAX,
  WEBHOOK_EVENTS,
  WEBHOOK_URL_MAX,
  createWebhook,
  isMfaRequired,
  looksLikeWebhookUrl,
  updateWebhook,
  type WebhookEndpoint,
  type WebhookEvent,
} from '@/lib/integrations/integrations-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { InlineError } from '@/components/errors/inline-error';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { SecretOnce } from './secret-once';

export const webhookFormCopy = {
  createTitle: 'Nuevo destino',
  editTitle: 'Editar destino',
  createdTitle: 'Destino creado',
  description: 'Avisamos a esta dirección en cuanto pase algo, sin datos del paciente: solo qué cambió.',
  name: 'Nombre',
  namePlaceholder: 'Por ejemplo, Panel propio',
  url: 'Dirección',
  urlHint: 'Te la da el programa que recibe los avisos. Tiene que empezar por https://',
  events: 'Qué avisar',
  create: 'Crear destino',
  save: 'Guardar cambios',
  done: 'Listo',
  mfaAction: 'Ir a Mi perfil',
  invalidName: `Escribe un nombre de hasta ${INTEGRATION_NAME_MAX} caracteres.`,
  invalidUrl: 'Escribe una dirección completa que empiece por https://',
  invalidEvents: 'Elige al menos un aviso.',
  genericError: 'No pudimos guardar el destino. Intenta de nuevo.',
  secretLabel: 'Secreto de la firma',
  secretHint: 'El programa que recibe los avisos lo usa para comprobar que son de Dentalix. Si lo pierdes, quita el destino y crea otro.',
  copySecret: 'Copiar secreto',
};
const copy = webhookFormCopy;

interface WebhookFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  /** Sin destino: alta. */
  endpoint: WebhookEndpoint | null;
  onSaved: (endpoint: WebhookEndpoint) => void;
}

/** Alta y edición de un destino de avisos (DX-578). El padre lo monta con una `key` por apertura. */
export function WebhookFormModal({ open, onOpenChange, token, endpoint, onSaved }: WebhookFormModalProps) {
  const ids = useId();
  const router = useRouter();
  const [name, setName] = useState(endpoint?.name ?? '');
  const [url, setUrl] = useState(endpoint?.url ?? '');
  const [events, setEvents] = useState<WebhookEvent[]>(endpoint?.events ?? WEBHOOK_EVENTS.map((e) => e.value));
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; url?: string; events?: string; form?: string; mfa?: boolean }>({});
  const [secret, setSecret] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = { name: name.trim(), url: url.trim(), events };
    const found = {
      name: input.name === '' ? copy.invalidName : undefined,
      url: looksLikeWebhookUrl(input.url) ? undefined : copy.invalidUrl,
      events: events.length === 0 ? copy.invalidEvents : undefined,
    };
    setErrors(found);
    if (found.name) return nameRef.current?.focus();
    if (found.url) return urlRef.current?.focus();
    if (found.events) return document.getElementById(`${ids}-${WEBHOOK_EVENTS[0].value}`)?.focus();
    setSubmitting(true);
    try {
      if (endpoint) {
        onSaved(await updateWebhook(token, endpoint.id, input));
        onOpenChange(false);
      } else {
        const { secret: created, ...saved } = await createWebhook(token, input);
        onSaved(saved);
        setSecret(created);
      }
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, copy.genericError), mfa: isMfaRequired(err) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={(next) => {
        if (!next) setSecret(null);
        onOpenChange(next);
      }}
      title={secret ? copy.createdTitle : endpoint ? copy.editTitle : copy.createTitle}
      description={secret ? undefined : copy.description}
      onSubmit={handleSubmit}
      submitLabel={endpoint ? copy.save : copy.create}
      submitting={submitting}
      hideSubmit={secret !== null}
      cancelLabel={secret ? copy.done : undefined}
      error={errors.form ?? null}
      errorAction={errors.mfa ? { label: copy.mfaAction, onAction: () => router.push('/settings/profile') } : null}
      ownValidation
    >
      {secret ? (
        <SecretOnce label={copy.secretLabel} value={secret} hint={copy.secretHint} copyLabel={copy.copySecret} />
      ) : (
        <>
          <FormField htmlFor={`${ids}-name`} label={copy.name} error={errors.name}>
            <Input
              id={`${ids}-name`}
              ref={nameRef}
              value={name}
              maxLength={INTEGRATION_NAME_MAX}
              placeholder={copy.namePlaceholder}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField htmlFor={`${ids}-url`} label={copy.url} hint={copy.urlHint} error={errors.url}>
            <Input
              id={`${ids}-url`}
              ref={urlRef}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={url}
              maxLength={WEBHOOK_URL_MAX}
              placeholder="https://"
              onChange={(e) => setUrl(e.target.value)}
            />
          </FormField>
          <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={errors.events ? `${ids}-events-error` : undefined}>
            <legend className="t-label mb-1 text-ink">{copy.events}</legend>
            {WEBHOOK_EVENTS.map((event) => (
              <Checkbox
                key={event.value}
                id={`${ids}-${event.value}`}
                label={event.label}
                checked={events.includes(event.value)}
                onChange={() =>
                  setEvents((prev) =>
                    prev.includes(event.value) ? prev.filter((v) => v !== event.value) : [...prev, event.value],
                  )
                }
              />
            ))}
            {errors.events ? <InlineError id={`${ids}-events-error`}>{errors.events}</InlineError> : null}
          </fieldset>
        </>
      )}
    </FormModal>
  );
}
