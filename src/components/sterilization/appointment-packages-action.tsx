'use client';
import * as React from 'react';
import { useEffect, useId, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import {
  LOAD_CODE_NOT_FOUND_MESSAGE,
  PACKAGE_DESCRIPTION_MAX,
  listPackageUses,
  normalizeLoadCode,
  packageUseLabel,
  registerPackageUse,
  type PackageUse,
} from '@/lib/sterilization/sterilization-api';
import { InlineError } from '@/components/errors/inline-error';
import { fieldErrorId } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export const appointmentPackagesCopy = {
  heading: 'Paquetes usados',
  none: 'Sin paquetes anotados.',
  loadError: 'No pudimos cargar los paquetes de la cita.',
  retry: 'Volver a cargar los paquetes',
  code: 'Código de la etiqueta',
  codeHint: 'Escríbelo o escanéalo, p. ej. S1-A1-125.',
  codeRequired: 'Escribe el código de la etiqueta.',
  codeInvalid: 'El código tiene la forma S1-A1-125 (sede, autoclave y número de carga).',
  description: 'Paquete (opcional)',
  descriptionPlaceholder: 'Kit de exodoncia',
  add: 'Anotar paquete',
  saving: 'Anotando…',
  added: (label: string) => `Anotado: ${label}.`,
  saveError: 'No pudimos anotar el paquete. Intenta de nuevo.',
  notUsable: 'La cita está cancelada o no asistida: no se anotan paquetes.',
};
const copy = appointmentPackagesCopy;

/** Una cita cancelada o no asistida no admite paquetes (409 en la API). */
function usable(status: string): boolean {
  return status !== 'CANCELLED' && status !== 'NO_SHOW';
}

/**
 * DX-192: «Paquetes usados» en el detalle de la cita (personal clínico). Se
 * anota la carga escribiendo o escaneando el código de su etiqueta (un lector
 * teclea el código y Enter, que envía); la API solo acepta cargas liberadas
 * de la sede de la cita. La lista dice «Paquete de la carga 125 (14/12,
 * liberada)» con el día del ciclo en la sede.
 */
export function AppointmentPackagesAction({
  token,
  appointment,
}: {
  token: string;
  appointment: { id: string; locationId: string; status: string };
}) {
  const ids = { code: useId(), description: useId() };
  const headingId = `appointment-packages-${appointment.id}`;
  const stamp = useSedeStamp(token, [appointment.locationId]);
  const [uses, setUses] = useState<PackageUse[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPackageUses(token, { appointmentId: appointment.id })
      .then((items) => {
        if (cancelled) return;
        setUses(items);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, appointment.id, reloadKey]);

  const dayOf = (u: PackageUse) => {
    const fmt = stamp.fmtOf(appointment.locationId);
    return fmt ? fmt.dayMonth(new Date(u.loadStartedAt), u.timeZone) : null;
  };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!code.trim()) {
      setCodeError(copy.codeRequired);
      return;
    }
    const normalized = normalizeLoadCode(code);
    if (!normalized) {
      setCodeError(copy.codeInvalid);
      return;
    }
    setSaving(true);
    setCodeError(null);
    setNotice(null);
    try {
      const use = await registerPackageUse(token, {
        appointmentId: appointment.id,
        code: normalized,
        packageDescription: description.trim() || null,
      });
      setUses((list) => [use, ...(list ?? []).filter((u) => u.id !== use.id)]);
      setCode('');
      setDescription('');
      setNotice(copy.added(packageUseLabel(use, dayOf(use))));
    } catch (err) {
      setCodeError(
        err instanceof ApiError && err.status === 404 && err.code === 'LOAD_NOT_FOUND'
          ? LOAD_CODE_NOT_FOUND_MESSAGE
          : apiErrorMessage(err, { fallback: copy.saveError }),
      );
    } finally {
      setSaving(false);
    }
  }

  const canAdd = usable(appointment.status);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="flex items-center gap-1.5 text-sm font-medium text-ink">
        <PackageCheck aria-hidden className="size-4 text-muted" />
        {copy.heading}
      </h3>
      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>
      {failed ? (
        <p className="text-sm text-muted">
          {copy.loadError}{' '}
          <button
            type="button"
            className="text-primary-text underline-offset-4 hover:underline pointer-coarse:min-h-11"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            {copy.retry}
          </button>
        </p>
      ) : uses && uses.length === 0 ? (
        <p className="text-sm text-muted">{copy.none}</p>
      ) : uses ? (
        <ul className="flex flex-col gap-1.5" aria-label={copy.heading}>
          {uses.map((u) => (
            <li key={u.id} className="flex flex-col gap-0.5 rounded-md border border-border px-3 py-2 text-sm text-ink">
              <span className={cn('tabular-nums', u.loadStatus === 'REJECTED' && 'text-danger-text')}>
                {packageUseLabel(u, dayOf(u))}
              </span>
              <span className="t-caption text-muted break-words">
                {u.packageDescription ? `${u.code} · ${u.packageDescription}` : u.code}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {canAdd ? (
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.code}>{copy.code}</Label>
              <Input
                id={ids.code}
                value={code}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="done"
                placeholder="S1-A1-125"
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? fieldErrorId(ids.code) : `${ids.code}-hint`}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (codeError) setCodeError(null);
                }}
                className="t-id"
              />
              {codeError ? (
                <InlineError id={fieldErrorId(ids.code)} className="text-xs">
                  {codeError}
                </InlineError>
              ) : (
                <p id={`${ids.code}-hint`} className="text-xs text-muted">
                  {copy.codeHint}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.description}>{copy.description}</Label>
              <Input
                id={ids.description}
                value={description}
                maxLength={PACKAGE_DESCRIPTION_MAX}
                placeholder={copy.descriptionPlaceholder}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Button type="submit" variant="secondary" size="sm" disabled={saving}>
              {saving ? copy.saving : copy.add}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-xs text-muted">{copy.notUsable}</p>
      )}
    </section>
  );
}
