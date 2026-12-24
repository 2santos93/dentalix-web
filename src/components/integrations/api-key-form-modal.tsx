'use client';
import * as React from 'react';
import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  API_KEY_SCOPES,
  INTEGRATION_NAME_MAX,
  createApiKey,
  isMfaRequired,
  type ApiKey,
  type ApiKeyScope,
} from '@/lib/integrations/integrations-api';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { InlineError } from '@/components/errors/inline-error';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { RadioCard, RadioGroup } from '@/components/ui/radio-group';
import { SecretOnce } from './secret-once';

export const apiKeyFormCopy = {
  title: 'Nueva clave',
  createdTitle: 'Clave creada',
  description: 'Da acceso de solo lectura a otro programa. Elige lo justo: después no se puede ampliar.',
  name: 'Nombre',
  nameHint: 'Quién la va a usar, para reconocerla después.',
  namePlaceholder: 'Por ejemplo, Contabilidad',
  scopes: 'Qué puede leer',
  locations: 'De qué sedes',
  allLocations: 'Todas',
  allLocationsHint: 'También las que se abran más adelante.',
  someLocations: 'Solo algunas',
  someLocationsHint: 'Lo de las demás sedes no se ve.',
  chooseLocations: 'Sedes de la clave',
  expires: 'Caduca',
  expiry: { '': 'Nunca', '30': 'En 30 días', '90': 'En 90 días', '365': 'En un año' } as Record<string, string>,
  create: 'Crear clave',
  done: 'Listo',
  mfaAction: 'Ir a Mi perfil',
  invalidName: `Escribe un nombre de hasta ${INTEGRATION_NAME_MAX} caracteres.`,
  invalidScopes: 'Elige al menos una cosa.',
  invalidLocations: 'Elige al menos una sede.',
  genericError: 'No pudimos crear la clave. Intenta de nuevo.',
  keyLabel: 'Clave',
  keyHint: 'Guárdala en un lugar seguro: quien la tenga puede leer estos datos. Si la pierdes, revócala y crea otra.',
  copyKey: 'Copiar clave',
};
const copy = apiKeyFormCopy;

const DAY_MS = 86_400_000;

interface ApiKeyFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  locations: ClinicLocation[];
  onCreated: (key: ApiKey) => void;
}

/** Alta de una clave de la API (DX-578). El padre la monta con una `key` por apertura. */
export function ApiKeyFormModal({ open, onOpenChange, token, locations, onCreated }: ApiKeyFormModalProps) {
  const ids = useId();
  const router = useRouter();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>([]);
  const [where, setWhere] = useState<'ALL' | 'SOME'>('ALL');
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [days, setDays] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; scopes?: string; locations?: string; form?: string; mfa?: boolean }>({});
  const [secret, setSecret] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = name.trim();
    const found = {
      name: trimmed === '' ? copy.invalidName : undefined,
      scopes: scopes.length === 0 ? copy.invalidScopes : undefined,
      locations: where === 'SOME' && locationIds.length === 0 ? copy.invalidLocations : undefined,
    };
    setErrors(found);
    if (found.name) return nameRef.current?.focus();
    if (found.scopes) return document.getElementById(`${ids}-${API_KEY_SCOPES[0].value}`)?.focus();
    if (found.locations) return document.getElementById(`${ids}-${locations[0]?.id}`)?.focus();
    setSubmitting(true);
    try {
      const { key, ...saved } = await createApiKey(token, {
        name: trimmed,
        scopes,
        ...(where === 'SOME' ? { locationIds } : {}),
        ...(days ? { expiresAt: new Date(Date.now() + Number(days) * DAY_MS).toISOString() } : {}),
      });
      onCreated(saved);
      setSecret(key);
    } catch (err) {
      setErrors({ form: apiErrorMessage(err, copy.genericError), mfa: isMfaRequired(err) });
    } finally {
      setSubmitting(false);
    }
  }

  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  return (
    <FormModal
      open={open}
      onOpenChange={(next) => {
        // Al cerrar, la clave se olvida: no queda en memoria del componente.
        if (!next) setSecret(null);
        onOpenChange(next);
      }}
      title={secret ? copy.createdTitle : copy.title}
      description={secret ? undefined : copy.description}
      onSubmit={handleSubmit}
      submitLabel={copy.create}
      submitting={submitting}
      hideSubmit={secret !== null}
      cancelLabel={secret ? copy.done : undefined}
      error={errors.form ?? null}
      errorAction={errors.mfa ? { label: copy.mfaAction, onAction: () => router.push('/settings/profile') } : null}
      ownValidation
    >
      {secret ? (
        <SecretOnce label={copy.keyLabel} value={secret} hint={copy.keyHint} copyLabel={copy.copyKey} />
      ) : (
        <>
          <FormField htmlFor={`${ids}-name`} label={copy.name} hint={copy.nameHint} error={errors.name}>
            <Input
              id={`${ids}-name`}
              ref={nameRef}
              value={name}
              maxLength={INTEGRATION_NAME_MAX}
              placeholder={copy.namePlaceholder}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={errors.scopes ? `${ids}-scopes-error` : undefined}>
            <legend className="t-label mb-1 text-ink">{copy.scopes}</legend>
            {API_KEY_SCOPES.map((scope) => (
              <Checkbox
                key={scope.value}
                id={`${ids}-${scope.value}`}
                label={scope.label}
                description={scope.hint}
                checked={scopes.includes(scope.value)}
                onChange={() => setScopes((prev) => toggle(prev, scope.value))}
              />
            ))}
            {errors.scopes ? <InlineError id={`${ids}-scopes-error`}>{errors.scopes}</InlineError> : null}
          </fieldset>
          {locations.length > 1 ? (
            <>
              <RadioGroup
                id={`${ids}-where`}
                legend={copy.locations}
                value={where}
                onValueChange={(v) => setWhere(v as 'ALL' | 'SOME')}
                optionsClassName="grid gap-2 sm:grid-cols-2"
              >
                <RadioCard id={`${ids}-where`} value="ALL" title={copy.allLocations} description={copy.allLocationsHint} />
                <RadioCard value="SOME" title={copy.someLocations} description={copy.someLocationsHint} />
              </RadioGroup>
              {where === 'SOME' ? (
                <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={errors.locations ? `${ids}-locations-error` : undefined}>
                  <legend className="t-label mb-1 text-ink">{copy.chooseLocations}</legend>
                  {locations.map((location) => (
                    <Checkbox
                      key={location.id}
                      id={`${ids}-${location.id}`}
                      label={location.name}
                      checked={locationIds.includes(location.id)}
                      onChange={() => setLocationIds((prev) => toggle(prev, location.id))}
                    />
                  ))}
                  {errors.locations ? <InlineError id={`${ids}-locations-error`}>{errors.locations}</InlineError> : null}
                </fieldset>
              ) : null}
            </>
          ) : null}
          <FormField htmlFor={`${ids}-expires`} label={copy.expires}>
            <NativeSelect id={`${ids}-expires`} value={days} onChange={(e) => setDays(e.target.value)}>
              {['', '30', '90', '365'].map((value) => (
                <option key={value} value={value}>
                  {copy.expiry[value]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </>
      )}
    </FormModal>
  );
}
